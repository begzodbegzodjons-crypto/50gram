import type { Config } from "tailwindcss";

const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900"] as const;

/**
 * Brend ranglari CSS o'zgaruvchilari orqali — admin Settings'da asosiy rangni
 * o'zgartirsa, butun panel darhol yangi rangda bo'ladi (BrandProvider var'lar yozadi).
 */
const brand = Object.fromEntries(
  SHADES.map((shade) => [shade, `rgb(var(--brand-${shade}) / <alpha-value>)`]),
) as Record<(typeof SHADES)[number], string>;

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { brand },
      borderRadius: { xl: "0.9rem", "2xl": "1.2rem" },
    },
  },
  plugins: [],
};
export default config;
