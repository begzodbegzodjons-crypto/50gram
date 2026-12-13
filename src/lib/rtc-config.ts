/**
 * WebRTC konfiguratsiya — bepul STUN/TURN serverlari.
 * Cloudflare bepul rejada TURN/Calls yo'q → ochiq (free) TURN relalar ishlatiladi:
 *   • Open Relay Project (metered.ca) — bepul TURN, UDP 80 + TCP 443 (NAT orqali ham ulanadi)
 *   • Google/Cloudflare STUN — server refleksiyasi
 * Bu NAT/simmetrik firewall ortidagi qurilmalarda ham qo'ng'iroq/efir ulanishini ta'minlaydi.
 */
export const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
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
    {
      urls: [
        "turn:openrelay.metered.ca:443?transport=tcp",
      ],
      username: "openrelayproject",
      credential: "openrelayproject",
    },
  ],
  iceCandidatePoolSize: 4,
};

export const ICE_SERVER_COUNT = RTC_CONFIG.iceServers?.length ?? 0;
