import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SessionKeeper } from "@/components/auth/SessionKeeper";

/**
 * Ildiz layaut STATIK: bu yerda sessiya/sozlamalar so'ralmaydi. Sahifa
 * mavzusi autentifikatsiyalangan bo'limlarda (app)/layout tomonidan
 * pre-paint skript bilan qo'llanadi — natijada kirish sahifasi kabi
 * umumiy sahifalar prerender bo'lib, CDN'dan xizmat qiladi.
 */

export const metadata: Metadata = {
  title: {
    default: "50gram — O'zbek tilidagi messenjer",
    template: "%s · 50gram",
  },
  description:
    "50gram — tez, xavfsiz va o'zbek tilidagi messenjer. Guruhlar, kanallar, video qo'ng'iroqlar va jonli efirlar.",
  applicationName: "50gram",
  keywords: ["50gram", "messenjer", "o'zbekcha messenjer", "video qo'ng'iroq", "jonli efir", "chat"],
  authors: [{ name: "50gram jamoasi" }],
  openGraph: {
    title: "50gram — O'zbek tilidagi messenjer",
    description: "Tez, xavfsiz va o'zbek tilidagi messenjer: guruhlar, kanallar, video qo'ng'iroqlar va jonli efirlar.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#0b131c",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="uz" data-theme="dark" data-anim="on">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Manrope:wght@600;700;800&display=swap"
        />
      </head>
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if('serviceWorker' in navigator&&location.protocol==='https:'){window.addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}}catch(e){}",
          }}
        />
        <SessionKeeper />
        {children}
      </body>
    </html>
  );
}
