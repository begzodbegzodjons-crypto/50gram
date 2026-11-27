import { Hono } from 'hono';
import type { UploadResult } from '@50gram/shared';
import { authMiddleware, currentUserId } from '../auth';
import { badRequest } from '../errors';
import type { AppEnv } from '../types';
import { newId } from '../utils';

export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/webm': 'webm',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'application/pdf': 'pdf',
};

function safeExtension(contentType: string): string {
  const known = EXTENSIONS[contentType.toLowerCase()];
  if (known) return known;
  const subtype = contentType.split('/')[1]?.split(';')[0]?.toLowerCase() ?? 'bin';
  return subtype.replace(/[^a-z0-9]/g, '').slice(0, 10) || 'bin';
}

export function isAllowedMime(contentType: string): boolean {
  const type = contentType.toLowerCase().split(';')[0];
  return type.startsWith('image/') || type.startsWith('video/') || type.startsWith('audio/') || type === 'application/pdf';
}

export const uploadRoutes = new Hono<AppEnv>();
uploadRoutes.use('*', authMiddleware);

uploadRoutes.post('/uploads', async (c) => {
  let form: Record<string, unknown>;
  try {
    form = await c.req.parseBody();
  } catch {
    throw badRequest('multipart/form-data tanasi noto\'g\'ri');
  }
  const file = form['file'];
  if (!(file instanceof File)) throw badRequest('file maydoni talab qilinadi');
  if (file.size === 0) throw badRequest('Fayl bo\'sh');
  if (file.size > MAX_UPLOAD_SIZE) throw badRequest('Fayl 10MB dan katta bo\'lmasligi kerak');

  const contentType = file.type || 'application/octet-stream';
  if (!isAllowedMime(contentType)) {
    throw badRequest('Faqat image, video, audio va PDF fayllari qabul qilinadi');
  }

  const userId = currentUserId(c);
  const key = `uploads/${userId}/${newId()}.${safeExtension(contentType)}`;
  await c.env.MEDIA.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType },
    customMetadata: { uploadedBy: userId },
  });

  const base = c.env.MEDIA_PUBLIC_BASE_URL?.replace(/\/+$/, '');
  const result: UploadResult = {
    url: base ? `${base}/${key}` : `/api/media/${key}`,
    key,
    size: file.size,
    contentType,
  };
  return c.json(result);
});
