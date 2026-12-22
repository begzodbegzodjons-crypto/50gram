import type { CSSProperties, ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { getSessionUser } from "@/lib/auth";
import { getSettings } from "@/lib/data";
import { getAccent } from "@/lib/constants";
import { SessionKeeper } from "@/components/auth/SessionKeeper";

export const dynamic = "force-dynamic";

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

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  const settings = user ? await getSettings(user.id) : null;
  const accent = getAccent(settings?.accent);
  const theme = settings?.theme === "light" ? "light" : "dark";

  const themeStyle = {
    "--accent": accent.color,
    "--accent-2": accent.color2,
    "--radius": `${settings?.bubbleRadius ?? 18}px`,
    "--msg-font": `${settings?.fontSize ?? 15}px`,
  } as CSSProperties;

  return (
    <html lang="uz" data-theme={theme} data-anim={settings && !settings.animations ? "off" : "on"} style={themeStyle}>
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
