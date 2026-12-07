export type Lang = "uz" | "uzc" | "ru" | "en";

const DICT = {
  "nav.chats": { uz: "Chatlar", ru: "Чаты", en: "Chats" },
  "nav.reels": { uz: "Reels", ru: "Reels", en: "Reels" },
  "nav.feed": { uz: "Lenta", ru: "Лента", en: "Lenta" },
  "nav.channels": { uz: "Kanallar", ru: "Каналы", en: "Channels" },
  "nav.live": { uz: "Jonli", ru: "Эфир", en: "Live" },
  "nav.shorts": { uz: "Shorts", ru: "Shorts", en: "Shorts" },
  "nav.people": { uz: "Odamlar", ru: "Люди", en: "People" },
  "nav.media": { uz: "Qo'ng'iroq", ru: "Звонки", en: "Calls" },
  "nav.contacts": { uz: "Kontaktlar", ru: "Контакты", en: "Contacts" },
  "nav.mesh": { uz: "Holat", ru: "Статус", en: "Status" },
  "nav.settings": { uz: "Sozlamalar", ru: "Настройки", en: "Settings" },
  "s.profile": { uz: "Profil", ru: "Профиль", en: "Profile" },
  "s.appearance": { uz: "Ko'rinish", ru: "Внешний вид", en: "Appearance" },
  "s.chat": { uz: "Chat", ru: "Чат", en: "Chat" },
  "s.privacy": { uz: "Maxfiylik", ru: "Приватность", en: "Privacy" },
  "s.notifications": { uz: "Bildirishnomalar", ru: "Уведомления", en: "Notifications" },
  "s.network": { uz: "Ulanish", ru: "Соединение", en: "Connection" },
  "s.security": { uz: "Xavfsizlik", ru: "Безопасность", en: "Security" },
  "s.language": { uz: "Til", ru: "Язык", en: "Language" },
  "s.about": { uz: "Dastur haqida", ru: "О приложении", en: "About" },
  "s.danger": { uz: "Xavfli hudud", ru: "Опасная зона", en: "Danger zone" },
  "c.theme": { uz: "Mavzu", ru: "Тема", en: "Theme" },
  "c.accent": { uz: "Aksent rangi", ru: "Акцентный цвет", en: "Accent color" },
  "c.wallpaper": { uz: "Chat foni", ru: "Фон чата", en: "Chat wallpaper" },
  "c.font": { uz: "Shrift o'lchami", ru: "Размер шрифта", en: "Font size" },
  "c.density": { uz: "Zichlik", ru: "Плотность", en: "Density" },
  "c.glass": { uz: "Shisha effekti", ru: "Стекло-эффект", en: "Glass effect" },
  "c.motion": { uz: "Animatsiyalar", ru: "Анимации", en: "Animations" },
  "c.bubble": { uz: "Xabar ko'rinishi", ru: "Форма сообщений", en: "Bubble style" },
  "c.enter": { uz: "Enter bilan yuborish", ru: "Отправка по Enter", en: "Send with Enter" },
  "c.receipts": { uz: "O'qilganlik belgilari", ru: "Отчёты о прочтении", en: "Read receipts" },
  "c.typing": { uz: "«Yozmoqda…» indikatori", ru: "Индикатор набора", en: "Typing indicator" },
  "c.preview": { uz: "Xabar mazmunini ko'rsatish", ru: "Показывать текст", en: "Message preview" },
  "c.private": { uz: "Yopiq profil", ru: "Закрытый профиль", en: "Private account" },
  "c.lastseen": { uz: "Oxirgi faollikni ko'rsatish", ru: "Показывать активность", en: "Show last seen" },
  "c.who": { uz: "Kim yoza oladi", ru: "Кто может писать", en: "Who can message" },
  "c.notify": { uz: "Bildirishnomalar", ru: "Уведомления", en: "Notifications" },
  "c.sound": { uz: "Ovoz", ru: "Звук", en: "Sound" },
  "c.saver": { uz: "Traffik tejash", ru: "Экономия трафика", en: "Data saver" },
  "c.autoplay": { uz: "Videoni avto-ijro", ru: "Автовоспроизведение", en: "Autoplay video" },
  "c.meshsync": { uz: "Sinxronizatsiya", ru: "Синхронизация", en: "Sync" },
  "c.sealing": { uz: "Xavfsiz saqlash", ru: "Безопасное хранение", en: "Secure storage" },
  "c.2fa": { uz: "Ikki bosqichli himoya", ru: "Двухфакторная защита", en: "Two-factor auth" },
  "a.save": { uz: "Saqlash", ru: "Сохранить", en: "Save" },
  "a.cancel": { uz: "Bekor qilish", ru: "Отмена", en: "Cancel" },
  "a.logout": { uz: "Chiqish", ru: "Выйти", en: "Log out" },
  "a.delete": { uz: "Hisobni o'chirish", ru: "Удалить аккаунт", en: "Delete account" },
} as const;

export type DictKey = keyof typeof DICT;

export function translate(key: DictKey, lang: Lang): string {
  const entry = DICT[key];
  if (!entry) return String(key);
  if (lang === "uzc") return entry.uz;
  return entry[lang] ?? entry.uz ?? String(key);
}

export const LANGS: { id: Lang; label: string; flag: string }[] = [
  { id: "uz", label: "O'zbekcha", flag: "🇺🇿" },
  { id: "uzc", label: "Ўзбекча (кирилл)", flag: "🇺🇿" },
  { id: "ru", label: "Русский", flag: "🇷🇺" },
  { id: "en", label: "English", flag: "🇬🇧" },
];
