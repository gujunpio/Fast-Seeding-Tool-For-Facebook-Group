/**
 * Minimal Cloudflare D1-compatible database interface.
 * Works directly with Cloudflare's native `env.DB` binding in production
 * AND with our lightweight `node:sqlite` shim in local Vitest tests.
 */

export interface D1RunMeta {
  changes?: number;
}

export interface D1QueryResult<T = Record<string, unknown>> {
  results: T[];
  meta?: D1RunMeta;
}

export interface D1PreparedLike {
  bind(...values: unknown[]): D1PreparedLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1QueryResult<T>>;
  run(): Promise<{ meta?: D1RunMeta }>;
}

export interface D1LikeDatabase {
  prepare(sql: string): D1PreparedLike;
  batch<T = Record<string, unknown>>(
    statements: D1PreparedLike[],
  ): Promise<Array<D1QueryResult<T>>>;
}

export interface FetcherLike {
  fetch(request: Request | string): Promise<Response>;
}

export interface WorkerBindings {
  DB: D1LikeDatabase;
  ASSETS?: FetcherLike;
  APP_SECRET: string;
  ADMIN_PASSWORD?: string;
}
