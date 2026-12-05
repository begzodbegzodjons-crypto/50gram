/**
 * v327 — ACTIONS: "50 Gram Zbekiston №1" ilovasining SAQLASH shartnomasi.
 *
 * Arxiv ilovasi (GramApp) bitta endpoint orqali ishlaydi:
 *   POST /api/actions { action, args } → 200 { data } | 4xx { error }
 *   action "records.list"   args { collection } → { records: [{ id, value }] }
 *   action "records.create" args { collection, value, idempotency_key }
 *                            → { record: { id, value } }
 *
 * Javob shakli AYNAN arxiv klientining api() kutganiga mos (flat {data}/{error}).
 * Yozuvlar g2_gram_records jadvalida (TiDB) saqlanadi — sahifa yangilansa
 * postlar/xabarlar QAYTIB KELADI (ega: «TiDB ma'lumotlariga moslab»).
 * ODDIY himoya: to'plam whitelist, value ≤64KB, IP-bo'yicha yengil limiter.
 */
import { Hono } from 'hono';
import { db, execute, queryAll } from '../db';
import type { AppEnv } from '../types';
import { ensureNewTables } from './system';

const COLLECTIONS = new Set(['gram_posts', 'gram_messages']);
const COLLECTION_RE = /^[a-z0-9_]{1,64}$/;
const KEY_RE = /^[A-Za-z0-9._:-]{1,100}$/;
const VALUE_MAX = 64 * 1024;

/** Yengil per-IP limiter (per-isolate; global hujum himoyasi Cloudflare'da). */
const hits = new Map<string, { n: number; reset: number }>();
function rateLimited(ip: string, limit: number): boolean {
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || now > rec.reset) {
    hits.set(ip, { n: 1, reset: now + 60_000 });
    // Xaritani siqib turamiz (uzoq ishlaydigan izolatda o'sib ketmasin)
    if (hits.size > 5_000) {
      for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
    }
    return false;
  }
  rec.n += 1;
  return rec.n > limit;
}

function recordId(collection: string, key: string): string {
  return `${collection}:${key}`;
}

function randomKey(): string {
  return 'r' + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
}

export const actionRoutes = new Hono<AppEnv>();

actionRoutes.post('/actions', async (c) => {
  const ip =
    c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for') || 'anon';
  if (rateLimited(ip, 120)) {
    return c.json({ error: 'Juda ko‘p so‘rov — birozdan keyin urinib ko‘ring' }, 429);
  }

  let body: { action?: unknown; args?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'JSON noto‘g‘ri' }, 400);
  }

  const action = typeof body.action === 'string' ? body.action : '';
  const args =
    body.args && typeof body.args === 'object'
      ? (body.args as Record<string, unknown>)
      : {};

  // --- records.list ---
  if (action === 'records.list') {
    const collection = String(args.collection ?? '');
    if (!COLLECTION_RE.test(collection) || !COLLECTIONS.has(collection)) {
      return c.json({ error: 'Noma‘lum to‘plam' }, 400);
    }
    try {
      // Jadval mavjudligini kafolatlaymiz (idempotent, per-isolate kesh)
      await ensureNewTables(c.env);
      const database = db(c.env);
      const rows = await queryAll<{ id: string; value: string }>(
        database,
        'SELECT id, value FROM g2_gram_records WHERE collection = ? ORDER BY created_at ASC, id ASC LIMIT 200',
        [collection],
      );
      const records: { id: string; value: unknown }[] = [];
      for (const r of rows) {
        try {
          records.push({ id: r.id, value: JSON.parse(r.value) });
        } catch {
          // Buzilgan yozuv — o'tkazib yuboriladi, qolganlari ishlaydi
        }
      }
      return c.json({ data: { records } });
    } catch (err) {
      console.error('[actions] list xato:', err);
      return c.json({ error: 'Saqlash xizmatida xatolik' }, 500);
    }
  }

  // --- records.create ---
  if (action === 'records.create') {
    const collection = String(args.collection ?? '');
    if (!COLLECTION_RE.test(collection) || !COLLECTIONS.has(collection)) {
      return c.json({ error: 'Noma‘lum to‘plam' }, 400);
    }
    const value = args.value;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return c.json({ error: 'value obyekt bo‘lishi kerak' }, 400);
    }
    const serialized = JSON.stringify(value);
    if (serialized.length > VALUE_MAX) {
      return c.json({ error: 'Yozuv juda katta' }, 413);
    }
    const rawKey = String(args.idempotency_key ?? '');
    const key = KEY_RE.test(rawKey) ? rawKey : randomKey();
    const id = recordId(collection, key);
    try {
      // Jadval mavjudligini kafolatlaymiz (idempotent, per-isolate kesh)
      await ensureNewTables(c.env);
      const database = db(c.env);
      // Idempotent: bir xil idempotency_key qayta kelsa — bitta qator
      // yangilanadi (retry dublikati yo'q). VALUES() o'rniga param 2 marta.
      await execute(
        database,
        'INSERT INTO g2_gram_records (id, collection, value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = ?',
        [id, collection, serialized, serialized],
      );
      return c.json({ data: { record: { id, value } } });
    } catch (err) {
      console.error('[actions] create xato:', err);
      return c.json({ error: 'Saqlash xizmatida xatolik' }, 500);
    }
  }

  return c.json({ error: 'Noma‘lum amal' }, 400);
});
