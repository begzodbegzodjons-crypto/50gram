export type AccentOption = {
  key: string;
  label: string;
  color: string;
  color2: string;
};

export const ACCENTS: AccentOption[] = [
  { key: "moviy", label: "Moviy", color: "#3b9bff", color2: "#1d6ce0" },
  { key: "binafsha", label: "Binafsha", color: "#8b5cf6", color2: "#6d28d9" },
  { key: "yashil", label: "Yashil", color: "#2fbe7a", color2: "#128a55" },
  { key: "firuza", label: "Firuza", color: "#22c3d6", color2: "#0e91a8" },
  { key: "olov", label: "Olov", color: "#fb8b3c", color2: "#e2620c" },
  { key: "pushti", label: "Pushti", color: "#f0609a", color2: "#c62e6f" },
  { key: "qizil", label: "Qizil", color: "#f2555a", color2: "#c62231" },
  { key: "tilla", label: "Tilla", color: "#eab308", color2: "#b98700" },
];

export function getAccent(key: string | null | undefined): AccentOption {
  return ACCENTS.find((accent) => accent.key === key) ?? ACCENTS[0];
}

export type WallpaperOption = { key: string; label: string };

export const WALLPAPERS: WallpaperOption[] = [
  { key: "tungi", label: "Tungi osmon" },
  { key: "bulut", label: "Bulutlar" },
  { key: "moviy", label: "Moviy to'lqin" },
  { key: "olov", label: "Olov nafasi" },
  { key: "quyosh", label: "Quyoshli" },
  { key: "sado", label: "Sado" },
];

export const FONT_SIZES = [
  { value: 13, label: "Juda kichik" },
  { value: 14, label: "Kichik" },
  { value: 15, label: "Standart" },
  { value: 16, label: "Katta" },
  { value: 17, label: "Juda katta" },
];

export const DENSITIES = [
  { key: "zich", label: "Zich" },
  { key: "qulay", label: "Qulay" },
  { key: "keng", label: "Keng" },
];

export const FOLDERS = [
  { key: "hammasi", label: "Hammasi" },
  { key: "shaxsiy", label: "Shaxsiy" },
  { key: "guruh", label: "Guruhlar" },
  { key: "kanal", label: "Kanallar" },
  { key: "arxiv", label: "Arxiv" },
];

export const FOLDER_ICONS: Record<string, string> = {
  hammasi: "🗂",
  shaxsiy: "👤",
  guruh: "👥",
  kanal: "📢",
  arxiv: "📦",
};

export const AVATAR_COLORS = [
  "#3b9bff", "#8b5cf6", "#2fbe7a", "#22c3d6", "#fb8b3c", "#f0609a", "#f2555a", "#eab308",
];

export const EMOJI_CHOICES = [
  "🧑🏻‍💻", "👩🏻‍💻", "🥋", "🎨", "🚀", "📚", "🏀", "🎧", "🍀", "🌙", "🔥", "⭐️",
  "💼", "🧠", "🎯", "🛠", "🎬", "☕️", "🕌", "🏔",
];

export const CHAT_EMOJI_CHOICES = [
  "💬", "👥", "📢", "🚀", "📚", "🥋", "🎧", "🎨", "🔥", "⚡️", "🧠", "🌍", "💡", "🎬", "🏔", "🤖",
];

export const REACTION_SET = ["👍", "🔥", "❤️", "😍", "😂", "🙏", "💯", "👏"];

export const APP = {
  name: "50gram",
  tagline: "Tez, xavfsiz va o'zbek tilidagi messenjer",
  version: "1.0.0",
  demoPassword: "50gram",
};

export function onlineFromLastSeen(lastSeenAt: number | Date | null | undefined): boolean {
  if (!lastSeenAt) return false;
  const ms = lastSeenAt instanceof Date ? lastSeenAt.getTime() : new Date(lastSeenAt).getTime();
  return Date.now() - ms < 1000 * 60 * 4;
}
