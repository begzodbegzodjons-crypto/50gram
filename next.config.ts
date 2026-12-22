import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // MAXFIYLIK: "x-powered-by: Next.js" sarlavhasi yuborilmaydi — texnik stack
  // haqida izoh bermaydi. Source map'lar brauzerga yuborilmaydi (kod tuzilishi yopiq).
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
};

export default nextConfig;
