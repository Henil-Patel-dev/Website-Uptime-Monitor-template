import { createRequire } from "node:module";
import { neon } from "@neondatabase/serverless";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SqlTag = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Record<string, any>[]>;

const globalForDb = globalThis as unknown as {
  __pgSqlPool?: SqlTag;
};

/**
 * Return a tagged-template SQL client.
 * Uses Neon HTTP driver for *.neon.tech URLs and TCP `postgres` driver elsewhere.
 */
export function getDb(): SqlTag {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set.");
  }

  if (databaseUrl.includes(".neon.tech")) {
    return neon(databaseUrl) as unknown as SqlTag;
  }

  if (!globalForDb.__pgSqlPool) {
    const require = createRequire(import.meta.url);
    const pgFactory = require("postgres") as (url: string, opts?: { max?: number }) => SqlTag;
    globalForDb.__pgSqlPool = pgFactory(databaseUrl, { max: 10 });
  }
  return globalForDb.__pgSqlPool;
}
