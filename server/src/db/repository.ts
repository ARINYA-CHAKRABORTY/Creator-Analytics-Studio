import {
  formats,
  platformOf,
  type Experiment,
  type Format,
  type Goal,
  type GoalKind,
  type Platform,
  type Post,
  type Profile,
  type Recommendation,
  type Trend,
  type User,
  type WorkspacePayload,
} from "../../../src/shared";
import { recommendWithBriefs } from "../recommendation";
import type { SyncedPostInput } from "../integrations/providers";
import type { DbClient } from "./client";

function formatDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "string") return value.slice(0, 10);
  return "";
}

function mapPostRow(row: Record<string, any>): Post {
  return {
    id: Number(row.id),
    title: row.title,
    platform: row.platform as Platform,
    format: row.format as Format,
    topic: row.topic,
    date: formatDate(row.published_at),
    url: row.url ?? null,
    is_demo: Boolean(row.is_demo),
    metrics: {
      views: row.views ?? null,
      reach: row.reach ?? null,
      discovery: row.non_follower_reach ?? null,
      shares: row.shares ?? null,
      saves: row.saves ?? null,
      likes: row.likes ?? null,
      comments: row.comments ?? null,
      followers: row.followers_gained ?? null,
      subs: row.subscribers_gained ?? null,
      retention: row.avg_view_percentage ?? null,
      ctr: row.ctr ?? null,
      minutes: row.watch_minutes ?? null,
    },
  };
}

function mapGoalRow(row: Record<string, any>): Goal {
  return {
    id: Number(row.id),
    text: row.original_text,
    platform: row.platform as Platform,
    kind: row.kind as GoalKind,
    audience: row.audience,
    format: row.format as Format | "Any",
    capacity: Number(row.capacity),
    faceless: Boolean(row.faceless),
    target: row.target ?? "",
    deadline: row.deadline ?? "",
    is_demo: Boolean(row.is_demo),
  };
}

function mapTrendRow(row: Record<string, any>): Trend {
  return {
    id: Number(row.id),
    topic: row.topic,
    title: row.title,
    platform: row.platform as Platform,
    region: row.region,
    date: formatDate(row.observed_date),
    url: row.url,
    source: row.source ?? "Manual",
    audio: Boolean(row.is_audio),
    is_demo: Boolean(row.is_demo),
  };
}

function mapRecommendationRow(row: Record<string, any>): Recommendation {
  return {
    id: Number(row.id),
    goal_id: row.goal_id != null ? Number(row.goal_id) : undefined,
    rank: Number(row.rank),
    platform: row.platform as Platform,
    format: row.format as Format,
    topic: row.topic,
    angle: Number(row.angle),
    needs_face: Boolean(row.needs_face),
    language: row.language,
    score: Number(row.score),
    performance_score: Number(row.performance_score),
    goal_fit_score: Number(row.goal_fit_score),
    trend_score: Number(row.trend_score),
    feasibility_score: Number(row.feasibility_score),
    label: row.label as "Evidence-based" | "Exploratory",
    n: Number(row.evidence_count),
    note: row.evidence_note,
    metric: row.metric_key,
    track: row.metric_label,
    fallback: Boolean(row.fallback_used),
    title: row.title,
    hook: row.hook,
    outline: row.outline,
    why: row.why_it_fits,
    signal: row.signal_url
      ? {
          url: row.signal_url,
          title: row.signal_title ?? row.topic,
          date: row.signal_date ?? "",
          source: row.signal_source ?? undefined,
          topic: row.topic,
          platform: row.platform as Platform,
          region: "",
          audio: false,
        }
      : undefined,
    audio: row.audio_url
      ? {
          url: row.audio_url,
          title: row.audio_title ?? "Instagram audio",
          date: row.audio_date ?? "",
          topic: row.topic,
          platform: "Instagram",
          region: "",
          audio: true,
        }
      : undefined,
    is_demo: Boolean(row.is_demo),
  };
}

function mapExperimentRow(row: Record<string, any>): Experiment {
  return {
    id: Number(row.id),
    recommendation_id:
      row.recommendation_id != null ? Number(row.recommendation_id) : null,
    title: row.title,
    format: row.format as Format,
    metric: row.metric,
    link: row.link ?? "",
    outcome: row.outcome ?? "",
    brief: row.brief ?? "",
    is_demo: Boolean(row.is_demo),
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : row.created_at,
  };
}

export async function getProfile(
  db: DbClient,
  userId: number,
): Promise<Profile | null> {
  const rows = await db.query(
    "SELECT * FROM creator_profiles WHERE user_id = $1",
    [userId],
  );
  if (!rows.length) return null;
  const row = rows[0];
  return {
    name: row.name,
    niche: row.niche,
    audience: row.audience,
    language: row.language,
    region: row.region,
    formats:
      typeof row.formats === "string" ? JSON.parse(row.formats) : row.formats,
    capacity: Number(row.capacity),
    is_demo: Boolean(row.is_demo),
  };
}

export async function upsertProfile(
  db: DbClient,
  userId: number,
  profile: Profile,
  isDemo: boolean,
): Promise<Profile> {
  await db.query(
    `INSERT INTO creator_profiles
      (user_id, name, niche, audience, language, region, formats, capacity, is_demo, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
      name = EXCLUDED.name,
      niche = EXCLUDED.niche,
      audience = EXCLUDED.audience,
      language = EXCLUDED.language,
      region = EXCLUDED.region,
      formats = EXCLUDED.formats,
      capacity = EXCLUDED.capacity,
      updated_at = NOW()`,
    [
      userId,
      profile.name,
      profile.niche,
      profile.audience,
      profile.language,
      profile.region,
      JSON.stringify(profile.formats),
      profile.capacity,
      isDemo,
    ],
  );
  await recomputeRecommendations(db, userId, isDemo);
  return (await getProfile(db, userId))!;
}

export async function getActiveGoal(
  db: DbClient,
  userId: number,
): Promise<Goal | null> {
  const rows = await db.query(
    `SELECT * FROM goals
     WHERE user_id = $1 AND is_active = TRUE
     ORDER BY id DESC LIMIT 1`,
    [userId],
  );
  return rows.length ? mapGoalRow(rows[0]) : null;
}

export async function saveGoal(
  db: DbClient,
  userId: number,
  goal: Goal,
  isDemo: boolean,
): Promise<Goal> {
  await db.query(
    "UPDATE goals SET is_active = FALSE WHERE user_id = $1 AND is_active = TRUE",
    [userId],
  );
  const rows = await db.query(
    `INSERT INTO goals
      (user_id, original_text, platform, kind, audience, format, capacity, faceless, target, deadline, is_active, is_demo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, $11)
     RETURNING *`,
    [
      userId,
      goal.text ?? "",
      goal.platform,
      goal.kind,
      goal.audience,
      goal.format,
      goal.capacity,
      goal.faceless,
      goal.target ?? "",
      goal.deadline ?? "",
      isDemo,
    ],
  );
  const saved = mapGoalRow(rows[0]);
  await recomputeRecommendations(db, userId, isDemo);
  return saved;
}

export async function listPosts(db: DbClient, userId: number): Promise<Post[]> {
  const rows = await db.query(
    "SELECT * FROM posts WHERE user_id = $1 ORDER BY published_at DESC, id DESC",
    [userId],
  );
  return rows.map(mapPostRow);
}

export async function updatePostTags(
  db: DbClient,
  userId: number,
  postId: number,
  topic: string,
  format: Format,
  isDemo: boolean,
): Promise<Post | null> {
  const existing = await db.query(
    "SELECT platform FROM posts WHERE id = $1 AND user_id = $2",
    [postId, userId],
  );
  if (!existing.length) return null;
  if (platformOf(format) !== existing[0].platform) {
    throw new Error("Choose a matching format for this platform.");
  }
  const updated = await db.query(
    `UPDATE posts SET topic = $3, format = $4, tags_edited = TRUE
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [postId, userId, topic, format],
  );
  await recomputeRecommendations(db, userId, isDemo);
  return mapPostRow(updated[0]);
}

export async function createManualPost(
  db: DbClient,
  userId: number,
  input: {
    title: string;
    platform: Platform;
    format: Format;
    topic: string;
    date: string;
    url?: string | null;
    metrics: Post["metrics"];
  },
  isDemo: boolean,
): Promise<Post> {
  if (platformOf(input.format) !== input.platform) {
    throw new Error("Choose a matching format for this platform.");
  }
  const m = input.metrics;
  const rows = await db.query(
    `INSERT INTO posts (
      user_id, title, platform, format, topic, published_at, url,
      views, reach, non_follower_reach, shares, saves, likes, comments,
      followers_gained, subscribers_gained, avg_view_percentage, ctr, watch_minutes,
      is_demo, source, tags_edited
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11, $12, $13, $14,
      $15, $16, $17, $18, $19,
      $20, 'manual', TRUE
    )
    RETURNING *`,
    [
      userId,
      input.title,
      input.platform,
      input.format,
      input.topic,
      input.date,
      input.url ?? null,
      m.views ?? null,
      m.reach ?? null,
      m.discovery ?? null,
      m.shares ?? null,
      m.saves ?? null,
      m.likes ?? null,
      m.comments ?? null,
      m.followers ?? null,
      m.subs ?? null,
      m.retention ?? null,
      m.ctr ?? null,
      m.minutes ?? null,
      isDemo,
    ],
  );
  await recomputeRecommendations(db, userId, isDemo);
  return mapPostRow(rows[0]);
}

export async function deletePost(
  db: DbClient,
  userId: number,
  postId: number,
  isDemo: boolean,
): Promise<boolean> {
  const deleted = await db.query(
    "DELETE FROM posts WHERE id = $1 AND user_id = $2 RETURNING id",
    [postId, userId],
  );
  if (!deleted.length) return false;
  await recomputeRecommendations(db, userId, isDemo);
  return true;
}

export async function upsertSyncedPosts(
  db: DbClient,
  userId: number,
  posts: SyncedPostInput[],
  isDemo: boolean,
  source: "oauth" | "csv" = "oauth",
): Promise<void> {
  for (const post of posts) {
    const m = post.metrics;
    await db.query(
      `INSERT INTO posts (
        user_id, external_id, title, platform, format, topic, published_at, url,
        views, reach, non_follower_reach, shares, saves, likes, comments,
        followers_gained, subscribers_gained, avg_view_percentage, ctr, watch_minutes,
        is_demo, source, tags_edited
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, $12, $13, $14, $15,
        $16, $17, $18, $19, $20,
        $21, $22, FALSE
      )
      ON CONFLICT (user_id, platform, external_id) WHERE external_id IS NOT NULL
      DO UPDATE SET
        title = EXCLUDED.title,
        published_at = EXCLUDED.published_at,
        url = COALESCE(EXCLUDED.url, posts.url),
        topic = CASE WHEN posts.tags_edited THEN posts.topic ELSE EXCLUDED.topic END,
        format = CASE WHEN posts.tags_edited THEN posts.format ELSE EXCLUDED.format END,
        views = EXCLUDED.views,
        reach = EXCLUDED.reach,
        non_follower_reach = EXCLUDED.non_follower_reach,
        shares = EXCLUDED.shares,
        saves = EXCLUDED.saves,
        likes = EXCLUDED.likes,
        comments = EXCLUDED.comments,
        followers_gained = EXCLUDED.followers_gained,
        subscribers_gained = EXCLUDED.subscribers_gained,
        avg_view_percentage = EXCLUDED.avg_view_percentage,
        ctr = EXCLUDED.ctr,
        watch_minutes = EXCLUDED.watch_minutes,
        source = EXCLUDED.source`,
      [
        userId,
        post.external_id,
        post.title,
        post.platform,
        post.format,
        post.topic,
        post.date,
        post.url ?? null,
        m.views ?? null,
        m.reach ?? null,
        m.discovery ?? null,
        m.shares ?? null,
        m.saves ?? null,
        m.likes ?? null,
        m.comments ?? null,
        m.followers ?? null,
        m.subs ?? null,
        m.retention ?? null,
        m.ctr ?? null,
        m.minutes ?? null,
        isDemo,
        source,
      ],
    );
  }
  await recomputeRecommendations(db, userId, isDemo);
}

export async function replacePopularTrends(
  db: DbClient,
  userId: number,
  items: Trend[],
  isDemo: boolean,
): Promise<void> {
  await db.query(
    "DELETE FROM trends WHERE user_id = $1 AND source = 'YouTube popular'",
    [userId],
  );
  for (const trend of items) {
    await db.query(
      `INSERT INTO trends
        (user_id, topic, title, platform, region, observed_date, url, source, is_audio, is_demo)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        userId,
        trend.topic,
        trend.title,
        trend.platform,
        trend.region,
        trend.date,
        trend.url,
        trend.source || "YouTube popular",
        trend.audio,
        isDemo,
      ],
    );
  }
  await recomputeRecommendations(db, userId, isDemo);
}

export async function listTrends(
  db: DbClient,
  userId: number,
): Promise<Trend[]> {
  const rows = await db.query(
    "SELECT * FROM trends WHERE user_id = $1 ORDER BY observed_date DESC, id DESC",
    [userId],
  );
  return rows.map(mapTrendRow);
}

export async function createTrend(
  db: DbClient,
  userId: number,
  trend: Trend,
  isDemo: boolean,
): Promise<Trend> {
  const rows = await db.query(
    `INSERT INTO trends
      (user_id, topic, title, platform, region, observed_date, url, source, is_audio, is_demo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [
      userId,
      trend.topic,
      trend.title,
      trend.platform,
      trend.region,
      trend.date,
      trend.url,
      trend.source || "Manual",
      trend.audio,
      isDemo,
    ],
  );
  await recomputeRecommendations(db, userId, isDemo);
  return mapTrendRow(rows[0]);
}

export async function listRecommendations(
  db: DbClient,
  userId: number,
): Promise<Recommendation[]> {
  const rows = await db.query(
    "SELECT * FROM recommendations WHERE user_id = $1 ORDER BY rank ASC, id ASC",
    [userId],
  );
  return rows.map(mapRecommendationRow);
}

function fallbackProfileForGoal(userName: string, goal: Goal): Profile {
  const matchingFormats = formats.filter((f) => platformOf(f) === goal.platform);
  return {
    name: userName || "Creator",
    niche: "Content creation",
    audience: goal.audience || "New viewers",
    language: "English",
    region: "IN",
    formats:
      goal.format !== "Any"
        ? [goal.format]
        : (matchingFormats.length ? matchingFormats : [...formats]),
    capacity: goal.capacity || 2,
  };
}

export async function recomputeRecommendations(
  db: DbClient,
  userId: number,
  isDemo: boolean,
): Promise<Recommendation[]> {
  const goal = await getActiveGoal(db, userId);
  if (!goal || goal.id == null) {
    await db.query("DELETE FROM recommendations WHERE user_id = $1", [userId]);
    return [];
  }

  let profile = await getProfile(db, userId);
  if (!profile) {
    const userRows = await db.query<{ name: string }>(
      "SELECT name FROM users WHERE id = $1",
      [userId],
    );
    profile = fallbackProfileForGoal(userRows[0]?.name ?? "", goal);
  }

  const [posts, trends] = await Promise.all([
    listPosts(db, userId),
    listTrends(db, userId),
  ]);

  const picks = recommendWithBriefs({ profile, goal, posts, trends });

  await db.query("DELETE FROM recommendations WHERE user_id = $1", [userId]);

  for (let i = 0; i < picks.length; i++) {
    const rec = picks[i];
    await db.query(
      `INSERT INTO recommendations (
        user_id, goal_id, rank, platform, format, topic, angle, needs_face, language,
        score, performance_score, goal_fit_score, trend_score, feasibility_score,
        label, evidence_count, evidence_note, metric_key, metric_label, fallback_used,
        title, hook, outline, why_it_fits,
        signal_url, signal_title, signal_date, signal_source,
        audio_url, audio_title, audio_date, is_demo
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9,
        $10, $11, $12, $13, $14,
        $15, $16, $17, $18, $19, $20,
        $21, $22, $23, $24,
        $25, $26, $27, $28,
        $29, $30, $31, $32
      )`,
      [
        userId,
        goal.id,
        i + 1,
        rec.platform,
        rec.format,
        rec.topic,
        rec.angle,
        rec.needs_face,
        rec.language,
        rec.score,
        rec.performance_score,
        rec.goal_fit_score,
        rec.trend_score,
        rec.feasibility_score,
        rec.label,
        rec.n,
        rec.note,
        rec.metric,
        rec.track,
        rec.fallback,
        rec.title,
        rec.hook,
        rec.outline,
        rec.why,
        rec.signal?.url ?? null,
        rec.signal?.title ?? null,
        rec.signal?.date ?? null,
        rec.signal?.source ?? null,
        rec.audio?.url ?? null,
        rec.audio?.title ?? null,
        rec.audio?.date ?? null,
        isDemo,
      ],
    );
  }

  return listRecommendations(db, userId);
}

export async function listExperiments(
  db: DbClient,
  userId: number,
): Promise<Experiment[]> {
  const rows = await db.query(
    "SELECT * FROM experiments WHERE user_id = $1 ORDER BY id DESC",
    [userId],
  );
  return rows.map(mapExperimentRow);
}

export async function createExperiment(
  db: DbClient,
  userId: number,
  exp: Experiment,
  isDemo: boolean,
): Promise<Experiment> {
  const rows = await db.query(
    `INSERT INTO experiments
      (user_id, recommendation_id, title, format, metric, link, outcome, brief, is_demo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [
      userId,
      exp.recommendation_id ?? null,
      exp.title,
      exp.format,
      exp.metric,
      exp.link ?? "",
      exp.outcome ?? "",
      exp.brief ?? "",
      isDemo,
    ],
  );
  return mapExperimentRow(rows[0]);
}

export async function updateExperiment(
  db: DbClient,
  userId: number,
  experimentId: number,
  exp: Pick<Experiment, "format" | "link" | "outcome">,
): Promise<Experiment | null> {
  const rows = await db.query(
    `UPDATE experiments
     SET format = $3, link = $4, outcome = $5, updated_at = NOW()
     WHERE id = $1 AND user_id = $2
     RETURNING *`,
    [experimentId, userId, exp.format, exp.link ?? "", exp.outcome ?? ""],
  );
  return rows.length ? mapExperimentRow(rows[0]) : null;
}

export async function getWorkspace(
  db: DbClient,
  user: User,
): Promise<WorkspacePayload> {
  const [profile, goal, posts, trends, recommendations, experiments] =
    await Promise.all([
      getProfile(db, user.id),
      getActiveGoal(db, user.id),
      listPosts(db, user.id),
      listTrends(db, user.id),
      listRecommendations(db, user.id),
      listExperiments(db, user.id),
    ]);

  return {
    user,
    is_demo: user.is_demo,
    profile,
    goal,
    posts,
    trends,
    recommendations,
    experiments,
  };
}
