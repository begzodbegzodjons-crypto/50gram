import { connect } from '@tidbcloud/serverless';
import type { Env } from './types';

export type SqlParam = string | number | boolean | null;
export type Database = ReturnType<typeof connect>;

/** Har so'rov uchun yengil serverless klient yaratiladi (ulalish holati yo'q). */
export function db(env: Env): Database {
  return connect({ url: env.TIDB_URL });
}

/** @tidbcloud/serverless API si: execute(sql, params). */
export async function queryAll<T>(database: Database, sql: string, params: SqlParam[] = []): Promise<T[]> {
  const rows = await database.execute(sql, params);
  return (rows ?? []) as unknown as T[];
}

export async function queryOne<T>(database: Database, sql: string, params: SqlParam[] = []): Promise<T | null> {
  const rows = await queryAll<T>(database, sql, params);
  return rows[0] ?? null;
}

export async function execute(database: Database, sql: string, params: SqlParam[] = []): Promise<void> {
  await database.execute(sql, params);
}

export async function exists(database: Database, sql: string, params: SqlParam[] = []): Promise<boolean> {
  const row = await queryOne<{ present: number }>(database, sql, params);
  return row !== null && Number(row.present) > 0;
}

export async function count(database: Database, sql: string, params: SqlParam[] = []): Promise<number> {
  const row = await queryOne<{ c: number | string }>(database, sql, params);
  return row ? Number(row.c) : 0;
}
