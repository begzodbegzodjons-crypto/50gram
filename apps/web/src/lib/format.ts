/** Uzbek-language formatting helpers shared by every screen. */

const UZ_MONTHS = [
  'yanvar',
  'fevral',
  'mart',
  'aprel',
  'may',
  'iyun',
  'iyul',
  'avgust',
  'sentabr',
  'oktabr',
  'noyabr',
  'dekabr',
];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return '';
  const diff = Math.max(0, now - time);

  if (diff < 45_000) return 'hozir';
  if (diff < HOUR) {
    const n = Math.floor(diff / MINUTE);
    return `${n} daqiqa oldin`;
  }
  if (diff < DAY) {
    const n = Math.floor(diff / HOUR);
    return `${n} soat oldin`;
  }

  const then = new Date(time);
  const today = new Date(now);
  const isYesterday =
    today.getFullYear() === then.getFullYear() &&
    today.getMonth() === then.getMonth() &&
    today.getDate() - then.getDate() === 1;

  if (isYesterday) return 'kecha';
  if (diff < 7 * DAY) {
    const n = Math.floor(diff / DAY);
    return `${n} kun oldin`;
  }

  const month = UZ_MONTHS[then.getMonth()] ?? '';
  const sameYear = then.getFullYear() === today.getFullYear();
  return `${then.getDate()} ${month}${sameYear ? '' : ` ${then.getFullYear()}`}`;
}

export function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDateLabel(iso: string, now: number = Date.now()): string {
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return '';
  const d = new Date(time);
  const today = new Date(now);

  if (
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate()
  ) {
    return 'Bugun';
  }

  const yesterday = new Date(now - DAY);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return 'Kecha';
  }

  return `${d.getDate()} ${UZ_MONTHS[d.getMonth()] ?? ''} ${d.getFullYear()}`;
}

export function formatCompactNumber(value: number): string {
  const n = Math.max(0, Math.floor(value));
  if (n < 1_000) return String(n);
  if (n < 1_000_000) {
    const k = n / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  const m = n / 1_000_000;
  return `${Number.isInteger(m) ? m : m.toFixed(1).replace(/\.0$/, '')}m`;
}

/** Digits only, without the leading country code. */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('998')) return digits.slice(3).slice(0, 9);
  return digits.slice(0, 9);
}

/** Progressive +998 (XX) XXX-XX-XX mask for an input field. */
export function formatPhone(raw: string): string {
  const d = normalizePhone(raw);
  if (!d) return '+998 ';
  let out = `+998 (${d.slice(0, 2)}`;
  if (d.length >= 2) out += ')';
  if (d.length > 2) out += ` ${d.slice(2, 5)}`;
  if (d.length >= 5) out += `-${d.slice(5, 7)}`;
  if (d.length >= 7) out += `-${d.slice(7, 9)}`;
  return out;
}

export function isValidPhone(raw: string): boolean {
  return normalizePhone(raw).length === 9;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function firstWord(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}
