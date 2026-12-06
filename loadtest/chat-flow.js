/**
 * 50gram — k6 load test (4-bosqich, TASK 11).
 * Ishlatish:
 *   BASE_URL=https://gram50-new.begzodbegzodjons.workers.dev TEST_SESSION_COOKIE=<session> k6 run loadtest/chat-flow.js
 * Ssenariy: chat ro'yxati → xabarlar → xabar yuborish → qidiruv → feed.
 * Thresholds: xato < 0.5%, p95 < 500ms.
 */
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  scenarios: {
    smoke: {
      executor: "constant-vus",
      vus: 10,
      duration: "1m",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.005"],
    http_req_duration: ["p(95)<500"],
  },
};

const BASE = __ENV.BASE_URL || "https://gram50-new.begzodbegzodjons.workers.dev";
const TOKEN = __ENV.TEST_SESSION_COOKIE || "";
const CHAT_ID = __ENV.TEST_CHAT_ID || "";

export default function () {
  const headers = TOKEN ? { Cookie: `session=${TOKEN}`, "Content-Type": "application/json" } : { "Content-Type": "application/json" };

  let r = http.get(`${BASE}/api/health`, { headers });
  check(r, { "health ok": (res) => res.status === 200 });

  if (TOKEN) {
    r = http.get(`${BASE}/api/chats`, { headers });
    check(r, { "chats ok": (res) => res.status === 200 });

    r = http.get(`${BASE}/api/chats/${CHAT_ID}/messages?limit=50`, { headers });
    check(r, { "messages ok": (res) => res.status === 200 });

    r = http.post(
      `${BASE}/api/chats/${CHAT_ID}/messages`,
      JSON.stringify({ text: `load-${Date.now()}-${__VU}`, kind: "text" }),
      { headers },
    );
    check(r, { "send ok": (res) => res.status === 200 || res.status === 429 });

    r = http.get(`${BASE}/api/search?q=a`, { headers });
    check(r, { "search ok": (res) => res.status === 200 || res.status === 429 });

    r = http.get(`${BASE}/api/feed?kind=feed&limit=20`, { headers });
    check(r, { "feed ok": (res) => res.status === 200 });
  }

  sleep(1);
}
