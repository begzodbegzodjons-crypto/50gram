/*
 * TASK 11 — i18n: 4 lokal — uz-Latn (manba, standart), uz-Cyrl, ru, en.
 * Uz-Latn matnlar manba sifatida o'zgarmaydi. uz-Cyrl deterministik transliteratsiya
 * funksiyasi bilan hosil qilingan (insonga ko'rib chiqish ro'yxati: docs/i18n/review.md).
 * Ru/en — mashina yordamida; xuddi shu ro'yxatda insonga tekshirish uchun belgilangan.
 */
import type { Lang } from "@/lib/i18n";

export type Locale = Lang | "uzc";

export type Dict = Record<string, string>;

/* Manba lug'at — TASK 1–10 satrlari */
export const UZ: Dict = {
  "nav.chats": "Chatlar",
  "nav.reels": "Reels",
  "nav.feed": "Lenta",
  "nav.channels": "Kanallar",
  "nav.live": "Jonli",
  "nav.shorts": "Shorts",
  "nav.profile": "Profil",
  "nav.search": "Qidiruv",
  "nav.settings": "Sozlamalar",
  "chats.title": "50gram",
  "chats.calls": "Qo'ng'iroqlar",
  "chats.filter.all": "Hammasi",
  "chats.filter.unread": "O'qilmagan",
  "chats.filter.direct": "Shaxsiy",
  "chats.filter.groups": "Guruhlar",
  "chats.filter.channels": "Kanallar",
  "chats.empty.title": "Hali chat yo'q",
  "chats.empty.hint": "Biror odam bilan suhbatni boshlang.",
  "chats.empty.find": "Odam qidirish",
  "chats.empty.invite": "Do'stni taklif qilish",
  "chats.newChat": "Yangi chat",
  "chats.newGroup": "Yangi guruh",
  "chats.newChannel": "Yangi kanal",
  "chats.newMessage": "Yangi xabar",
  "chats.hint": "Yangi chat boshlash uchun pastdagi tugmani bosing.",
  "chats.suggestions": "Yangi suhbat boshlash",
  "chats.noneInFilter": "Bu filtrda chat yo'q",
  "ctx.mute": "Ovozsiz qilish",
  "ctx.unmute": "Ovozni yoqish",
  "ctx.pin": "Qadash",
  "ctx.unpin": "Qadamdan chiqarish",
  "ctx.delete": "O'chirish",
  "ctx.deleteChat": "Chatni o'chirish",
  "ctx.leaveGroup": "Guruhni tark etish",
  "ctx.leaveChannel": "Kanaldan chiqish",
  "chat.search": "Chatda qidirish",
  "chat.mediaFiles": "Media va fayllar",
  "chat.info": "Ma'lumot",
  "chat.back": "Orqaga",
  "chat.typing": "yozmoqda...",
  "chat.online": "online",
  "chat.lastSeen": "oxirgi faollik",
  "chat.members": "a'zo",
  "chat.newBelow": "yangi xabar",
  "chat.attach": "Biriktirish",
  "chat.attach.gallery": "Galereya",
  "chat.attach.camera": "Kamera",
  "chat.attach.file": "Fayl",
  "chat.attach.link": "Media havolasi",
  "chat.send": "Yuborish",
  "chat.placeholder": "Xabar...",
  "chat.call": "Ovozli qo'ng'iroq",
  "chat.video": "Video qo'ng'iroq",
  "chat.actions": "Xabar amallari",
  "chat.reply": "Javob berish",
  "chat.copy": "Nusxa olish",
  "chat.copied": "Nusxa olindi",
  "chat.block": "Bloklash",
  "chat.blocked": "bloklandi",
  "chat.clear": "Tarixni tozalash",
  "chat.resend": "Qayta yuborish",
  "net.offline": "Ulanish yo'q — xabarlar navbatda kutadi",
  "net.reconnecting": "Ulanmoqda...",
  "share.inviteText": "Men 50gram'daman. Shu yerda yozing",
  "share.copied": "Havola nusxalandi",
  "share.qr": "QR kod ko'rsatish",
  "share.share": "Havolani ulashish",
  "profile.title": "Profil",
  "profile.edit": "Profilni tahrirlash",
  "profile.devices": "Qurilmalar va sessiyalar",
  "settings.account": "Hisob",
  "settings.privacy": "Maxfiylik",
  "settings.notifications": "Bildirishnomalar",
  "settings.chats": "Chatlar",
  "settings.storage": "Xotira va trafik",
  "settings.help": "Yordam",
  "onb.hint": "Yangi chat boshlash uchun pastdagi tugmani bosing.",
};

/* deterministik lotin → kirill transliteratsiyasi */
const MAP: [RegExp, string][] = [
  [/o'/g, "о'"],
  [/O'/g, "О'"],
  [/g'/g, "ғ"],
  [/G'/g, "Ғ"],
  [/sh/g, "ш"],
  [/Sh/g, "Ш"],
  [/ch/g, "ч"],
  [/Ch/g, "Ч"],
  [/ya/g, "я"],
  [/Ya/g, "Я"],
  [/yu/g, "ю"],
  [/Yu/g, "Ю"],
  [/yo/g, "ё"],
  [/Yo/g, "Ё"],
  [/ts/g, "ц"],
  [/Ts/g, "Ц"],
];

export function latinToCyrillic(text: string): string {
  let out = text;
  for (const [re, rep] of MAP) out = out.replace(re, rep);
  const lower: [RegExp, string][] = [
    [/a/g, "а"], [/b/g, "б"], [/d/g, "д"], [/e/g, "е"], [/f/g, "ф"], [/g/g, "г"],
    [/h/g, "ҳ"], [/i/g, "и"], [/j/g, "ж"], [/k/g, "к"], [/l/g, "л"], [/m/g, "м"],
    [/n/g, "н"], [/o/g, "о"], [/p/g, "п"], [/q/g, "қ"], [/r/g, "р"], [/s/g, "с"],
    [/t/g, "т"], [/u/g, "у"], [/v/g, "в"], [/x/g, "х"], [/y/g, "й"], [/z/g, "з"],
  ];
  const upper: [RegExp, string][] = [
    [/A/g, "А"], [/B/g, "Б"], [/D/g, "Д"], [/E/g, "Е"], [/F/g, "Ф"], [/G/g, "Г"],
    [/H/g, "Ҳ"], [/I/g, "И"], [/J/g, "Ж"], [/K/g, "К"], [/L/g, "Л"], [/M/g, "М"],
    [/N/g, "Н"], [/O/g, "О"], [/P/g, "П"], [/Q/g, "Қ"], [/R/g, "Р"], [/S/g, "С"],
    [/T/g, "Т"], [/U/g, "У"], [/V/g, "В"], [/X/g, "Х"], [/Y/g, "Й"], [/Z/g, "З"],
  ];
  for (const [re, rep] of lower) out = out.replace(re, rep);
  for (const [re, rep] of upper) out = out.replace(re, rep);
  return out;
}

export const UZ_CYR: Dict = Object.fromEntries(
  Object.entries(UZ).map(([k, v]) => [k, latinToCyrillic(v)]),
);

export const RU: Dict = {
  "nav.chats": "Чаты",
  "nav.reels": "Reels",
  "nav.feed": "Лента",
  "nav.channels": "Каналы",
  "nav.live": "Эфир",
  "nav.shorts": "Shorts",
  "nav.profile": "Профиль",
  "nav.search": "Поиск",
  "nav.settings": "Настройки",
  "chats.title": "50gram",
  "chats.calls": "Звонки",
  "chats.filter.all": "Все",
  "chats.filter.unread": "Непрочитанные",
  "chats.filter.direct": "Личные",
  "chats.filter.groups": "Группы",
  "chats.filter.channels": "Каналы",
  "chats.empty.title": "Пока нет чатов",
  "chats.empty.hint": "Начните беседу с кем-нибудь.",
  "chats.empty.find": "Найти человека",
  "chats.empty.invite": "Пригласить друга",
  "chats.newChat": "Новый чат",
  "chats.newGroup": "Новая группа",
  "chats.newChannel": "Новый канал",
  "chats.newMessage": "Новое сообщение",
  "chats.hint": "Чтобы начать чат, нажмите кнопку внизу.",
  "chats.suggestions": "Начать беседу",
  "chats.noneInFilter": "В этом фильтре нет чатов",
  "ctx.mute": "Без звука",
  "ctx.unmute": "Включить звук",
  "ctx.pin": "Закрепить",
  "ctx.unpin": "Открепить",
  "ctx.delete": "Удалить",
  "ctx.deleteChat": "Удалить чат",
  "ctx.leaveGroup": "Покинуть группу",
  "ctx.leaveChannel": "Покинуть канал",
  "chat.search": "Поиск в чате",
  "chat.mediaFiles": "Медиа и файлы",
  "chat.info": "Информация",
  "chat.back": "Назад",
  "chat.typing": "печатает...",
  "chat.online": "в сети",
  "chat.lastSeen": "был(а)",
  "chat.members": "участников",
  "chat.newBelow": "новых сообщений",
  "chat.attach": "Прикрепить",
  "chat.attach.gallery": "Галерея",
  "chat.attach.camera": "Камера",
  "chat.attach.file": "Файл",
  "chat.attach.link": "Ссылка на медиа",
  "chat.send": "Отправить",
  "chat.placeholder": "Сообщение...",
  "chat.call": "Аудиозвонок",
  "chat.video": "Видеозвонок",
  "chat.actions": "Действия с сообщением",
  "chat.reply": "Ответить",
  "chat.copy": "Копировать",
  "chat.copied": "Скопировано",
  "chat.block": "Заблокировать",
  "chat.blocked": "заблокирован",
  "chat.clear": "Очистить историю",
  "chat.resend": "Отправить снова",
  "net.offline": "Нет сети — сообщения в очереди",
  "net.reconnecting": "Подключение...",
  "share.inviteText": "Я в 50gram. Пишите здесь",
  "share.copied": "Ссылка скопирована",
  "share.qr": "Показать QR-код",
  "share.share": "Поделиться ссылкой",
  "profile.title": "Профиль",
  "profile.edit": "Изменить профиль",
  "profile.devices": "Устройства и сессии",
  "settings.account": "Аккаунт",
  "settings.privacy": "Приватность",
  "settings.notifications": "Уведомления",
  "settings.chats": "Чаты",
  "settings.storage": "Память и трафик",
  "settings.help": "Помощь",
  "onb.hint": "Чтобы начать чат, нажмите кнопку внизу.",
};

export const EN: Dict = {
  "nav.chats": "Chats",
  "nav.reels": "Reels",
  "nav.feed": "Feed",
  "nav.channels": "Channels",
  "nav.live": "Live",
  "nav.shorts": "Shorts",
  "nav.profile": "Profile",
  "nav.search": "Search",
  "nav.settings": "Settings",
  "chats.title": "50gram",
  "chats.calls": "Calls",
  "chats.filter.all": "All",
  "chats.filter.unread": "Unread",
  "chats.filter.direct": "Direct",
  "chats.filter.groups": "Groups",
  "chats.filter.channels": "Channels",
  "chats.empty.title": "No chats yet",
  "chats.empty.hint": "Start a conversation with someone.",
  "chats.empty.find": "Find people",
  "chats.empty.invite": "Invite a friend",
  "chats.newChat": "New chat",
  "chats.newGroup": "New group",
  "chats.newChannel": "New channel",
  "chats.newMessage": "New message",
  "chats.hint": "Tap the button below to start a chat.",
  "chats.suggestions": "Start a conversation",
  "chats.noneInFilter": "No chats in this filter",
  "ctx.mute": "Mute",
  "ctx.unmute": "Unmute",
  "ctx.pin": "Pin",
  "ctx.unpin": "Unpin",
  "ctx.delete": "Delete",
  "ctx.deleteChat": "Delete chat",
  "ctx.leaveGroup": "Leave group",
  "ctx.leaveChannel": "Leave channel",
  "chat.search": "Search in chat",
  "chat.mediaFiles": "Media and files",
  "chat.info": "Info",
  "chat.back": "Back",
  "chat.typing": "typing...",
  "chat.online": "online",
  "chat.lastSeen": "last seen",
  "chat.members": "members",
  "chat.newBelow": "new messages",
  "chat.attach": "Attach",
  "chat.attach.gallery": "Gallery",
  "chat.attach.camera": "Camera",
  "chat.attach.file": "File",
  "chat.attach.link": "Media link",
  "chat.send": "Send",
  "chat.placeholder": "Message...",
  "chat.call": "Voice call",
  "chat.video": "Video call",
  "chat.actions": "Message actions",
  "chat.reply": "Reply",
  "chat.copy": "Copy",
  "chat.copied": "Copied",
  "chat.block": "Block",
  "chat.blocked": "blocked",
  "chat.clear": "Clear history",
  "chat.resend": "Resend",
  "net.offline": "No connection — messages are queued",
  "net.reconnecting": "Reconnecting...",
  "share.inviteText": "I'm on 50gram. Message me here",
  "share.copied": "Link copied",
  "share.qr": "Show QR code",
  "share.share": "Share link",
  "profile.title": "Profile",
  "profile.edit": "Edit profile",
  "profile.devices": "Devices and sessions",
  "settings.account": "Account",
  "settings.privacy": "Privacy",
  "settings.notifications": "Notifications",
  "settings.chats": "Chats",
  "settings.storage": "Storage and data",
  "settings.help": "Help",
  "onb.hint": "Tap the button below to start a chat.",
};

const LOCALES: Record<Locale, Dict> = {
  uz: UZ,
  uzc: UZ_CYR,
  ru: RU,
  en: EN,
};

export function t(locale: Locale, key: string): string {
  return LOCALES[locale]?.[key] ?? UZ[key] ?? key;
}

/* Browser tili → standart lokal (uz-Latn fallback) */
export function detectLocale(): Locale {
  if (typeof navigator === "undefined") return "uz";
  const n = (navigator.language || "").toLowerCase();
  if (n.startsWith("uz")) return n.includes("cyrl") ? "uzc" : "uz";
  if (n.startsWith("ru")) return "ru";
  if (n.startsWith("en")) return "en";
  return "uz";
}

/** Komponentda: const T = makeT(settings.language) */
export function makeT(locale: Locale) {
  return (key: string) => t(locale, key);
}

export function intlLocale(locale: Locale): string {
  switch (locale) {
    case "uz": return "uz-Latn-UZ";
    case "uzc": return "uz-Cyrl-UZ";
    case "ru": return "ru-RU";
    case "en": return "en-US";
  }
}
