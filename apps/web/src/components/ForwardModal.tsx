import { useEffect, useMemo, useState } from 'react';
import type { Chat, ID, Message, User } from '@50gram/shared';
import { api } from '@/lib/api';
import { useApp } from '@/store/AppContext';
import { Avatar, Modal } from './common';

interface ForwardModalProps {
  message: Message | null;
  onClose: () => void;
}

/** Xabarni mavjud suhbatga yoki topilgan foydalanuvchiga ulashadi. */
export function ForwardModal({ message, onClose }: ForwardModalProps) {
  const { chats, users, createChat, sendMessage, toast } = useApp();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<User[]>([]);
  const [busy, setBusy] = useState(false);

  const text = query.trim();

  useEffect(() => {
    setQuery('');
    setFound([]);
  }, [message?.id]);

  useEffect(() => {
    if (text.length < 2) {
      setFound([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api.users.search(text).then((rows) => {
        if (!cancelled) setFound(rows);
      }).catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [text]);

  const targets = useMemo(
    () => chats.filter((chat) => chat.type !== 'channel'),
    [chats],
  );

  const forward = async (chat: Chat) => {
    if (!message || busy) return;
    setBusy(true);
    try {
      const author =
        message.sender?.displayName ?? users[message.senderId]?.displayName ?? 'Foydalanuvchi';
      const media = message.mediaUrl && !message.mediaUrl.startsWith('p2p:')
        ? ` ${message.mediaUrl}`
        : '';
      const label = message.body || (message.kind === 'text' ? '' : 'Media xabar');
      await sendMessage(chat.id, {
        kind: 'text',
        body: `↪️ ${author}: ${label}${media}`.slice(0, 20000),
      });
      toast('Xabar ulashildi', 'success');
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Xabar ulashilmadi', 'error');
    } finally {
      setBusy(false);
    }
  };

  const forwardToUser = async (peer: User) => {
    setBusy(true);
    try {
      const existing = chats.find((chat) => chat.type === 'direct' && chat.peer?.id === peer.id);
      const chat = existing ?? (await createChat({ type: 'direct', memberIds: [peer.id] }));
      await forward(chat);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={Boolean(message)} onClose={onClose} title="Xabarni ulashish" description="Suhbat yoki foydalanuvchini tanlang">
      <div className="sidebar-search">
        <input
          className="input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Ism yoki telefon bo'yicha topish..."
          aria-label="Ulashish uchun foydalanuvchi qidirish"
        />
      </div>
      <div className="forward-list">
        {text.length >= 2 ? found.map((peer) => (
          <button type="button" key={peer.id} className="chat-item" onClick={() => void forwardToUser(peer)} disabled={busy}>
            <Avatar src={peer.avatarUrl} name={peer.displayName} size="lg" />
            <span className="chat-item-body">
              <span className="chat-item-title">{peer.displayName}</span>
              <span className="chat-item-preview">@{peer.username} · yangi suhbat</span>
            </span>
          </button>
        )) : targets.map((chat) => (
          <button type="button" key={chat.id} className="chat-item" onClick={() => void forward(chat)} disabled={busy}>
            <Avatar src={chat.peer?.avatarUrl ?? chat.avatarUrl} name={chat.peer?.displayName ?? chat.title ?? 'Chat'} size="lg" />
            <span className="chat-item-body">
              <span className="chat-item-title">{chat.peer?.displayName ?? chat.title ?? 'Chat'}</span>
              <span className="chat-item-preview">{chat.type === 'direct' ? 'Shaxsiy suhbat' : `${chat.memberCount} a'zo`}</span>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
