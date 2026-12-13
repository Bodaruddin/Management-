import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

let _pool: pg.Pool | undefined;
let _db: ReturnType<typeof drizzle> | undefined;

export function getPool(): pg.Pool {
  if (!_pool) {
    const databaseUrl =
      process.env.RENDER_DATABASE_URL ??
      process.env.APP_DATABASE_URL ??
      process.env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error(
        "RENDER_DATABASE_URL must be set. Add the hosted PostgreSQL connection string.",
      );
    }
    _pool = new Pool({
      connectionString: databaseUrl,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      statement_timeout: 15_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      maxLifetimeSeconds: 60 * 60,
    });
  }
  return _pool;
}

export function getDb() {
  if (!_db) {
    _db = drizzle(getPool(), { schema });
  }
  return _db;
}

// Legacy exports for any existing code that imports pool/db directly
export const pool = new Proxy({} as pg.Pool, {
  get(_t, prop) { return (getPool() as any)[prop]; },
});
export const db = new Proxy({} as ReturnType<typeof drizzle>, {
  get(_t, prop) { return (getDb() as any)[prop]; },
});

export * from "./schema";
