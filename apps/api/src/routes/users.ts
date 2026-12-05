import { Hono } from 'hono';
import { z } from 'zod';
import type { ID, User } from '@50gram/shared';
import { currentUserId } from '../auth';
import { db, execute, queryAll, queryOne, type Database, type SqlParam } from '../db';
import { conflict, notFound } from '../errors';
import { createNotification, getLegacyUserRow, userDto } from '../services';
import { ensureNewTables } from './system';
import type { AppEnv, LegacyUserRow } from '../types';
import { isUrlOrPath, newId, nowDb, parseJson, requirePositiveId } from '../utils';

export const userRoutes = new Hono<AppEnv>();
/** Eski foydalanuvchilar boshqa profillarda telefon raqamini ko'rmaydi. */
function publicUser(user: User, viewerId: ID): User {
  return user.id === viewerId ? user : { ...user, phone: '' };
}

userRoutes.get('/me', (c) => c.json(userDto(c.get('user'))));

userRoutes.patch('/me', async (c) => {
  const input = await parseJson(
    c.req.raw,
    z
      .object({
        displayName: z.string().min(1).max(120).optional(),
        username: z.string().min(3).max(32).regex(/^[A-Za-z0-9_]+$/).optional(),
        bio: z.string().max(500).nullable().optional(),
        avatarUrl: z
          .string()
          .max(1024)
          .refine(isUrlOrPath, 'URL yoki / bilan boshlangan yo\'l kerak')
          .nullable()
          .optional(),
        city: z.string().max(120).nullable().optional(),
        settingsJson: z.union([z.string().max(8000), z.record(z.string(), z.unknown())]).optional(),
      })
      .strict(),
  );
  const database = db(c.env);
  const userId = currentUserId(c);

  if (input.username) {
    const existing = await queryOne<{ id: ID }>(
      database,
      'SELECT id FROM nuri.users WHERE username = ? AND id <> ? LIMIT 1',
      [input.username, userId],
    );
    if (existing) throw conflict('Bu username allaqachon ishlatilmoqda');
  }

  const columns: Array<[string, SqlParam]> = [];
  if (input.displayName !== undefined) {
    const parts = input.displayName.trim().split(/\s+/);
    columns.push(['first_name', parts[0] ?? '']);
    columns.push(['last_name', parts.slice(1).join(' ')]);
  }
  if (input.username !== undefined) columns.push(['username', input.username]);
  if (input.bio !== undefined) columns.push(['bio', input.bio]);
  if (input.avatarUrl !== undefined) columns.push(['avatar_url', input.avatarUrl]);
  if (input.city !== undefined) columns.push(['city', input.city]);
  if (input.settingsJson !== undefined) {
    columns.push([
      'settings_json',
      typeof input.settingsJson === 'string' ? input.settingsJson : JSON.stringify(input.settingsJson),
    ]);
  }
  if (columns.length > 0) {
    const assignments = columns.map(([column]) => `${column} = ?`).join(', ');
    await execute(database, `UPDATE nuri.users SET ${assignments} WHERE id = ?`, [
      ...columns.map(([, value]) => value),
      userId,
    ]);
  }
  const updated = await getLegacyUserRow(database, userId);
  if (!updated) throw notFound();
  return c.json(userDto(updated));
});

/** O'zbek ismlaridagi turli apostroflar (`'` `‘` `’` `ʼ`) bir xil qidiriladi. */
function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/['‘’ʼ`´]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** SQL tomonida ham apostroflarni olib tashlaymiz — `To'xtasinov` va `To‘xtasinov` bir xil. */
function cleanSql(column: string): string {
  const expr = `COALESCE(${column}, '')`;
  return `LOWER(REPLACE(REPLACE(REPLACE(REPLACE(${expr}, '''', ''), '‘', ''), '’', ''), 'ʼ', ''))`;
}

userRoutes.get('/users/search', async (c) => {
  // `@username` shaklida kiritilgan so'rov ham ishlashi kerak.
  const query = (c.req.query('q') ?? '').trim().replace(/^@+/, '');
  if (query.length < 2) return c.json([]);
  const viewerId = currentUserId(c);
  const database = db(c.env);
  const normalized = normalizeSearchText(query);
  const like = `%${normalized}%`;
  const digits = query.replace(/\D/g, '');
  // Eski ilovada 8 bilan boshlangan mahalliy raqamlar ham uchraydi.
  const localDigits = digits.startsWith('8') && digits.length === 10 ? digits.slice(1) : digits;
  const strippedPhone = "REPLACE(REPLACE(REPLACE(COALESCE(u.phone, ''), '+', ''), ' ', ''), '-', '')";
  // Telefon qidiruvi faqat raqam ko'rinishidagi so'rovlarda ishlaydi; aks holda
  // `ui_test_v311` kabi username ichidagi 3 raqam tasodifiy mos keladi.
  const phoneLike = digits.length >= 6 && /^[+\d][\d\s()-]*$/.test(query);
  const phoneCandidates = phoneLike
    ? [...new Set([digits, localDigits])].filter((value) => value.length >= 6)
    : [];

  // Aniq mosliklar birinchi chiqadi: username, telefon, keyin ism/familiya.
  const rankParts = [`WHEN ${cleanSql('u.username')} = ? THEN 0`];
  const params: SqlParam[] = [normalized];
  for (const candidate of phoneCandidates) {
    rankParts.push(`WHEN LOCATE(?, ${strippedPhone}) > 0 THEN 1`);
    params.push(candidate);
  }
  rankParts.push(`WHEN ${cleanSql('u.first_name')} = ? OR ${cleanSql('u.last_name')} = ? THEN 2`);
  params.push(normalized, normalized);
  const relevance = `CASE ${rankParts.join(' ')} ELSE 3 END`;

  await ensureNewTables(c.env);
  params.push(viewerId, like, like, like, like);
  for (const candidate of phoneCandidates) {
    params.push(candidate);
  }
  const phoneCondition = phoneCandidates.map(() => ` OR LOCATE(?, ${strippedPhone}) > 0`).join('');

  // Qidiruvda ko'rinish overlay'i qo'llanmaydi: foydalanuvchi aniq ism,
  // username yoki telefon bilan istalgan ro'yxatdan o'tgan odamni topa olishi
  // kerak. Katalog (directory) esa faqat kontakt/suhbatdoshlarni ko'rsatadi.
  const rows = await queryAll<LegacyUserRow>(
    database,
    `SELECT u.*, ${relevance} AS relevance FROM nuri.users u
     WHERE u.id <> ?
       AND (
         ${cleanSql('u.first_name')} LIKE ?
         OR ${cleanSql('u.last_name')} LIKE ?
         OR ${cleanSql('u.username')} LIKE ?
         OR CONCAT(${cleanSql('u.first_name')}, ' ', ${cleanSql('u.last_name')}) LIKE ?
         ${phoneCondition}
       )
     ORDER BY relevance ASC, u.id DESC LIMIT 50`,
    params,
  );
  return c.json(rows.map((row) => publicUser(userDto(row), viewerId)));
});

/**
 * Kontaktlar bo'limi: faqat izlab topib yozishilgan yoki haqiqiy xabari bor
 * suhbatdoshlar. Ro'yxatdan o'tgan hamma foydalanuvchilar ko'rsatilmaydi.
 */
userRoutes.get('/users/directory', async (c) => {
  const viewerId = currentUserId(c);
  const limit = Math.min(50, Math.max(1, Number(c.req.query('limit') ?? 30) || 30));
  const offset = Math.min(100000, Math.max(0, Number(c.req.query('cursor') ?? 0) || 0));
  const database = db(c.env);
  await ensureNewTables(c.env);
  const rows = await queryAll<LegacyUserRow>(
    database,
    `SELECT u.* FROM nuri.users u
     WHERE u.id <> ?
       AND NOT EXISTS (
         SELECT 1 FROM g2_user_overrides h
         WHERE (h.viewer_id = ? OR h.viewer_id = '*') AND h.target_id = u.id AND h.state = 'hidden'
       )
       AND (
         EXISTS (
           SELECT 1 FROM g2_user_overrides contact
           WHERE contact.viewer_id = ? AND contact.target_id = u.id AND contact.state = 'contact'
         )
         OR EXISTS (
           SELECT 1 FROM nuri.conversations c
           JOIN nuri.conversation_members m1
             ON m1.conversation_id = c.id AND m1.user_id = ?
           JOIN nuri.conversation_members m2
             ON m2.conversation_id = c.id AND m2.user_id = u.id
           WHERE (c.type = 'direct' OR c.type = '0' OR c.type = 0 OR c.type IS NULL)
             AND EXISTS (SELECT 1 FROM nuri.messages msg WHERE msg.conversation_id = c.id)
         )
       )
     ORDER BY u.id DESC LIMIT ? OFFSET ?`,
    [viewerId, viewerId, viewerId, viewerId, limit + 1, offset],
  );
  const items = rows.slice(0, limit).map((row) => publicUser(userDto(row), viewerId));
  return c.json({
    items,
    nextCursor: rows.length > limit ? String(offset + limit) : null,
  });
});

/** Kontaktni qo'lda saqlash: yangi overlay qatori, `nuri` ga tegmaydi. */
async function setSavedContact(
  database: Database,
  viewerId: ID,
  targetId: ID,
  saved: boolean,
): Promise<void> {
  await execute(
    database,
    `INSERT INTO g2_user_overrides (id, viewer_id, target_id, state, reason, created_at)
     VALUES (?, ?, ?, ?, 'manual-contact', ?)
     ON DUPLICATE KEY UPDATE state = VALUES(state), reason = VALUES(reason), created_at = VALUES(created_at)`,
    [
      newId(),
      String(viewerId),
      String(targetId),
      saved ? 'contact' : 'removed',
      nowDb(),
    ],
  );
}

userRoutes.post('/users/:id/contact', async (c) => {
  const targetId = requirePositiveId(c.req.param('id'), 'userId');
  const viewerId = currentUserId(c);
  if (targetId === viewerId) throw conflict('O\'zingizni kontaktga saqlay olmaysiz');
  const database = db(c.env);
  const target = await getLegacyUserRow(database, targetId);
  if (!target) throw notFound('Foydalanuvchi topilmadi');
  await ensureNewTables(c.env);
  await setSavedContact(database, viewerId, targetId, true);
  return c.json({ saved: true });
});

userRoutes.delete('/users/:id/contact', async (c) => {
  const targetId = requirePositiveId(c.req.param('id'), 'userId');
  const viewerId = currentUserId(c);
  const database = db(c.env);
  await ensureNewTables(c.env);
  await setSavedContact(database, viewerId, targetId, false);
  return c.json({ saved: false });
});

userRoutes.get('/users/:id', async (c) => {
  const viewerId = currentUserId(c);
  const userId = requirePositiveId(c.req.param('id'), 'userId');
  const row = await getLegacyUserRow(db(c.env), userId);
  if (!row) throw notFound('Foydalanuvchi topilmadi');
  return c.json(publicUser(userDto(row), viewerId));
});

type FollowSchema = 'pair' | 'follower';
let followSchemaPromise: Promise<FollowSchema> | null = null;

/**
 * Obunalar yangi `g2_follows` jadvalida saqlanadi. Jadval oldindan yaratilgan
 * bo'lishi mumkin (follower/following ustunlari), shuning uchun ustunlar bir marta
 * aniqlanadi va mos keladigan INSERT ishlatiladi. Hech qanday eski jadval o'zgartirilmaydi.
 */
async function ensureFollowsTable(database: Database): Promise<FollowSchema> {
  if (!followSchemaPromise) {
    followSchemaPromise = (async () => {
      await execute(
        database,
        `CREATE TABLE IF NOT EXISTS g2_follows (
           id VARCHAR(26) NOT NULL PRIMARY KEY,
           user_id VARCHAR(32) NULL,
           target_id VARCHAR(32) NULL,
           follower_id VARCHAR(32) NULL,
           following_id VARCHAR(32) NULL,
           active TINYINT(1) NOT NULL DEFAULT 1,
           created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
           UNIQUE KEY uq_g2_follows_pair (user_id, target_id),
           UNIQUE KEY uq_g2_follows_follower (follower_id, following_id),
           KEY idx_g2_follows_following (following_id)
         ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      );
      try {
        await queryAll(database, 'SELECT user_id, target_id FROM g2_follows LIMIT 0');
        return 'pair' as FollowSchema;
      } catch {
        return 'follower' as FollowSchema;
      }
    })().catch((error: unknown) => {
      followSchemaPromise = null;
      throw error;
    });
  }
  return followSchemaPromise;
}

let followStateReady = false;

/** `unfollow` holati yangi `g2_reactions` da saqlanadi (qator o'chirilmaydi). */
async function ensureFollowStateTable(database: Database): Promise<void> {
  if (followStateReady) return;
  await execute(
    database,
    `CREATE TABLE IF NOT EXISTS g2_reactions (
       id VARCHAR(26) NOT NULL PRIMARY KEY,
       user_id VARCHAR(32) NOT NULL,
       entity_type VARCHAR(24) NOT NULL,
       entity_id VARCHAR(32) NOT NULL,
       state VARCHAR(8) NOT NULL DEFAULT 'on',
       emoji VARCHAR(32) NULL,
       created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
       UNIQUE KEY uq_g2_reactions_pair (user_id, entity_type, entity_id),
       KEY idx_g2_reactions_entity (entity_type, entity_id)
     ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  );
  followStateReady = true;
}

async function setFollowState(database: Database, actorId: ID, targetId: ID, active: boolean): Promise<void> {
  await ensureFollowStateTable(database);
  const state = active ? 'on' : 'off';
  await execute(
    database,
    `INSERT INTO g2_reactions (id, user_id, entity_type, entity_id, state, created_at)
     VALUES (?, ?, 'follow', ?, ?, ?)
     ON DUPLICATE KEY UPDATE state = ?`,
    [newId(), actorId, targetId, state, nowDb(), state],
  );
}

/** Obuna holati serverdan o'qiladi; localStorage faqat kesh hisoblanadi. */
async function getFollowState(database: Database, actorId: ID, targetId: ID): Promise<boolean> {
  await ensureFollowStateTable(database);
  const state = await queryOne<{ state: string }>(
    database,
    `SELECT state FROM g2_reactions
      WHERE user_id = ? AND entity_type = 'follow' AND entity_id = ? LIMIT 1`,
    [actorId, targetId],
  );
  if (state) return state.state === 'on';
  const schema = await ensureFollowsTable(database);
  const row =
    schema === 'pair'
      ? await queryOne<{ active: number | string }>(
          database,
          'SELECT active FROM g2_follows WHERE user_id = ? AND target_id = ? LIMIT 1',
          [actorId, targetId],
        )
      : await queryOne<{ active: number | string }>(
          database,
          'SELECT active FROM g2_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
          [actorId, targetId],
        );
  return row ? Number(row.active) !== 0 : false;
}

userRoutes.post('/users/:id/follow', async (c) => {
  const targetId = requirePositiveId(c.req.param('id'), 'userId');
  const actorId = currentUserId(c);
  if (targetId === actorId) throw conflict('O\'zingizga obuna bo\'la olmaysiz');
  const database = db(c.env);
  const target = await getLegacyUserRow(database, targetId);
  if (!target) throw notFound('Foydalanuvchi topilmadi');

  const schema = await ensureFollowsTable(database);
  const createdAt = nowDb();
  if (schema === 'pair') {
    await execute(
      database,
      `INSERT INTO g2_follows (id, user_id, target_id, active, created_at) VALUES (?, ?, ?, 1, ?)
       ON DUPLICATE KEY UPDATE active = 1, created_at = ?`,
      [newId(), actorId, targetId, createdAt, createdAt],
    );
  } else {
    await execute(
      database,
      `INSERT INTO g2_follows (id, follower_id, following_id, created_at) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE created_at = ?`,
      [newId(), actorId, targetId, createdAt, createdAt],
    );
  }
  await setFollowState(database, actorId, targetId, true);
  await createNotification(c.env, database, {
    userId: targetId,
    actorId,
    type: 'follow',
    entityId: actorId,
    body: 'Sizga obuna bo\'ldi',
  });
  return c.json({ following: true });
});

/** Obunani bekor qilish qatorni O'CHIRMASDAN, holatni yangi jadvalda belgilaydi. */
userRoutes.delete('/users/:id/follow', async (c) => {
  const targetId = requirePositiveId(c.req.param('id'), 'userId');
  const actorId = currentUserId(c);
  const database = db(c.env);
  const schema = await ensureFollowsTable(database);
  const createdAt = nowDb();
  if (schema === 'pair') {
    await execute(
      database,
      `INSERT INTO g2_follows (id, user_id, target_id, active, created_at) VALUES (?, ?, ?, 0, ?)
       ON DUPLICATE KEY UPDATE active = 0, created_at = ?`,
      [newId(), actorId, targetId, createdAt, createdAt],
    );
  } else {
    // Eski follower/following sxemasida `active` ustuni bo'lsa ham belgilaymiz;
    // bo'lmasa holat g2_reactions da saqlanadi.
    await execute(
      database,
      'UPDATE g2_follows SET active = 0 WHERE follower_id = ? AND following_id = ?',
      [actorId, targetId],
    ).catch(() => undefined);
  }
  await setFollowState(database, actorId, targetId, false);
  return c.json({ following: false });
});

userRoutes.get('/users/:id/follow', async (c) => {
  const targetId = requirePositiveId(c.req.param('id'), 'userId');
  const actorId = currentUserId(c);
  const following = await getFollowState(db(c.env), actorId, targetId);
  return c.json({ following });
});

/** Profildagi obunachi/obuna sonlari — faqat haqiqiy `g2_follows` qatorlaridan. */
userRoutes.get('/users/:id/stats', async (c) => {
  const userId = requirePositiveId(c.req.param('id'), 'userId');
  const database = db(c.env);
  const schema = await ensureFollowsTable(database);
  await ensureFollowStateTable(database);
  // Obunani bekor qilish qatorni o'chirmaydi; g2_reactions.state='off' bo'lgan
  // juftliklar hisoblanmaydi.
  const sql =
    schema === 'pair'
      ? `SELECT
           (SELECT COUNT(*) FROM g2_follows f WHERE f.target_id = ? AND f.active = 1
             AND NOT EXISTS (
               SELECT 1 FROM g2_reactions r WHERE r.user_id = f.user_id
                 AND r.entity_type = 'follow' AND r.entity_id = f.target_id AND r.state = 'off'
             )) AS followers,
           (SELECT COUNT(*) FROM g2_follows f WHERE f.user_id = ? AND f.active = 1
             AND NOT EXISTS (
               SELECT 1 FROM g2_reactions r WHERE r.user_id = f.user_id
                 AND r.entity_type = 'follow' AND r.entity_id = f.target_id AND r.state = 'off'
             )) AS following`
      : `SELECT
           (SELECT COUNT(*) FROM g2_follows f WHERE f.following_id = ?
             AND NOT EXISTS (
               SELECT 1 FROM g2_reactions r WHERE r.user_id = f.follower_id
                 AND r.entity_type = 'follow' AND r.entity_id = f.following_id AND r.state = 'off'
             )) AS followers,
           (SELECT COUNT(*) FROM g2_follows f WHERE f.follower_id = ?
             AND NOT EXISTS (
               SELECT 1 FROM g2_reactions r WHERE r.user_id = f.follower_id
                 AND r.entity_type = 'follow' AND r.entity_id = f.following_id AND r.state = 'off'
             )) AS following`;
  const row = await queryOne<{ followers: number | string; following: number | string }>(
    database,
    sql,
    [userId, userId],
  );
  return c.json({
    followers: row ? Number(row.followers) : 0,
    following: row ? Number(row.following) : 0,
  });
});
