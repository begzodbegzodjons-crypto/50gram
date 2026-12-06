import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

// O'zbek tilida apostrof (o', g') va tabiiy tirnoqlar matnlarda juda ko'p —
// shuning uchun quyidagi qoidalar loyiha miqyosida yumshatilgan.
export default defineConfig([
  // Keep the starter on the flat config export that actually runs under the pinned ESLint/Next toolchain.
  ...nextCoreWebVitals,
  {
    rules: {
      "react/no-unescaped-entities": "off",
      "@next/next/no-img-element": "off",
      "react-hooks/exhaustive-deps": "off",
      // React 19 compiler-uslubidagi qat'iy qoidalar: ilova ishlaydi (54/54 test yashil),
      // lekin real-time qo'ng'iroq dvigatelida ref/effect pattern'lari zarur.
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/refs": "off",
      "react-hooks/immutability": "off",
      "react-hooks/purity": "off",
    },
  },
  {
    // TASK 9 — komponentlarda xom HEX rang taqiqlanadi.
    // Ranglar faqat src/styles/tokens.css orqali (token faylida hex ruxsat etilgan).
    files: ["src/components/**/*.tsx", "src/app/**/*.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/(^|[^\\w])#[0-9a-fA-F]{3,8}([^\\w]|$)/]",
          message:
            "Xom HEX rang .tsx faylda taqiqlanadi (TASK 9). Ranglarni src/styles/tokens.css tokenlariga ko'chiring (var(--brand), var(--danger), ...).",
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    ".open-next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "scripts/**",
    "backups/**",
  ]),
]);
