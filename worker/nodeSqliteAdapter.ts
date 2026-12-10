import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type {
  D1LikeDatabase,
  D1PreparedLike,
  D1QueryResult,
} from "./d1Types";

/**
 * Applies migrations/0001_init.sql to a local node:sqlite DatabaseSync
 * and wraps it in the exact Cloudflare D1 async interface for Vitest / local dev.
 */
export function initLocalSqliteForD1(
  sqlite: DatabaseSync,
  migrationPath = resolve(process.cwd(), "migrations/0001_init.sql"),
): D1LikeDatabase {
  sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  const sql = readFileSync(migrationPath, "utf8");
  sqlite.exec(sql);
  return wrapNodeSqliteAsD1(sqlite);
}

export function wrapNodeSqliteAsD1(sqlite: DatabaseSync): D1LikeDatabase {
  const makePrepared = (
    sql: string,
    boundValues: SQLInputValue[] = [],
  ): D1PreparedLike => ({
    bind(...values: unknown[]) {
      return makePrepared(
        sql,
        values.map((v) => (v === undefined ? null : (v as SQLInputValue))),
      );
    },
    async first<T = Record<string, unknown>>(): Promise<T | null> {
      const row = sqlite.prepare(sql).get(...boundValues);
      return (row ?? null) as T | null;
    },
    async all<T = Record<string, unknown>>(): Promise<D1QueryResult<T>> {
      const rows = sqlite.prepare(sql).all(...boundValues) as T[];
      return { results: rows };
    },
    async run() {
      const res = sqlite.prepare(sql).run(...boundValues);
      return { meta: { changes: Number(res.changes ?? 0) } };
    },
  });

  return {
    prepare(sql: string) {
      return makePrepared(sql);
    },
    async batch<T = Record<string, unknown>>(statements: D1PreparedLike[]) {
      const results: Array<D1QueryResult<T>> = [];
      for (const stmt of statements) {
        results.push(await stmt.all<T>());
      }
      return results;
    },
  };
}
