import bcrypt from "bcryptjs";
import { day, formats, iso } from "../../../src/shared";
import { parseGoal } from "../recommendation";
import type { DbClient } from "./client";
import { runMigrations } from "./migrations";
import { recomputeRecommendations } from "./repository";

export const DEMO_USER_EMAIL = "demo@pulsekit.local";
export const DEMO_USER_PASSWORD = "demo-user-password";

const DEMO_TOPICS = [
  "Python basics",
  "Automation",
  "Data analysis",
  "Debugging",
  "Study tips",
];

const DEMO_TITLES = [
  "5 Python tricks I wish I knew sooner",
  "Automate your morning routine",
  "Clean messy data with pandas",
  "Why your Python loop never ends",
  "My 15-minute coding routine",
  "Python lists in 30 seconds",
  "Build a file organizer",
  "CSV to chart in three steps",
  "Fix the missing colon",
  "Three ways to practice coding",
  "How dictionaries work",
  "Rename 100 files at once",
  "Your first pandas project",
  "Read a traceback",
  "Make a weekly study plan",
];

/**
 * Idempotently seed the demo creator account, profile, active goal, 224 posts,
 * 3 trend signals, and persisted top-3 recommendations with is_demo = true.
 */
export async function seedDemoData(db: DbClient): Promise<number> {
  await runMigrations(db);

  const existing = await db.query<{ id: number }>(
    "SELECT id FROM users WHERE email = $1",
    [DEMO_USER_EMAIL],
  );
  if (existing.length) {
    return Number(existing[0].id);
  }

  const passwordHash = await bcrypt.hash(DEMO_USER_PASSWORD, 10);
  const [userRow] = await db.query<{ id: number }>(
    `INSERT INTO users (email, password_hash, name, is_demo)
     VALUES ($1, $2, $3, TRUE)
     RETURNING id`,
    [DEMO_USER_EMAIL, passwordHash, "Alex Morgan"],
  );
  const userId = Number(userRow.id);

  const profile = {
    name: "Alex Morgan",
    niche: "Python programming",
    audience: "Beginner Python students",
    language: "English",
    region: "IN",
    formats: [...formats],
    capacity: 2,
  };

  await db.query(
    `INSERT INTO creator_profiles
      (user_id, name, niche, audience, language, region, formats, capacity, is_demo)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, TRUE)`,
    [
      userId,
      profile.name,
      profile.niche,
      profile.audience,
      profile.language,
      profile.region,
      JSON.stringify(profile.formats),
      profile.capacity,
    ],
  );

  const initialGoalText =
    "I want more Instagram reach among beginner Python students. I can post two faceless Reels per week.";
  const parsedGoal = parseGoal(initialGoalText, profile);

  await db.query(
    `INSERT INTO goals
      (user_id, original_text, platform, kind, audience, format, capacity, faceless, target, deadline, is_active, is_demo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, TRUE)`,
    [
      userId,
      parsedGoal.text,
      parsedGoal.platform,
      parsedGoal.kind,
      parsedGoal.audience,
      parsedGoal.format,
      parsedGoal.capacity,
      parsedGoal.faceless,
      parsedGoal.target,
      parsedGoal.deadline,
    ],
  );

  for (let i = 0; i < 112; i++) {
    for (const yt of [false, true]) {
      const j = i % 15;
      const baseValue = Math.round(
        (3200 +
          ((i * i * 1733 + 2117 * i) % 4000) +
          2600 * Math.cos(i * 1.17) +
          (i % 5 === 0 ? 4500 : 0)) *
          (i < 28 ? 1.3 : 1),
      );
      const title =
        DEMO_TITLES[j] +
        (i >= 15 ? ` · Part ${1 + Math.floor(i / 15)}` : "");
      const publishedAt = iso(Date.now() - day * i);
      const platform = yt ? "YouTube" : "Instagram";
      const format = yt
        ? i % 3
          ? "Long-form video"
          : "Short"
        : i % 4 === 2
          ? "Carousel"
          : "Reel";
      const topic = DEMO_TOPICS[j % 5];

      const views = Math.round(baseValue * (1.5 + (i % 4) / 3));
      const shares = Math.round(baseValue / (65 + ((i * 43) % 55)));
      const likes = Math.round(baseValue / 13);
      const comments = 20 + (i % 36);
      const retention = 43 + (i % 30);
      const watchMinutes = Math.round(baseValue * (yt ? 3 : 0.6));

      await db.query(
        `INSERT INTO posts (
          user_id, external_id, title, platform, format, topic, published_at,
          views, reach, non_follower_reach, shares, saves, likes, comments,
          followers_gained, subscribers_gained, avg_view_percentage, ctr, watch_minutes, is_demo
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, $12, $13, $14,
          $15, $16, $17, $18, $19, TRUE
        )`,
        [
          userId,
          `${i}${yt}`,
          title,
          platform,
          format,
          topic,
          publishedAt,
          views,
          yt ? null : Math.round(1.3 * baseValue),
          yt ? null : i === 3 ? null : baseValue,
          shares,
          yt ? null : Math.round(baseValue / (30 + ((i * 23) % 31))),
          likes,
          comments,
          yt ? null : Math.round(baseValue / 170),
          yt ? (i === 2 ? null : Math.round(baseValue / (i % 5 === 1 ? 65 : 300))) : null,
          retention,
          yt ? (i === 4 ? null : 3 + (i % 7)) : null,
          watchMinutes,
        ],
      );
    }
  }

  const trendTitles = [
    "Python shortcuts",
    "Workflow tutorials",
    "Pandas for starters",
  ];
  for (let i = 0; i < 3; i++) {
    const topic = DEMO_TOPICS[i];
    await db.query(
      `INSERT INTO trends
        (user_id, topic, title, platform, region, observed_date, url, source, is_audio, is_demo)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)`,
      [
        userId,
        topic,
        trendTitles[i],
        i === 0 ? "Instagram" : "YouTube",
        "IN",
        iso(Date.now() - (i + 1) * day),
        `https://www.youtube.com/results?search_query=${encodeURIComponent(topic)}`,
        "Demo signal",
        false,
      ],
    );
  }

  await recomputeRecommendations(db, userId, true);
  return userId;
}

if (
  import.meta.url === `file://${process.argv[1]?.replaceAll("\\", "/")}` ||
  process.argv[1]?.endsWith("seed.ts")
) {
  if (
    await import("node:fs").then((fs) => fs.existsSync(".env"))
  ) {
    process.loadEnvFile();
  }
  const { createDb } = await import("./client");
  const db = createDb();
  try {
    const id = await seedDemoData(db);
    console.log(`Seeded demo creator (user_id=${id}).`);
  } finally {
    await db.close();
  }
}
