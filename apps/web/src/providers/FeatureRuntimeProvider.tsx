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
  const { user, chats, receiveP2PMessage, toast } = useApp();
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
      if (!chat) return;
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
      const payload: P2PMessagePayload = {
        text: caption || defaultBody[kind],
        kind,
        attachment,
      };
      const record = await engine.putRecord({ type: 'message', scope: chatId, payload });
      const message = toMessage(record);
      if (message) receiveP2PMessage(chatId, message);
      toast('Yuborildi', 'success');
    });
  }, [chats, receiveP2PMessage, toast]);

  return <>{children}</>;
}
