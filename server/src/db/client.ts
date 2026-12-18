import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";

export interface DbClient {
  query<T = Record<string, any>>(sql: string, args?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

/**
 * Create a PostgreSQL client using pg.Pool when DATABASE_URL is provided,
 * or embedded PGlite otherwise.
 */
export function createDb(opts?: {
  databaseUrl?: string;
  dataDir?: string;
}): DbClient {
  const databaseUrl = opts?.databaseUrl ?? process.env.DATABASE_URL;
  const dataDir = opts?.dataDir ?? (process.env.DATA_DIR || ".data");

  if (databaseUrl) {
    const pool = new Pool({ connectionString: databaseUrl });
    return {
      async query<T = Record<string, any>>(sql: string, args: unknown[] = []) {
        const res = await pool.query(sql, args);
        return res.rows as T[];
      },
      async close() {
        await pool.end();
      },
    };
  }

  const pglite = new PGlite(dataDir);
  return {
    async query<T = Record<string, any>>(sql: string, args: unknown[] = []) {
      const res = await pglite.query(sql, args);
      return res.rows as T[];
    },
    async close() {
      await pglite.close();
    },
  };
}
