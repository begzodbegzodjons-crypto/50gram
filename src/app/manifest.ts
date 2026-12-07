import type { MetadataRoute } from "next";

/**
 * PWA manifest — iOS (16.4+) Web Push faqat "Uyga qo'shilgan" ilova uchun ishlaydi.
 * Bu manifest ilovani o'rnatiladigan qiladi va bildirishnomalarga yo'l ochadi.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "50gram — super-messenger",
    short_name: "50gram",
    description: "Chat, reels, lenta, kanallar va barqaror video qo'ng'iroqlar — bitta ilovada.",
    id: "/",
    start_url: "/app/chats",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#080b0f",
    theme_color: "#080b0f",
    lang: "uz",
    categories: ["social", "communication"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
