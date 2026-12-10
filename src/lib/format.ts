export const MONTHS_UZ = [
  "yanvar",
  "fevral",
  "mart",
  "aprel",
  "may",
  "iyun",
  "iyul",
  "avgust",
  "sentabr",
  "oktabr",
  "noyabr",
  "dekabr",
];

const WEEKDAYS_UZ = ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"];

const pad = (value: number) => String(value).padStart(2, "0");

const asDate = (value: number | Date | string) => (value instanceof Date ? value : new Date(value));

export function fmtTime(value: number | Date | string): string {
  const date = asDate(value);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function startOfDay(date: Date): number {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy.getTime();
}

export function dayOffset(value: number | Date | string): number {
  const date = asDate(value);
  const today = new Date();
  return Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000);
}

export function fmtChatTime(value: number | Date | string): string {
  const date = asDate(value);
  const offset = dayOffset(date);
  if (offset <= 0) return fmtTime(date);
  if (offset === 1) return "Kecha";
  if (offset < 7) return WEEKDAYS_UZ[date.getDay()];
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${String(date.getFullYear()).slice(2)}`;
}

export function fmtDayDivider(value: number | Date | string): string {
  const date = asDate(value);
  const offset = dayOffset(date);
  if (offset === 0) return "Bugun";
  if (offset === 1) return "Kecha";
  const year = date.getFullYear() === new Date().getFullYear() ? "" : `, ${date.getFullYear()}`;
  return `${date.getDate()}-${MONTHS_UZ[date.getMonth()]}${year}`;
}

export function fmtLastSeen(value: number | Date | string | null | undefined): string {
  if (!value) return "yaqinda";
  const date = asDate(value);
  const offset = dayOffset(date);
  if (offset === 0) return `bugun ${fmtTime(date)} da`;
  if (offset === 1) return `kecha ${fmtTime(date)} da`;
  return `${date.getDate()}-${MONTHS_UZ[date.getMonth()]} ${fmtTime(date)}`;
}

export function fmtDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}

export function fmtDurationUz(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s} soniya`;
  return `${m} daq ${s} son`;
}

export function fmtBytes(bytes: number): string {
  if (!bytes || bytes < 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function fmtCount(value: number): string {
  if (value < 1000) return String(value);
  if (value < 1_000_000) return `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)} ming`;
  return `${(value / 1_000_000).toFixed(1)} mln`;
}

export function fmtPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("998")) {
    return `+998 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8, 10)} ${digits.slice(10)}`;
  }
  return phone;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export function slugify(value: string): string {
  const map: Record<string, string> = {
    а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i",
    й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t",
    у: "u", ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "i", ь: "",
    э: "e", ю: "yu", я: "ya", "o'": "o", "g'": "g", "'": "",
  };
  return value
    .toLowerCase()
    .split("")
    .map((char) => map[char] ?? char)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
}

export function excerpt(body: string, limit = 64): string {
  const clean = body.replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit)}…` : clean;
}

export const MESSAGE_KIND_LABEL: Record<string, string> = {
  matn: "Xabar",
  rasm: "Rasm",
  fayl: "Fayl",
  ovoz: "Ovozli xabar",
  kvitansiya: "To'lov kvitansiyasi",
  tizim: "Tizim xabari",
  sorovnoma: "So'rovnoma",
};

export function messagePreview(kind: string, body: string): string {
  if (kind === "rasm") return body ? `🖼 ${body}` : "🖼 Rasm";
  if (kind === "fayl") return `📎 ${body || "Fayl"}`;
  if (kind === "ovoz") return "🎙 Ovozli xabar";
  if (kind === "kvitansiya") return "🧾 To'lov kvitansiyasi";
  return body;
}
