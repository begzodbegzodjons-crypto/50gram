import { describe, expect, it } from 'vitest';
import type { MediaAttachmentKind } from '@50gram/shared';
import { kindFromMime, normalizeMime } from './kind';

describe('normalizeMime', () => {
  const cases = [
    { mime: 'IMAGE/PNG', expected: 'image/png' },
    { mime: '  video/mp4; codecs="avc1.42E01E"  ', expected: 'video/mp4' },
    { mime: 'audio/webm;codecs=opus', expected: 'audio/webm' },
    { mime: '', expected: '' },
    { mime: 'image', expected: 'image' },
  ] as const;

  for (const { mime, expected } of cases) {
    it(`normalizes ${mime || '(empty)'}`, () => {
      expect(normalizeMime(mime)).toBe(expected);
    });
  }
});

describe('kindFromMime', () => {
  const cases: ReadonlyArray<{ mime: string; name?: string; expected: MediaAttachmentKind }> = [
    { mime: 'image/png', expected: 'image' },
    { mime: 'IMAGE/JPEG', expected: 'image' },
    { mime: ' image/gif ; charset=binary', expected: 'image' },
    { mime: 'image/svg+xml', expected: 'image' },
    { mime: 'video/mp4', expected: 'video' },
    { mime: 'video/webm;codecs=vp9,opus', expected: 'video' },
    { mime: 'audio/webm;codecs=opus', expected: 'voice' },
    { mime: 'AUDIO/MP4', expected: 'voice' },
    { mime: 'application/ogg', expected: 'voice' },
    { mime: 'application/pdf', expected: 'file' },
    { mime: 'application/zip', expected: 'file' },
    { mime: 'text/plain', expected: 'file' },
    { mime: '', expected: 'file' },
    { mime: 'image', expected: 'file' },
    { mime: 'audio/', expected: 'file' },
    { mime: 'unknown/type', expected: 'file' },
    { mime: 'application/octet-stream', name: 'clip.mp4', expected: 'video' },
    { mime: 'application/octet-stream', name: 'PHOTO.JPG', expected: 'image' },
    { mime: 'application/octet-stream', name: 'note.m4a', expected: 'voice' },
    { mime: 'application/octet-stream', name: 'notes.txt', expected: 'file' },
    { mime: '', name: 'file.name', expected: 'file' },
    { mime: '', name: 'archive.tar.gz', expected: 'file' },
    { mime: 'video/webm', name: 'voice-note.webm', expected: 'video' },
  ];

  for (const { mime, name, expected } of cases) {
    it(`maps ${mime || '(empty)'} ${name ?? ''} to ${expected}`, () => {
      expect(kindFromMime(mime, name)).toBe(expected);
    });
  }

  it('never infers video-note from mime alone', () => {
    expect(kindFromMime('video/webm')).not.toBe('video-note');
  });
});
