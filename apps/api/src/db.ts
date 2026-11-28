import { connect } from '@tidbcloud/serverless';
import type { ID } from '@50gram/shared';
import type { Env } from './types';

export type SqlParam = string | number | boolean | null;
export type Database = ReturnType<typeof connect>;

/** Har so'rov uchun yengil serverless klient yaratiladi (ulalish holati yo'q). */
export function db(env: Env): Database {
  // Eski ishlab turgan ilova bilan bir xil ustuvorlik: TIDB_DATABASE_URL asosiy,
  // DATABASE_URL faqat zaxira (u eski/ noto'g'ri ulanish bo'lishi mumkin).
  const url = env.TIDB_DATABASE_URL || env.DATABASE_URL || env.TIDB_URL;
  if (!url) throw new Error('TiDB ulanish URLi topilmadi (TIDB_DATABASE_URL / DATABASE_URL / TIDB_URL)');
  return connect({ url });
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

/** INSERT qilganda avtoinkrement ID ni qaytaradi (eski `nuri` jadvallari uchun). */
export async function insertId(database: Database, sql: string, params: SqlParam[] = []): Promise<ID> {
  const result = await database.execute(sql, params, { fullResult: true });
  const id = (result as { lastInsertId?: string | null }).lastInsertId;
  if (id === null || id === undefined || id === '' || id === '0') throw new Error('Insert ID qaytarilmadi');
  return stringId(id);
}

export async function exists(database: Database, sql: string, params: SqlParam[] = []): Promise<boolean> {
  const row = await queryOne<{ present: number }>(database, sql, params);
  return row !== null && Number(row.present) > 0;
}

export async function count(database: Database, sql: string, params: SqlParam[] = []): Promise<number> {
  const row = await queryOne<{ c: number | string }>(database, sql, params);
  return row ? Number(row.c) : 0;
}

/** BIGINT/INT maydonlar JSON da string bo'lib qolishi uchun normalizatsiya. */
export function stringId(value: unknown): ID {
  return value === null || value === undefined ? '' : String(value);
}
