#!/usr/bin/env node
/**
 * 50gram ma'lumotlar bazasi migratsiyasi.
 * Ishlatish: npm run db:migrate
 * TIDB_URL, TIDB_USERNAME, TIDB_PASSWORD .env.local yoki muhit o'zgaruvchilaridan olinadi.
 */
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { connect } from '@tidbcloud/serverless';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

/** Oddiy .env.local parseri (dotenv dependenciesiz). */
function loadEnvFile(path) {
  if (!existsSync(path)) return {};
  const result = {};
  const lines = readFileSync(path, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/i);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.split(/\s+#/)[0].trim();
    }
    result[match[1]] = value;
  }
  return result;
}

async function main() {
  const fileEnv = loadEnvFile(resolve(root, '.env.local'));
  const env = { ...fileEnv, ...process.env };
  if (!env.TIDB_URL) {
    throw new Error('TIDB_URL topilmadi. .env.local fayliga yoki muhitga TIDB_URL o\'rnating.');
  }

  const schemaPath = resolve(root, 'db', 'schema.sql');
  const schema = await readFile(schemaPath, 'utf8');

  // Oddiy bo'linish yetarli, chunki sxemada trigger yoki prosedura yo'q.
  const statements = schema
    .split(';')
    .map((part) => part.replace(/^--.*$/gm, '').trim())
    .filter((part) => part.length > 0)
    .map((part) => part + ';');

  console.log(`TIDB_URL: ${maskUrl(env.TIDB_URL)}`);
  console.log(`${statements.length} ta DDL bayonoti topildi: ${schemaPath}`);

  const db = connect({ url: env.TIDB_URL });
  for (let i = 0; i < statements.length; i++) {
    const statement = statements[i];
    const label = statement.match(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+`?(\w+)`?/i)?.[1] ?? `bayonot ${i + 1}`;
    process.stdout.write(`[${i + 1}/${statements.length}] ${label} ... `);
    try {
      await db.execute(statement);
      console.log('ok');
    } catch (error) {
      console.error('XATO');
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
      throw error;
    }
  }
  console.log('Migratsiya muvaffaqiyatli tugadi.');
}

function maskUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.password) parsed.password = '***';
    return parsed.toString();
  } catch {
    return '<not-a-url>';
  }
}

main().catch((error) => {
  console.error('Migratsiya bajarilmadi:', error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
