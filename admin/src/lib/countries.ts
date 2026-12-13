/** ISO-3166 davlat kodlari → nom (uz/ru/en). Ko'p ishlatiladiganlar jadvali. */
const NAMES: Record<string, [string, string, string]> = {
  UZ: ["O'zbekiston", "Узбекистан", "Uzbekistan"],
  RU: ["Rossiya", "Россия", "Russia"],
  KZ: ["Qozog'iston", "Казахстан", "Kazakhstan"],
  KG: ["Qirg'iziston", "Киргизия", "Kyrgyzstan"],
  TJ: ["Tojikiston", "Таджикистан", "Tajikistan"],
  TM: ["Turkmaniston", "Туркменистан", "Turkmenistan"],
  AF: ["Afg'oniston", "Афганистан", "Afghanistan"],
  TR: ["Turkiya", "Турция", "Turkey"],
  AZ: ["Ozarbayjon", "Азербайджан", "Azerbaijan"],
  US: ["AQSh", "США", "USA"],
  GB: ["Buyuk Britaniya", "Великобритания", "United Kingdom"],
  DE: ["Germaniya", "Германия", "Germany"],
  FR: ["Fransiya", "Франция", "France"],
  IT: ["Italiya", "Италия", "Italy"],
  ES: ["Ispaniya", "Испания", "Spain"],
  CN: ["Xitoy", "Китай", "China"],
  IN: ["Hindiston", "Индия", "India"],
  PK: ["Pokiston", "Пакистан", "Pakistan"],
  IR: ["Eron", "Иран", "Iran"],
  IQ: ["Iroq", "Ирак", "Iraq"],
  SA: ["Saudiya Arabistoni", "Саудовская Арабия", "Saudi Arabia"],
  AE: ["BAA", "ОАЭ", "UAE"],
  EG: ["Misr", "Египет", "Egypt"],
  UA: ["Ukraina", "Украина", "Ukraine"],
  BY: ["Belarus", "Беларусь", "Belarus"],
  MD: ["Moldova", "Молдова", "Moldova"],
  GE: ["Gruziya", "Грузия", "Georgia"],
  AM: ["Armaniston", "Армения", "Armenia"],
  IL: ["Isroil", "Израиль", "Israel"],
  JP: ["Yaponiya", "Япония", "Japan"],
  KR: ["Janubiy Koreya", "Южная Корея", "South Korea"],
  BR: ["Braziliya", "Бразилия", "Brazil"],
  CA: ["Kanada", "Канада", "Canada"],
  AU: ["Avstraliya", "Австралия", "Australia"],
  ID: ["Indoneziya", "Индонезия", "Indonesia"],
  MY: ["Malayziya", "Малайзия", "Malaysia"],
  TH: ["Tailand", "Таиланд", "Thailand"],
  VN: ["Vyetnam", "Вьетнам", "Vietnam"],
  PL: ["Polsha", "Польша", "Poland"],
  NL: ["Niderlandiya", "Нидерланды", "Netherlands"],
  SE: ["Shvetsiya", "Швеция", "Sweden"],
  CH: ["Shveytsariya", "Швейцария", "Switzerland"],
  AT: ["Avstriya", "Австрия", "Austria"],
  CZ: ["Chexiya", "Чехия", "Czechia"],
  RO: ["Ruminiya", "Румыния", "Romania"],
  BG: ["Bolgariya", "Болгария", "Bulgaria"],
  GR: ["Gretsiya", "Греция", "Greece"],
  HU: ["Vengriya", "Венгрия", "Hungary"],
  RS: ["Serbiya", "Сербия", "Serbia"],
  MX: ["Meksika", "Мексика", "Mexico"],
  AR: ["Argentina", "Аргентина", "Argentina"],
  NG: ["Nigeriya", "Нигерия", "Nigeria"],
  ZA: ["Janubiy Afrika", "ЮАР", "South Africa"],
  MA: ["Marokash", "Марокко", "Morocco"],
  DZ: ["Jazoir", "Алжир", "Algeria"],
  LY: ["Liviya", "Ливия", "Libya"],
  SY: ["Suriya", "Сирия", "Syria"],
  YE: ["Yaman", "Йемен", "Yemen"],
  JO: ["Iordaniya", "Иордания", "Jordan"],
  LB: ["Livan", "Ливан", "Lebanon"],
};

const LANG_INDEX: Record<string, 0 | 1 | 2> = { uz: 0, ru: 1, en: 2 };

/** Davlat kodi (UZ) → o'qiladigan nom. Topilmasa kod qaytadi. */
export function countryName(code: string | null | undefined, lang = "uz"): string {
  if (!code) return "";
  const c = code.toUpperCase().slice(0, 2);
  const row = NAMES[c];
  if (!row) return c;
  return row[LANG_INDEX[lang] ?? 0];
}

/** Bayroq emoji (davlat kodi → regional indicator). */
export function countryFlag(code: string | null | undefined): string {
  if (!code || code.length !== 2) return "";
  const base = 0x1f1e6;
  const up = code.toUpperCase();
  return String.fromCodePoint(base + (up.charCodeAt(0) - 65), base + (up.charCodeAt(1) - 65));
}
