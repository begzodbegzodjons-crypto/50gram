import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eef6ff",
          100: "#d8eaff",
          200: "#b4d8ff",
          300: "#7fbeff",
          400: "#429bff",
          500: "#1a7cff",
          600: "#005cf0",
          700: "#0049c9",
          800: "#083ea0",
          900: "#0d387d",
        },
      },
      borderRadius: { xl: "0.9rem", "2xl": "1.2rem" },
    },
  },
  plugins: [],
};
export default config;
