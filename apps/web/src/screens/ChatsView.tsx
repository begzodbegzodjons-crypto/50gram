import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { BadgeCheck, Megaphone, MessageSquare, Pin, Plus, SearchX, Users } from 'lucide-react';
import { useApp } from '@/store/AppContext';
import { formatClock, formatRelativeTime } from '@/lib/format';
import { Avatar, EmptyState, IconButton } from '@/components/common';
import { ChatWindow } from '@/components/ChatWindow';
import { NewChatModal } from '@/components/NewChatModal';

function previewText(body: string, kind: string): string {
  if (kind === 'image') return '📷 Rasm';
  if (kind === 'video') return '🎬 Video';
  if (kind === 'voice') return '🎙 Ovozli xabar';
  if (kind === 'file') return '📎 Fayl';
  return body;
}

export function ChatsView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, chats, users, selectedChatId, selectChat, searchQuery, setSearchQuery } = useApp();
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    selectChat(id ?? null);
    // selectChat identity changes with state; only the URL should drive selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const query = (filter || searchQuery).trim().toLowerCase();
  const filtered = useMemo(
    () =>
      [...chats]
        .filter((chat) => {
          if (!query) return true;
          const name = chat.peer?.displayName ?? chat.title ?? '';
          return (
            name.toLowerCase().includes(query) ||
            (chat.lastMessage?.body ?? '').toLowerCase().includes(query)
          );
        })
        .sort(
          (a, b) =>
            Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt),
        ),
    [chats, query],
  );

  const pinned = filtered.filter((chat) => chat.pinned);
  const rest = filtered.filter((chat) => !chat.pinned);
  const selected = chats.find((chat) => chat.id === selectedChatId) ?? null;

  const renderChat = (chat: (typeof chats)[number]) => {
    const peer =
      chat.peer ??
      (chat.type === 'direct'
        ? users[chat.members?.find((member) => member.id !== user?.id)?.id ?? '']
        : undefined);
    const title = peer?.displayName ?? chat.title ?? 'Chat';
    const last = chat.lastMessage;
    const sender = last ? users[last.senderId] ?? last.sender : undefined;
    const prefix =
      chat.type === 'group' || chat.type === 'channel'
        ? `${sender ? `${sender.displayName.split(' ')[0]}: ` : ''}`
        : '';

    return (
      <button
        type="button"
        key={chat.id}
        className={`chat-item ${chat.id === selectedChatId ? 'selected' : ''}`}
        onClick={() => navigate(`/chats/${chat.id}`)}
        aria-current={chat.id === selectedChatId ? 'page' : undefined}
      >
        <Avatar
          src={peer?.avatarUrl ?? chat.avatarUrl}
          name={title}
          online={peer?.online}
          size="lg"
        />
        <span className="chat-item-body">
          <span className="chat-item-title truncate">
            {chat.type === 'channel' ? <Megaphone size={13} className="muted" /> : null}
            {chat.type === 'group' ? <Users size={13} className="muted" /> : null}
            <span className="truncate">{title}</span>
            {peer?.isVerified ? <BadgeCheck size={13} style={{ color: 'var(--accent)' }} /> : null}
            {chat.pinned ? <Pin size={11} className="muted" /> : null}
          </span>
          <span className="chat-item-preview">
            {prefix}
            {last ? previewText(last.body, last.kind) : 'Hali xabar yo\'q'}
          </span>
        </span>
        <span className="chat-item-meta">
          {last ? (
            <span>{formatRelativeTime(last.createdAt) === 'hozir' ? formatClock(last.createdAt) : formatRelativeTime(last.createdAt).replace(' oldin', '')}</span>
          ) : null}
          {chat.unreadCount ? <span className="badge">{chat.unreadCount}</span> : null}
        </span>
      </button>
    );
  };

  return (
    <div className="chats-page">
      <section className={`chats-list ${selected ? 'hidden-mobile' : ''}`} aria-label="Chatlar ro'yxati">
        <div className="chats-list-head">
          <div className="spread">
            <h2>Suhbatlar</h2>
            <IconButton label="Yangi chat" onClick={() => setNewChatOpen(true)} className="active">
              <Plus size={19} />
            </IconButton>
          </div>
          <div className="sidebar-search">
            <input
              className="input"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Chat yoki xabar qidirish..."
              aria-label="Chat qidirish"
            />
          </div>
        </div>

        <div className="chats-scroll">
          {filtered.length ? (
            <>
              {pinned.length ? (
                <>
                  <div className="list-section-label">Biriktirilganlar</div>
                  {pinned.map(renderChat)}
                </>
              ) : null}
              {rest.length ? (
                <>
                  <div className="list-section-label">Barcha suhbatlar</div>
                  {rest.map(renderChat)}
                </>
              ) : null}
            </>
          ) : (
            <EmptyState
              icon={<SearchX size={26} />}
              title="Hech narsa topilmadi"
              description="Boshqa so'rov bilan qayta urining."
              action={
                <button type="button" className="btn btn-sm" onClick={() => { setFilter(''); setSearchQuery(''); }}>
                  Qidirishni tozalash
                </button>
              }
            />
          )}
        </div>
      </section>

      <section className={`chat-window ${selected ? '' : 'hidden-mobile'}`} aria-label="Xabarlar">
        {selected ? (
          <ChatWindow
            chat={selected}
            onBack={() => navigate('/')}
          />
        ) : (
          <EmptyState
            icon={<MessageSquare size={28} />}
            title="Chatni tanlang"
            description="Suhbat boshlash uchun chapdagi ro'yxatdan birini tanlang yoki yangi chat yarating."
            action={
              <button type="button" className="btn btn-primary" onClick={() => setNewChatOpen(true)}>
                <Plus size={16} /> Yangi chat
              </button>
            }
          />
        )}
      </section>

      <NewChatModal open={newChatOpen} onClose={() => setNewChatOpen(false)} />
    </div>
  );
}
