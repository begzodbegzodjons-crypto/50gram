import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  ...nextCoreWebVitals,
  {
    rules: {
      // Admin panel sahifalari server'dan ma'lumot yuklash uchun standart
      // useEffect + fetch pattern ishlatadi (bu qat'iy qoida SPA'da noto'g'ri ogohlantiradi)
      "react-hooks/set-state-in-effect": "off",
    },
  },
  globalIgnores([".next/**", ".open-next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
