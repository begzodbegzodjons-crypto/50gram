/**
 * CI seed: TiDB'ga demo ma'lumotlarni idempotent yozish.
 * Deploy workflow'ning migrate job'idan chaqiriladi:
 *   node scripts/use-dialect.mjs mysql && npx tsx scripts/tidb-seed.ts
 */
import { spawnSync } from "node:child_process";

const dsn = process.env.TIDB_DATABASE_URL;
if (!dsn) {
  console.error("TIDB_DATABASE_URL talab qilinadi");
  process.exit(1);
}

const result = spawnSync("npx", ["tsx", "scripts/seed-run.ts"], {
  stdio: "inherit",
  env: process.env,
});
process.exit(result.status ?? 1);
