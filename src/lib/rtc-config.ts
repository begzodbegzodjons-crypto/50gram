/**
 * WebRTC konfiguratsiya — ochiq (free) STUN/TURN serverlari.
 *   • Google STUN ×3 — server refleksiyasi (eng barqaror)
 *   • STUN — NAT orqali umumiy manzilni aniqlash
 *   • TURN zaxiralari — agar mavjud bo'lsa relley orqali ulanish
 * NAT/simmetrik firewall ortidagi qurilmalar ulanmagan holatda ilova
 * ZAXIRA WSS oqimiga o'tadi (media-relay.ts) — qo'ng'iroq har doim ishlaydi.
 */
export const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun2.l.google.com:19302"] },
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: "stun:global.stun.twilio.com:3478" },
    {
      urls: [
        "turn:openrelay.metered.ca:80",
        "turn:openrelay.metered.ca:80?transport=tcp",
        "turn:openrelay.metered.ca:443",
        "turn:openrelay.metered.ca:443?transport=tcp",
      ],
      username: "openrelayproject",
      credential: "openrelayproject",
    },
  ],
  iceCandidatePoolSize: 4,
};

export const ICE_SERVER_COUNT = RTC_CONFIG.iceServers?.length ?? 0;
