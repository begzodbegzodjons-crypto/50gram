import { sql } from "drizzle-orm";
import { seedState } from "../src/db/schema";
import { db } from "../src/db/index";

async function main() {
  try {
    await db
      .insert(seedState)
      .values({ id: 1, status: "jarayonda", updatedAt: new Date() })
      .onDuplicateKeyUpdate({
        set: {
          status: sql`if(status = 'mukammal' or updated_at < now(3) - interval 180 second, 'jarayonda', status)`,
          updatedAt: sql`if(status = 'mukammal' or updated_at < now(3) - interval 180 second, now(3), updated_at)`,
        },
      });
    console.log("claim OK");
  } catch (e) {
    let cur: unknown = e;
    for (let d = 0; cur && d < 5; d++) {
      const err = cur as { message?: string; cause?: unknown };
      console.log(`[${d}]`, String(err.message ?? cur).slice(0, 300));
      cur = err.cause;
    }
  }
  process.exit(0);
}

main();
