import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "50gram — O'zbekistonning №1 super-messengeri",
  description:
    "Chat, feed, stories, shorts va barqaror video qo'ng'iroqlar — bitta ilovada. Maxfiyligingiz bizning ustuvorligimiz.",
  metadataBase: new URL("https://50gram.uz"),
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "50gram",
  },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  openGraph: {
    title: "50gram — O'zbekistonning №1 super-messengeri",
    description: "Chat, feed, stories, shorts va barqaror video qo'ng'iroqlar — bitta ilovada.",
    url: "https://50gram.uz",
    siteName: "50gram",
    locale: "uz_UZ",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "50gram",
    description: "O'zbekistonning №1 super-messengeri.",
  },
};

export const viewport: Viewport = {
  themeColor: "rgb(8, 11, 15)",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
};

const boot = `
(function(){
  try{
    // Service Worker — push bildirishnomalar + statik kesh (tezlik). Xatolar jim.
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function(){
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function(){});
      });
    }
    var raw = localStorage.getItem('g50-settings');
    var s = raw ? JSON.parse(raw) : null;
    if(!s) {
      var n = (navigator.language || '').toLowerCase();
      var lang = n.indexOf('uz') === 0 ? (n.indexOf('cyrl') >= 0 ? 'uzc' : 'uz') : (n.indexOf('ru') === 0 ? 'ru' : (n.indexOf('en') === 0 ? 'en' : 'uz'));
      try { localStorage.setItem('g50-settings', JSON.stringify({ language: lang })); } catch(e) {}
      return;
    }
    var r = document.documentElement;
    r.dataset.theme = s.theme || 'midnight';
    r.dataset.glass = s.glass === false ? 'off' : 'on';
    r.dataset.density = s.density || 'cozy';
    r.dataset.motion = s.motion === false ? 'off' : 'on';
    if(s.accent){
      r.style.setProperty('--accent', s.accent);
      var m = /^#?([0-9a-f]{6})$/i.exec(String(s.accent).trim());
      if(m){
        var h = m[1];
        var L = 0.2126*parseInt(h.slice(0,2),16)/255 + 0.7152*parseInt(h.slice(2,4),16)/255 + 0.0722*parseInt(h.slice(4,6),16)/255;
        r.style.setProperty('--accent-ink', L > 0.55 ? 'rgb(4, 18, 14)' : 'rgb(255, 255, 255)');
      }
    }
    if(s.fontScale) r.style.setProperty('--font-scale', String(s.fontScale));
  }catch(e){}
})();
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="uz" data-theme="midnight" data-glass="on" data-density="cozy" data-motion="on">
      <head>
        {/* Shriftlar globals.css @import orqali (Plus Jakarta Sans + Unbounded) —
            alohida Inter <link> render-blokirovka qilar edi → olib tashlandi (tezlik). */}
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
