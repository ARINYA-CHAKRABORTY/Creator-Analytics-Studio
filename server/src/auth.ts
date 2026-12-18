import { createHash, randomBytes } from "node:crypto";
import type { NextFunction, Request, Response, Router } from "express";
import express from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { User } from "../../src/shared";
import type { DbClient } from "./db/client";
import { seedDemoData } from "./db/seed";

export const SESSION_COOKIE = "pulsekit_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthenticatedRequest extends Request {
  user?: User;
  sessionTokenHash?: string;
}

const signupSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(200),
  name: z.string().trim().min(1).max(120),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200),
});

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function parseCookies(header?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function setSessionCookie(res: Response, rawToken: string): void {
  const isHttps = (process.env.APP_ORIGIN || "").startsWith("https://");
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
  );
}

async function issueSession(
  db: DbClient,
  res: Response,
  userId: number,
): Promise<void> {
  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await db.query(
    "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)",
    [userId, tokenHash, expiresAt],
  );
  setSessionCookie(res, rawToken);
}

export async function resolveSessionUser(
  db: DbClient,
  req: AuthenticatedRequest,
): Promise<{ user: User; tokenHash: string } | null> {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const rows = await db.query<{
    id: number;
    email: string;
    name: string;
    is_demo: boolean;
    expires_at: Date | string;
  }>(
    `SELECT u.id, u.email, u.name, u.is_demo, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1`,
    [tokenHash],
  );

  if (!rows.length) return null;
  const row = rows[0];
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await db.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
    return null;
  }

  return {
    tokenHash,
    user: {
      id: Number(row.id),
      email: row.email,
      name: row.name,
      is_demo: Boolean(row.is_demo),
    },
  };
}

export function requireAuth(db: DbClient) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const resolved = await resolveSessionUser(db, req);
      if (!resolved) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }
      req.user = resolved.user;
      req.sessionTokenHash = resolved.tokenHash;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function createAuthRouter(db: DbClient): Router {
  const router = express.Router();

  router.post("/signup", async (req, res, next) => {
    try {
      const parsed = signupSchema.parse(req.body);
      const email = parsed.email.toLowerCase();
      const existing = await db.query<{ id: number }>(
        "SELECT id FROM users WHERE email = $1",
        [email],
      );
      if (existing.length) {
        res
          .status(409)
          .json({ error: "An account with that email already exists." });
        return;
      }

      const passwordHash = await bcrypt.hash(parsed.password, 10);
      const [created] = await db.query<{
        id: number;
        email: string;
        name: string;
        is_demo: boolean;
      }>(
        `INSERT INTO users (email, password_hash, name, is_demo)
         VALUES ($1, $2, $3, FALSE)
         RETURNING id, email, name, is_demo`,
        [email, passwordHash, parsed.name],
      );

      const user: User = {
        id: Number(created.id),
        email: created.email,
        name: created.name,
        is_demo: Boolean(created.is_demo),
      };

      await issueSession(db, res, user.id);
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post("/login", async (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const email = parsed.email.toLowerCase();
      const rows = await db.query<{
        id: number;
        email: string;
        name: string;
        password_hash: string;
        is_demo: boolean;
      }>(
        "SELECT id, email, name, password_hash, is_demo FROM users WHERE email = $1",
        [email],
      );

      if (!rows.length) {
        res.status(401).json({ error: "Invalid email or password." });
        return;
      }

      const row = rows[0];
      const matches = await bcrypt.compare(parsed.password, row.password_hash);
      if (!matches) {
        res.status(401).json({ error: "Invalid email or password." });
        return;
      }

      const user: User = {
        id: Number(row.id),
        email: row.email,
        name: row.name,
        is_demo: Boolean(row.is_demo),
      };

      await issueSession(db, res, user.id);
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post("/demo", async (_req, res, next) => {
    try {
      const demoUserId = await seedDemoData(db);
      const [row] = await db.query<{
        id: number;
        email: string;
        name: string;
        is_demo: boolean;
      }>("SELECT id, email, name, is_demo FROM users WHERE id = $1", [
        demoUserId,
      ]);
      const user: User = {
        id: Number(row.id),
        email: row.email,
        name: row.name,
        is_demo: Boolean(row.is_demo),
      };
      await issueSession(db, res, user.id);
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post("/logout", async (req: AuthenticatedRequest, res, next) => {
    try {
      const resolved = await resolveSessionUser(db, req);
      if (resolved) {
        await db.query("DELETE FROM sessions WHERE token_hash = $1", [
          resolved.tokenHash,
        ]);
      }
      clearSessionCookie(res);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get("/me", async (req: AuthenticatedRequest, res, next) => {
    try {
      const resolved = await resolveSessionUser(db, req);
      if (!resolved) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }
      res.json({ user: resolved.user });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
