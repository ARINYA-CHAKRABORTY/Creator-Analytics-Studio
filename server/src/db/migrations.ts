import type { DbClient } from "./client";

export interface Migration {
  id: string;
  statements: string[];
}

export const migrations: Migration[] = [
  {
    id: "001_initial_schema",
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash)`,
      `CREATE TABLE IF NOT EXISTS creator_profiles (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        niche TEXT NOT NULL,
        audience TEXT NOT NULL,
        language TEXT NOT NULL,
        region TEXT NOT NULL,
        formats JSONB NOT NULL,
        capacity INTEGER NOT NULL,
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS goals (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        original_text TEXT NOT NULL DEFAULT '',
        platform TEXT NOT NULL,
        kind TEXT NOT NULL,
        audience TEXT NOT NULL,
        format TEXT NOT NULL,
        capacity INTEGER NOT NULL,
        faceless BOOLEAN NOT NULL DEFAULT FALSE,
        target TEXT NOT NULL DEFAULT '',
        deadline TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_goals_user_id ON goals(user_id)`,
      `CREATE TABLE IF NOT EXISTS posts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        external_id TEXT,
        title TEXT NOT NULL,
        platform TEXT NOT NULL,
        format TEXT NOT NULL,
        topic TEXT NOT NULL,
        published_at DATE NOT NULL,
        url TEXT,
        views INTEGER,
        reach INTEGER,
        non_follower_reach INTEGER,
        shares INTEGER,
        saves INTEGER,
        likes INTEGER,
        comments INTEGER,
        followers_gained INTEGER,
        subscribers_gained INTEGER,
        avg_view_percentage REAL,
        ctr REAL,
        watch_minutes REAL,
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_posts_user_published ON posts(user_id, published_at DESC)`,
      `CREATE TABLE IF NOT EXISTS trends (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        topic TEXT NOT NULL,
        title TEXT NOT NULL,
        platform TEXT NOT NULL,
        region TEXT NOT NULL,
        observed_date DATE NOT NULL,
        url TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'Manual',
        is_audio BOOLEAN NOT NULL DEFAULT FALSE,
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_trends_user_id ON trends(user_id)`,
      `CREATE TABLE IF NOT EXISTS recommendations (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        goal_id INTEGER REFERENCES goals(id) ON DELETE CASCADE,
        rank INTEGER NOT NULL,
        platform TEXT NOT NULL,
        format TEXT NOT NULL,
        topic TEXT NOT NULL,
        angle INTEGER NOT NULL,
        needs_face BOOLEAN NOT NULL DEFAULT FALSE,
        language TEXT NOT NULL,
        score REAL NOT NULL,
        performance_score REAL NOT NULL,
        goal_fit_score REAL NOT NULL,
        trend_score REAL NOT NULL,
        feasibility_score REAL NOT NULL,
        label TEXT NOT NULL,
        evidence_count INTEGER NOT NULL,
        evidence_note TEXT NOT NULL,
        metric_key TEXT NOT NULL,
        metric_label TEXT NOT NULL,
        fallback_used BOOLEAN NOT NULL DEFAULT FALSE,
        title TEXT NOT NULL,
        hook TEXT NOT NULL,
        outline TEXT NOT NULL,
        why_it_fits TEXT NOT NULL,
        signal_url TEXT,
        signal_title TEXT,
        signal_date TEXT,
        signal_source TEXT,
        audio_url TEXT,
        audio_title TEXT,
        audio_date TEXT,
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_recommendations_user_id ON recommendations(user_id, rank)`,
      `CREATE TABLE IF NOT EXISTS experiments (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        recommendation_id INTEGER REFERENCES recommendations(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        format TEXT NOT NULL,
        metric TEXT NOT NULL,
        link TEXT NOT NULL DEFAULT '',
        outcome TEXT NOT NULL DEFAULT '',
        brief TEXT NOT NULL DEFAULT '',
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE INDEX IF NOT EXISTS idx_experiments_user_id ON experiments(user_id)`,
    ],
  },
  {
    id: "002_accounts_and_post_sources",
    statements: [
      `CREATE TABLE IF NOT EXISTS accounts (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        platform TEXT NOT NULL,
        secret TEXT NOT NULL,
        account_name TEXT NOT NULL DEFAULT '',
        synced_at TIMESTAMPTZ,
        warning TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, platform)
      )`,
      `ALTER TABLE posts ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'seed'`,
      `ALTER TABLE posts ADD COLUMN IF NOT EXISTS tags_edited BOOLEAN NOT NULL DEFAULT FALSE`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_user_platform_external
       ON posts(user_id, platform, external_id)
       WHERE external_id IS NOT NULL`,
    ],
  },
];

/**
 * Apply pending database migrations idempotently and record them in schema_migrations.
 */
export async function runMigrations(db: DbClient): Promise<string[]> {
  await db.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  );
  const existing = await db.query<{ id: string }>(
    "SELECT id FROM schema_migrations",
  );
  const applied = new Set(existing.map((row) => row.id));
  const newlyApplied: string[] = [];

  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    for (const statement of migration.statements) {
      await db.query(statement);
    }
    await db.query("INSERT INTO schema_migrations (id) VALUES ($1)", [
      migration.id,
    ]);
    newlyApplied.push(migration.id);
  }

  return newlyApplied;
}
