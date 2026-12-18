import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import type { Express } from "express";
import { z } from "zod";
import { platforms, type Platform } from "../../../src/shared";
import { requireAuth, type AuthenticatedRequest } from "../auth";
import type { DbClient } from "../db/client";
import {
  getProfile,
  listPosts,
  listRecommendations,
  listTrends,
  replacePopularTrends,
  recomputeRecommendations,
  upsertSyncedPosts,
} from "../db/repository";
import {
  getProviderConfig,
  providers,
  youtube,
  type Token,
} from "./providers";

const OAUTH_COOKIE = "pulsekit_oauth";

function getTokenKey(): Buffer {
  const raw = (process.env.TOKEN_KEY || "").trim();
  return /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, "hex") : Buffer.alloc(0);
}

function encryptToken(token: Token, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  return Buffer.concat([
    iv,
    cipher.update(JSON.stringify(token)),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}

function decryptToken(encoded: string, key: Buffer): Token {
  const bytes = Buffer.from(encoded, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    bytes.subarray(0, 12),
  );
  decipher.setAuthTag(bytes.subarray(-16));
  const plain = Buffer.concat([
    decipher.update(bytes.subarray(12, -16)),
    decipher.final(),
  ]).toString();
  return JSON.parse(plain);
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(
      part.slice(idx + 1).trim(),
    );
  }
  return out;
}

function missingRequirements(
  platform: Platform,
  fallbackOrigin?: string,
): string[] {
  const missing: string[] = [];
  if (getTokenKey().length !== 32) missing.push("TOKEN_KEY (64 hex chars)");
  const cfg = getProviderConfig(platform, fallbackOrigin);
  if (platform === "YouTube") {
    if (!cfg.client_id) missing.push("GOOGLE_ID");
    if (!cfg.client_secret) missing.push("GOOGLE_SECRET");
  } else {
    if (!cfg.client_id) missing.push("META_ID");
    if (!cfg.client_secret) missing.push("META_SECRET");
    if (!cfg.redirect_uri.startsWith("https://")) {
      missing.push("HTTPS APP_ORIGIN");
    }
  }
  return missing;
}

export function registerConnectionRoutes(app: Express, db: DbClient) {
  const pendingStates = new Map<
    string,
    { userId: number; platform: Platform; expiresAt: number; origin?: string }
  >();
  const activeSyncs = new Set<string>();
  const platformEnum = z.enum(platforms);

  const lookupAccount = async (userId: number, platform: Platform) => {
    const rows = await db.query(
      "SELECT * FROM accounts WHERE user_id = $1 AND platform = $2",
      [userId, platform],
    );
    return rows[0] ?? null;
  };

  async function ensureFreshToken(
    userId: number,
    platform: Platform,
    row: any,
    key: Buffer,
  ): Promise<Token> {
    let token = decryptToken(row.secret, key);
    if (token.expires > Date.now() + 60_000) return token;

    if (!token.refresh_token && platform === "YouTube") {
      throw new Error("Session expired. Reconnect your YouTube account.");
    }

    const cfg = getProviderConfig(platform);
    const refreshed = await providers[platform].refresh(
      { client_id: cfg.client_id, client_secret: cfg.client_secret },
      token,
    );
    token = {
      access_token: refreshed.access_token,
      refresh_token: refreshed.refresh_token || token.refresh_token,
      expires: Date.now() + Number(refreshed.expires_in || 3600) * 1000,
    };
    await db.query(
      "UPDATE accounts SET secret = $3, updated_at = NOW() WHERE user_id = $1 AND platform = $2",
      [userId, platform, encryptToken(token, key)],
    );
    return token;
  }

  app.get(
    "/api/connections",
    requireAuth(db),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const origin = req.headers.host
          ? `${req.protocol}://${req.headers.host}`
          : undefined;
        const rows = await Promise.all(
          platforms.map(async (platform) => {
            const acc = await lookupAccount(req.user!.id, platform);
            const missing = missingRequirements(platform, origin);
            return {
              platform,
              ready: missing.length === 0,
              missing,
              connected: !!acc,
              account: acc?.account_name || "",
              synced: acc?.synced_at
                ? new Date(acc.synced_at).toISOString()
                : undefined,
              warning: acc?.warning || "",
              busy: activeSyncs.has(`${req.user!.id}:${platform}`),
            };
          }),
        );
        res.json({ providers: rows });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    "/api/connections/:platform/start",
    requireAuth(db),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const platform = platformEnum.parse(req.params.platform);
        const origin = req.headers.host
          ? `${req.protocol}://${req.headers.host}`
          : undefined;
        const missing = missingRequirements(platform, origin);
        if (missing.length) {
          res.status(400).json({
            error: `Missing server configuration: ${missing.join(", ")}.`,
          });
          return;
        }
        const keyLock = `${req.user!.id}:${platform}`;
        if (activeSyncs.has(keyLock)) {
          res.status(409).json({ error: "Sync already in progress." });
          return;
        }

        const state = randomBytes(32).toString("hex");
        for (const [k, v] of pendingStates) {
          if (v.expiresAt < Date.now()) pendingStates.delete(k);
        }
        pendingStates.set(state, {
          userId: req.user!.id,
          platform,
          expiresAt: Date.now() + 600_000,
          origin,
        });

        const cfg = getProviderConfig(platform, origin);
        const authUrl = new URL(providers[platform].authUrl);
        authUrl.search = new URLSearchParams({
          client_id: cfg.client_id,
          redirect_uri: cfg.redirect_uri,
          response_type: "code",
          state,
          ...providers[platform].authParams,
        }).toString();

        const isHttps = cfg.redirect_uri.startsWith("https://");
        res.setHeader(
          "Set-Cookie",
          [
            `${OAUTH_COOKIE}=${state}`,
            "HttpOnly",
            "SameSite=Lax",
            "Path=/",
            "Max-Age=600",
            ...(isHttps ? ["Secure"] : []),
          ].join("; "),
        );
        res.json({ url: authUrl.toString() });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get("/oauth/:platform/callback", async (req, res) => {
    let platform: Platform = "YouTube";
    try {
      platform = platformEnum.parse(req.params.platform);
      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";
      const cookies = parseCookies(req.headers.cookie);
      const pending = pendingStates.get(state);
      pendingStates.delete(state);

      const key = getTokenKey();
      if (
        !code ||
        !pending ||
        pending.platform !== platform ||
        pending.expiresAt < Date.now() ||
        cookies[OAUTH_COOKIE] !== state ||
        key.length !== 32
      ) {
        res.redirect(`/?failed=${platform}`);
        return;
      }

      const cfg = getProviderConfig(platform, pending.origin);
      const exchanged = await providers[platform].exchange({
        client_id: cfg.client_id,
        client_secret: cfg.client_secret,
        redirect_uri: cfg.redirect_uri,
        code,
      });

      const token: Token = {
        access_token: exchanged.access_token,
        refresh_token: exchanged.refresh_token,
        expires: Date.now() + Number(exchanged.expires_in || 3600) * 1000,
      };

      await db.query(
        `INSERT INTO accounts (user_id, platform, secret, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (user_id, platform) DO UPDATE SET
           secret = EXCLUDED.secret,
           warning = '',
           updated_at = NOW()`,
        [pending.userId, platform, encryptToken(token, key)],
      );

      res.setHeader(
        "Set-Cookie",
        `${OAUTH_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
      );
      res.redirect(`/?connected=${platform}`);
    } catch {
      res.redirect(`/?failed=${platform}`);
    }
  });

  app.post(
    "/api/connections/:platform/sync",
    requireAuth(db),
    async (req: AuthenticatedRequest, res) => {
      const platform = platformEnum.parse(req.params.platform);
      const userId = req.user!.id;
      const lockKey = `${userId}:${platform}`;
      if (activeSyncs.has(lockKey)) {
        res.status(409).json({ error: "Sync already in progress." });
        return;
      }

      const key = getTokenKey();
      const account = await lookupAccount(userId, platform);
      if (!account || key.length !== 32) {
        res.status(400).json({ error: `${platform} account is not connected.` });
        return;
      }

      activeSyncs.add(lockKey);
      try {
        const token = await ensureFreshToken(userId, platform, account, key);
        const batch = await providers[platform].sync(token.access_token);
        await upsertSyncedPosts(db, userId, batch.posts, req.user!.is_demo);
        await db.query(
          `UPDATE accounts
           SET account_name = $3, synced_at = NOW(), warning = $4, updated_at = NOW()
           WHERE user_id = $1 AND platform = $2`,
          [userId, platform, batch.account, batch.warning],
        );
        const [posts, recommendations] = await Promise.all([
          listPosts(db, userId),
          listRecommendations(db, userId),
        ]);
        res.json({
          count: batch.posts.length,
          account: batch.account,
          warning: batch.warning,
          posts,
          recommendations,
        });
      } catch (err: any) {
        const message = err?.message || "Sync failed. Reconnect and try again.";
        await db.query(
          "UPDATE accounts SET warning = $3, updated_at = NOW() WHERE user_id = $1 AND platform = $2",
          [userId, platform, message],
        );
        res.status(400).json({ error: message });
      } finally {
        activeSyncs.delete(lockKey);
      }
    },
  );

  app.post(
    "/api/connections/:platform/popular",
    requireAuth(db),
    async (req: AuthenticatedRequest, res) => {
      const platform = platformEnum.parse(req.params.platform);
      if (platform !== "YouTube") {
        res.status(400).json({ error: "Only supported for YouTube." });
        return;
      }
      const userId = req.user!.id;
      const key = getTokenKey();
      const account = await lookupAccount(userId, platform);
      if (!account || key.length !== 32) {
        res.status(400).json({ error: "YouTube account is not connected." });
        return;
      }

      try {
        const token = await ensureFreshToken(userId, platform, account, key);
        const profile = await getProfile(db, userId);
        const items = await youtube.popular(
          token.access_token,
          profile?.region || "IN",
        );
        await replacePopularTrends(db, userId, items, req.user!.is_demo);
        const [trends, recommendations] = await Promise.all([
          listTrends(db, userId),
          listRecommendations(db, userId),
        ]);
        res.json({ count: items.length, trends, recommendations });
      } catch (err: any) {
        res
          .status(400)
          .json({ error: err?.message || "Could not import popular videos." });
      }
    },
  );

  app.post(
    "/api/connections/:platform/disconnect",
    requireAuth(db),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const platform = platformEnum.parse(req.params.platform);
        const userId = req.user!.id;
        await db.query(
          "DELETE FROM accounts WHERE user_id = $1 AND platform = $2",
          [userId, platform],
        );
        await db.query(
          "DELETE FROM posts WHERE user_id = $1 AND platform = $2 AND source = 'oauth'",
          [userId, platform],
        );
        if (platform === "YouTube") {
          await db.query(
            "DELETE FROM trends WHERE user_id = $1 AND source = 'YouTube popular'",
            [userId],
          );
        }
        const recommendations = await recomputeRecommendations(
          db,
          userId,
          req.user!.is_demo,
        );
        const [posts, trends] = await Promise.all([
          listPosts(db, userId),
          listTrends(db, userId),
        ]);
        res.json({ posts, trends, recommendations });
      } catch (err) {
        next(err);
      }
    },
  );
}
