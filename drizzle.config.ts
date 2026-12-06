import { defineConfig } from "drizzle-kit";

/**
 * TiDB Cloud (MySQL wire protocol) — migratsiya konfiguratsiyasi.
 * DSN faqat muhitdan: TIDB_DATABASE_URL (postgres protokoli QABUL QILINMAYDI).
 * Ishlatish: TIDB_DATABASE_URL='mysql://…' npx drizzle-kit push
 */
export default defineConfig({
  dialect: "mysql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.TIDB_DATABASE_URL ?? process.env.DATABASE_URL ?? "",
  },
});
