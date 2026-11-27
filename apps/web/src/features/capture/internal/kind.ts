import type { MediaAttachmentKind } from '@50gram/shared';

/** MIME va fayl nomidan mediya turini aniqlaydigan sof funksiyalar. */

const EXTENSION_KINDS: Readonly<Record<string, MediaAttachmentKind>> = {
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  gif: 'image',
  webp: 'image',
  bmp: 'image',
  svg: 'image',
  avif: 'image',
  heic: 'image',
  mp4: 'video',
  mov: 'video',
  m4v: 'video',
  mkv: 'video',
  avi: 'video',
  webm: 'video',
  '3gp': 'video',
  mp3: 'voice',
  wav: 'voice',
  ogg: 'voice',
  m4a: 'voice',
  aac: 'voice',
  flac: 'voice',
  opus: 'voice',
};

const GENERIC_MIMES = new Set(['', 'application/octet-stream']);
const AUDIO_APPLICATION_MIMES = new Set([
  'application/ogg',
  'application/x-flac',
  'application/x-m4a',
]);

export function normalizeMime(mime: string): string {
  return mime.trim().toLowerCase().split(';', 1)[0]?.trim() ?? '';
}

function extensionOf(name: string | undefined): string {
  if (!name) return '';
  const dot = name.lastIndexOf('.');
  if (dot < 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
}

function hasSubtype(mime: string, prefix: string): boolean {
  return mime.startsWith(prefix) && mime.length > prefix.length;
}

export function kindFromMime(mime: string, name?: string): MediaAttachmentKind {
  const normalized = normalizeMime(mime);

  if (hasSubtype(normalized, 'image/')) return 'image';
  if (hasSubtype(normalized, 'video/')) return 'video';
  if (hasSubtype(normalized, 'audio/')) return 'voice';
  if (AUDIO_APPLICATION_MIMES.has(normalized)) return 'voice';

  if (GENERIC_MIMES.has(normalized)) {
    const extension = extensionOf(name);
    return EXTENSION_KINDS[extension] ?? 'file';
  }

  return 'file';
}
