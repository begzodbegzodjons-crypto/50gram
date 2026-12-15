import { createLoginTicket, normalizePhone, PASSWORDLESS_HASH, verifyLoginTicket, verifyPassword } from "../src/lib/auth";

let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = actual === expected;
  if (!ok) failed += 1;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}

check("normalizePhone lokal 9xona", normalizePhone("90 123 45 67"), "+998901234567");
check("normalizePhone to'liq", normalizePhone("+998901234567"), "+998901234567");
check("normalizePhone 998 prefiksiz uzun", normalizePhone("998901234567"), "+998901234567");
check("normalizePhone bo'sh", normalizePhone(""), "+");
check("normalizePhone xarxalti belgilar", normalizePhone("abc901234567"), "+998901234567");

const t = createLoginTicket("+998901234567", "123456");
const parsed = verifyLoginTicket(t);
check("login ticket phone", parsed?.phone, "+998901234567");
check("login ticket code", parsed?.code, "123456");
check("login ticket buzilgan", verifyLoginTicket(`${t}x` as string) === null, true);
check("login ticket noto'g'ri format", verifyLoginTicket("abc.def") === null, true);

check("parolsiz hash parol rad", verifyPassword("har-qanday-parol", PASSWORDLESS_HASH), false);
check("parolsiz hash format tez rad", PASSWORDLESS_HASH.includes("$"), false);

process.exit(failed > 0 ? 1 : 0);
