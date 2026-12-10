/** CI seed entrypoint — scripts/tidb-seed.mjs tomonidan chaqiriladi. */
import { runSeedOnce } from "../src/db/seed";

async function main() {
  await runSeedOnce();
  console.log("50gram seed yakunlandi (mukammal).");
}

main().catch((e) => {
  let cur: unknown = e;
  for (let d = 0; cur && d < 5; d++) {
    console.error(`[cause ${d}]`, String((cur as { message?: string }).message ?? cur).slice(0, 300));
    if (d === 1) {
      try { console.error("[cause 1 json]", JSON.stringify(cur, Object.getOwnPropertyNames(cur as object))); } catch { console.error("[cause 1 json] stringify failed:", String(cur)); }
    }
    cur = (cur as { cause?: unknown }).cause;
  }
  process.exit(1);
});
