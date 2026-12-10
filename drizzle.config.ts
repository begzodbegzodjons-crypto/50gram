import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "mysql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.TIDB_DATABASE_URL || "mysql://root@127.0.0.1:3307/50gram",
  },
});
