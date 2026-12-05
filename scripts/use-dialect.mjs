#!/usr/bin/env node
/**
 * Dialekt almashtirgich: src/db/schema.ts ni PostgreSQL yoki MySQL/TiDB variantiga o'tkazadi.
 *   node scripts/use-dialect.mjs mysql     → schema.mysql.ts nusxalanadi (TiDB/Workers)
 *   node scripts/use-dialect.mjs postgres  → schema.pg.ts nusxalanadi (Node/Docker)
 * So'rovlar kodi o'zgarmaydi: jadval va ustun nomlari ikki variantda bir xil.
 */
import fs from "node:fs";
const dialect = (process.argv[2] || "").toLowerCase();
if (!["mysql", "mysql-local", "postgres", "pg"].includes(dialect)) {
  console.error("Ishlatish: node scripts/use-dialect.mjs <mysql|mysql-local|postgres>");
  process.exit(2);
}
const MAP = {
  mysql: { schema: "src/db/schema.mysql.ts", driver: "src/db/index.tidb.ts", label: "TiDB Cloud (Workers/HTTP)" },
  "mysql-local": { schema: "src/db/schema.mysql.ts", driver: "src/db/index.mysql.ts", label: "MySQL/MariaDB (lokal TCP)" },
  postgres: { schema: "src/db/schema.pg.ts", driver: "src/db/index.pg.ts", label: "PostgreSQL (Node/Docker)" },
  pg: { schema: "src/db/schema.pg.ts", driver: "src/db/index.pg.ts", label: "PostgreSQL (Node/Docker)" },
};
const target = MAP[dialect].schema;
const driver = MAP[dialect].driver;
if (!fs.existsSync(target)) {
  console.error(`❌ ${target} topilmadi`);
  process.exit(2);
}
if (!fs.existsSync(driver)) {
  console.error(`❌ ${driver} topilmadi`);
  process.exit(2);
}
fs.copyFileSync(target, "src/db/schema.ts");
fs.copyFileSync(driver, "src/db/index.ts");
console.log(`✓ dialekt: ${MAP[dialect].label}`);
console.log(`  src/db/schema.ts ← ${target}`);
console.log(`  src/db/index.ts  ← ${driver}`);
