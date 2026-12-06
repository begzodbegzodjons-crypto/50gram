#!/usr/bin/env node
/**
 * Dialekt almashtirgich: src/db/schema.ts ni faqat MySQL/TiDB variantiga o'tkazadi.
 *   node scripts/use-dialect.mjs mysql        → TiDB Serverless HTTP (Workers)
 *   node scripts/use-dialect.mjs mysql-local  → lokal MySQL/MariaDB TCP
 * PostgreSQL dialekti olib tashlandi: TiDB faqat MySQL wire protokoli bilan gaplashadi.
 * So'rovlar kodi o'zgarmaydi: jadval va ustun nomlari bir xil.
 */
import fs from "node:fs";
const dialect = (process.argv[2] || "").toLowerCase();
if (!["mysql", "mysql-local"].includes(dialect)) {
  console.error("Ishlatish: node scripts/use-dialect.mjs <mysql|mysql-local>");
  process.exit(2);
}
const MAP = {
  mysql: { schema: "src/db/schema.mysql.ts", driver: "src/db/index.tidb.ts", label: "TiDB Cloud (Workers/HTTP)" },
  "mysql-local": { schema: "src/db/schema.mysql.ts", driver: "src/db/index.mysql.ts", label: "MySQL/MariaDB (lokal TCP)" },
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
