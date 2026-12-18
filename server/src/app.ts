import express, { type ErrorRequestHandler } from "express";
import { z } from "zod";
import {
  formats,
  goals,
  platformOf,
  platforms,
  type Format,
  type Platform,
} from "../../src/shared";
import {
  createAuthRouter,
  requireAuth,
  type AuthenticatedRequest,
} from "./auth";
import type { DbClient } from "./db/client";
import {
  createExperiment,
  createManualPost,
  createTrend,
  deletePost,
  getProfile,
  getWorkspace,
  listExperiments,
  listPosts,
  listRecommendations,
  listTrends,
  recomputeRecommendations,
  saveGoal,
  updateExperiment,
  updatePostTags,
  upsertProfile,
  upsertSyncedPosts,
} from "./db/repository";
import { registerConnectionRoutes } from "./integrations/connections";
import { parseAnalyticsCsv } from "./integrations/csvImport";
import { parseGoal } from "./recommendation";

const nonEmptyText = z.string().trim().min(1).max(500);
const platformEnum = z.enum(platforms);
const formatEnum = z.enum(formats);
const goalKindEnum = z.enum(goals);
const httpUrl = z.url({ protocol: /^https?$/ });

const profileSchema = z.object({
  name: nonEmptyText,
  niche: nonEmptyText,
  audience: nonEmptyText,
  language: nonEmptyText,
  region: nonEmptyText,
  formats: z.array(formatEnum).min(1),
  capacity: z.number().int().min(1).max(50),
});

const goalSchema = z.object({
  text: z.string().max(2000).default(""),
  kind: goalKindEnum,
  platform: platformEnum,
  audience: nonEmptyText,
  capacity: z.number().int().min(1).max(50),
  faceless: z.boolean(),
  format: z.union([formatEnum, z.literal("Any")]),
  target: z.string().regex(/^\d*(\.\d+)?$/).default(""),
  deadline: z.union([z.iso.date(), z.literal("")]).default(""),
});

const tagsSchema = z.object({
  topic: z.string().trim().min(1).max(100),
  format: formatEnum,
});

const trendSchema = z.object({
  topic: nonEmptyText,
  title: nonEmptyText,
  platform: platformEnum,
  region: nonEmptyText,
  date: z.iso.date(),
  url: httpUrl,
  source: z.string().trim().min(1).max(120).optional(),
  audio: z.boolean().default(false),
});

const createExperimentSchema = z.object({
  recommendation_id: z.number().int().positive().nullable().optional(),
  title: nonEmptyText,
  format: formatEnum,
  metric: nonEmptyText,
  link: z.union([httpUrl, z.literal("")]).default(""),
  outcome: z.string().max(2000).default(""),
  brief: z.string().max(5000).default(""),
});

const updateExperimentSchema = z.object({
  format: formatEnum,
  link: z.union([httpUrl, z.literal("")]).default(""),
  outcome: z.string().max(2000).default(""),
});

export function createApp(db: DbClient) {
  const app = express();

  app.use((req, res, next) => {
    // Reject cross-origin state-changing requests when an Origin header is sent.
    if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
      req.headers.origin
    ) {
      try {
        const originHost = new URL(req.headers.origin).host;
        const allowedHosts = [req.headers.host];
        if (process.env.APP_ORIGIN) {
          allowedHosts.push(new URL(process.env.APP_ORIGIN).host);
        }
        if (!allowedHosts.includes(originHost)) {
          res.sendStatus(403);
          return;
        }
      } catch {
        res.sendStatus(403);
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: "2mb" }));

  registerConnectionRoutes(app, db);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api/auth", createAuthRouter(db));

  // Protect all data endpoints behind authenticated session middleware.
  app.use("/api", requireAuth(db));

  app.get("/api/workspace", async (req: AuthenticatedRequest, res, next) => {
    try {
      const workspace = await getWorkspace(db, req.user!);
      res.json(workspace);
    } catch (err) {
      next(err);
    }
  });

  app.put("/api/profile", async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = profileSchema.parse(req.body);
      const profile = await upsertProfile(
        db,
        req.user!.id,
        parsed,
        req.user!.is_demo,
      );
      const recommendations = await listRecommendations(db, req.user!.id);
      res.json({ profile, recommendations });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/goals/parse", async (req: AuthenticatedRequest, res, next) => {
    try {
      const { text } = z
        .object({ text: z.string().max(2000) })
        .parse(req.body);
      const profile = await getProfile(db, req.user!.id);
      res.json({ parsed: parseGoal(text, profile ?? undefined) });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/goals", async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = goalSchema.parse(req.body);
      if (
        parsed.format !== "Any" &&
        platformOf(parsed.format) !== parsed.platform
      ) {
        throw new Error("Choose a matching format for the selected platform.");
      }
      const goal = await saveGoal(
        db,
        req.user!.id,
        parsed,
        req.user!.is_demo,
      );
      const recommendations = await listRecommendations(db, req.user!.id);
      res.status(201).json({ goal, recommendations });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/posts", async (req: AuthenticatedRequest, res, next) => {
    try {
      res.json({ posts: await listPosts(db, req.user!.id) });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/posts", async (req: AuthenticatedRequest, res, next) => {
    try {
      const nullableMetric = z.number().finite().min(0).nullable().optional();
      const postSchema = z.object({
        title: nonEmptyText,
        platform: platformEnum,
        format: formatEnum,
        topic: z.string().trim().min(1).max(100),
        date: z.iso.date(),
        url: z.union([httpUrl, z.literal("")]).optional(),
        metrics: z
          .object({
            views: nullableMetric,
            reach: nullableMetric,
            discovery: nullableMetric,
            shares: nullableMetric,
            saves: nullableMetric,
            likes: nullableMetric,
            comments: nullableMetric,
            followers: nullableMetric,
            subs: nullableMetric,
            retention: nullableMetric,
            ctr: nullableMetric,
            minutes: nullableMetric,
          })
          .default({}),
      });
      const parsed = postSchema.parse(req.body);
      const post = await createManualPost(
        db,
        req.user!.id,
        {
          ...parsed,
          url: parsed.url || null,
          metrics: Object.fromEntries(
            Object.entries(parsed.metrics).map(([k, v]) => [k, v ?? null]),
          ),
        },
        req.user!.is_demo,
      );
      const recommendations = await listRecommendations(db, req.user!.id);
      res.status(201).json({ post, recommendations });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    "/api/posts/import-csv",
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = z
          .object({
            csv: z.string().min(1).max(1_500_000),
            platform: platformEnum.optional(),
            format: formatEnum.optional(),
            topic: z.string().trim().max(100).optional(),
          })
          .parse(req.body);

        const { posts: parsedPosts, skipped } = parseAnalyticsCsv(body.csv, {
          platform: body.platform,
          format: body.format,
          topic: body.topic || undefined,
        });
        if (!parsedPosts.length) {
          res.status(400).json({
            error:
              "No valid post rows found. Include title and date (or Video title and Video publish time) columns.",
          });
          return;
        }
        await upsertSyncedPosts(
          db,
          req.user!.id,
          parsedPosts,
          req.user!.is_demo,
          "csv",
        );
        const [posts, recommendations] = await Promise.all([
          listPosts(db, req.user!.id),
          listRecommendations(db, req.user!.id),
        ]);
        res.status(201).json({
          importedCount: parsedPosts.length,
          skippedCount: skipped,
          posts,
          recommendations,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete("/api/posts/:id", async (req: AuthenticatedRequest, res, next) => {
    try {
      const postId = z.coerce.number().int().positive().parse(req.params.id);
      const ok = await deletePost(
        db,
        req.user!.id,
        postId,
        req.user!.is_demo,
      );
      if (!ok) {
        res.status(404).json({ error: "Post not found." });
        return;
      }
      const recommendations = await listRecommendations(db, req.user!.id);
      res.json({ ok: true, recommendations });
    } catch (err) {
      next(err);
    }
  });

  app.patch(
    "/api/posts/:id/tags",
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const postId = z.coerce.number().int().positive().parse(req.params.id);
        const { topic, format } = tagsSchema.parse(req.body);
        const post = await updatePostTags(
          db,
          req.user!.id,
          postId,
          topic,
          format,
          req.user!.is_demo,
        );
        if (!post) {
          res.status(404).json({ error: "Post not found." });
          return;
        }
        const recommendations = await listRecommendations(db, req.user!.id);
        res.json({ post, recommendations });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    "/api/recommendations",
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const recommendations = await listRecommendations(db, req.user!.id);
        res.json({ recommendations });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    "/api/recommendations/refresh",
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const recommendations = await recomputeRecommendations(
          db,
          req.user!.id,
          req.user!.is_demo,
        );
        res.json({ recommendations });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get("/api/trends", async (req: AuthenticatedRequest, res, next) => {
    try {
      res.json({ trends: await listTrends(db, req.user!.id) });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/trends", async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = trendSchema.parse(req.body);
      const platform: Platform = parsed.audio ? "Instagram" : parsed.platform;
      const trend = await createTrend(
        db,
        req.user!.id,
        {
          ...parsed,
          platform,
          source: parsed.source || "Manual",
        },
        req.user!.is_demo,
      );
      const recommendations = await listRecommendations(db, req.user!.id);
      res.status(201).json({ trend, recommendations });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/experiments", async (req: AuthenticatedRequest, res, next) => {
    try {
      res.json({ experiments: await listExperiments(db, req.user!.id) });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    "/api/experiments",
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createExperimentSchema.parse(req.body);
        const experiment = await createExperiment(
          db,
          req.user!.id,
          parsed,
          req.user!.is_demo,
        );
        res.status(201).json({ experiment });
      } catch (err) {
        next(err);
      }
    },
  );

  app.patch(
    "/api/experiments/:id",
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const id = z.coerce.number().int().positive().parse(req.params.id);
        const parsed = updateExperimentSchema.parse(req.body);
        const experiment = await updateExperiment(
          db,
          req.user!.id,
          id,
          parsed,
        );
        if (!experiment) {
          res.status(404).json({ error: "Experiment not found." });
          return;
        }
        res.json({ experiment });
      } catch (err) {
        next(err);
      }
    },
  );

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof z.ZodError) {
      const path = err.issues[0]?.path?.join(".") || "input";
      res.status(400).json({ error: `Check ${path} and try again.` });
      return;
    }
    res
      .status(400)
      .json({ error: err?.message || "Check your inputs and try again." });
  };
  app.use(errorHandler);

  return app;
}
