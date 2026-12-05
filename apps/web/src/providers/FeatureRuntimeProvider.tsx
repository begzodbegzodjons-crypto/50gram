import { useEffect, useRef, type ReactNode } from 'react';
import type { ID, MediaAttachment, Message } from '@50gram/shared';
import { featureBus } from '@/core/event-bus';
import { enableCallNotifications } from '@/lib/push';
import { engine, startRuntime, stopRuntime } from '@/runtime';
import { useApp } from '@/store/AppContext';

interface P2PMessagePayload {
  text: string;
  kind: Message['kind'];
  attachment?: MediaAttachment;
  replyTo?: ID | null;
}

function toMessage(record: {
  id: string;
  scope: string;
  ownerId: ID;
  createdAt: string;
  payload: unknown;
}): Message | null {
  const payload = record.payload as Partial<P2PMessagePayload> | null;
  if (!payload || typeof payload.text !== 'string') return null;
  return {
    id: record.id,
    chatId: record.scope,
    senderId: record.ownerId,
    kind: payload.kind ?? 'text',
    body: payload.text,
    mediaUrl: payload.attachment ? `p2p:${JSON.stringify(payload.attachment)}` : null,
    replyTo: payload.replyTo ?? null,
    createdAt: record.createdAt,
    editedAt: null,
    reactions: [],
  };
}

/** Featurelarni foydalanuvchi kirganida ishga tushuradi va ichki xabar oqimini ulaydi. */
export function FeatureRuntimeProvider({ children }: { children: ReactNode }) {
  const { user, chats, receiveP2PMessage, toast, upload, sendMessage } = useApp();
  const booted = useRef(false);

  useEffect(() => {
    if (!user || booted.current) return;
    booted.current = true;
    void startRuntime(user)
      .then(() => {
        // Yopiq ilova paytida kiruvchi qo'ng'iroqni ko'rsatish uchun obuna.
        // Ruxsat berilmagan bo'lsa, profildagi tugma bilan qayta yoqish mumkin.
        void enableCallNotifications().catch(() => undefined);
      })
      .catch((error: unknown) => {
        booted.current = false;
        toast(error instanceof Error ? error.message : "Xatolik yuz berdi", 'error');
      });
    return () => {
      stopRuntime();
      booted.current = false;
    };
  }, [user, toast]);

  useEffect(() => {
    return engine.onRecord((record) => {
      if (record.type !== 'message') return;
      const message = toMessage(record);
      if (message) receiveP2PMessage(record.scope, message);
    });
  }, [receiveP2PMessage]);

  useEffect(() => {
    return featureBus.on('chat:send-attachment', async ({ chatId, attachment, caption }) => {
      const chat = chats.find((item) => item.id === chatId);
      if (!chat) {
        toast('Suhbat topilmadi', 'error');
        return;
      }
      const kind: Message['kind'] =
        attachment.kind === 'image'
          ? 'image'
          : attachment.kind === 'video' || attachment.kind === 'video-note'
            ? 'video'
            : attachment.kind === 'voice'
              ? 'voice'
              : 'file';
      const defaultBody: Record<Message['kind'], string> = {
        text: '',
        image: '📷 Rasm',
        video: '🎬 Video',
        voice: '🎙 Ovozli xabar',
        file: '📎 Fayl',
      };
      try {
        // Feature media'ni faqat qurilma omboriga yozardi va qarshi tomon uni
        // olmasdi. Endi fayl R2 ga yuklanadi va oddiy xabar sifatida serverga
        // yuboriladi — shu sabab rasm/video/ovoz hamma qurilmada ko'rinadi.
        const blob = await engine.getBlob(attachment.ref);
        if (!blob) throw new Error('Fayl qurilma omboridan topilmadi');
        const mime = attachment.mime || blob.type || 'application/octet-stream';
        const extension = mime.split('/')[1]?.split(';')[0] || 'bin';
        const file = new File(
          [blob],
          attachment.name || `media-${Date.now()}.${extension}`,
          { type: mime },
        );
        const stored = await upload(file);
        await sendMessage(chatId, {
          kind,
          body: caption || defaultBody[kind],
          mediaUrl: stored.url,
        });
        toast('Yuborildi', 'success');
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Fayl yuborilmadi', 'error');
      }
    });
  }, [chats, sendMessage, toast, upload]);

  return <>{children}</>;
}
