#!/usr/bin/env node
/**
 * Dialekt almashtirgich: src/db/index.ts (aktiv drayver) ni kerakli variantga o'tkazadi.
 *   node scripts/use-dialect.mjs mysql        → TiDB Cloud Serverless HTTP (Cloudflare Workers, production)
 *   node scripts/use-dialect.mjs mysql-local  → lokal MySQL/MariaDB TCP (mysql2)
 * Sxema faqat MySQL (src/db/schema.ts). So'rovlar kodi o'zgarmaydi.
 */
import fs from "node:fs";

const dialect = (process.argv[2] || "").toLowerCase();
if (!["mysql", "mysql-local"].includes(dialect)) {
  console.error("Ishlatish: node scripts/use-dialect.mjs <mysql|mysql-local>");
  process.exit(2);
}
const MAP = {
  mysql: { source: "src/db/index.tidb.ts", label: "TiDB Cloud (Workers/HTTP)" },
  "mysql-local": { source: "src/db/index.mysql.ts", label: "MySQL/MariaDB (lokal TCP)" },
};
const { source, label } = MAP[dialect];
if (!fs.existsSync(source)) {
  console.error(`Xato: ${source} topilmadi`);
  process.exit(2);
}
fs.copyFileSync(source, "src/db/index.ts");
console.log(`dialekt: ${label}`);
console.log(`  src/db/index.ts <- ${source}`);
