import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BadgeCheck, Ban, MessageCircle, SearchX, Video } from 'lucide-react';
import type { User } from '@50gram/shared';
import { api } from '@/lib/api';
import { calls } from '@/runtime';
import { useApp } from '@/store/AppContext';
import { Avatar, EmptyState, IconButton } from '@/components/common';

/** Ism, familiya, @username yoki telefon bo'yicha foydalanuvchi topish. */
export function ContactsView() {
  const navigate = useNavigate();
  const { user, chats, users, createChat, toast } = useApp();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<User[]>([]);
  const [searching, setSearching] = useState(false);
  const [directory, setDirectory] = useState<User[]>([]);
  const [directoryCursor, setDirectoryCursor] = useState<string | null>(null);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());

  const recent = useMemo(() => {
    const peers = new Map<string, User>();
    for (const chat of chats) {
      const peer = chat.peer ?? (chat.type === 'direct'
        ? users[chat.members?.find((member) => member.id !== user?.id)?.id ?? '']
        : undefined);
      if (peer && peer.id !== user?.id) peers.set(peer.id, peer);
    }
    return [...peers.values()].slice(0, 30);
  }, [chats, users, user?.id]);

  const text = query.trim();

  useEffect(() => {
    if (text.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void api.users
        .search(text)
        .then((found) => {
          if (!cancelled) setResults(found.filter((item) => item.id !== user?.id));
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [text, user?.id]);

  const loadDirectory = async (cursor: string | null, append: boolean) => {
    setLoadingDirectory(true);
    try {
      const page = await api.users.directory(cursor, 30);
      setDirectory((current) => (append ? [...current, ...page.items] : page.items));
      setDirectoryCursor(page.nextCursor);
    } catch {
      if (!append) {
        setDirectory([]);
        setDirectoryCursor(null);
      }
    } finally {
      setLoadingDirectory(false);
    }
  };

  useEffect(() => {
    if (text.length >= 2) return;
    let cancelled = false;
    void api.users.directory(null, 30).then((page) => {
      if (cancelled) return;
      setDirectory(page.items);
      setDirectoryCursor(page.nextCursor);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [text.length >= 2]);

  useEffect(() => {
    void api.blocks.list().then(({ ids }) => setBlockedIds(new Set(ids.map(String)))).catch(() => undefined);
  }, []);

  const toggleBlock = async (peer: User) => {
    const blocked = blockedIds.has(String(peer.id));
    try {
      await api.blocks.set(peer.id, !blocked);
      setBlockedIds((current) => {
        const next = new Set(current);
        if (blocked) next.delete(String(peer.id));
        else next.add(String(peer.id));
        return next;
      });
      toast(blocked ? `${peer.displayName} blokdan chiqarildi` : `${peer.displayName} bloklandi`);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Bloklash amalga oshmadi', 'error');
    }
  };

  const openChat = async (peer: User) => {
    try {
      const existing = chats.find((chat) => chat.type === 'direct' && chat.peer?.id === peer.id);
      const chat = existing ?? (await createChat({ type: 'direct', memberIds: [peer.id] }));
      navigate(`/chats/${chat.id}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Chat ochilmadi', 'error');
    }
  };

  const startVideoCall = async (peer: User) => {
    try {
      await openChat(peer);
      await calls.startCall(peer.id, 'video');
    } catch (error) {
      toast(error instanceof Error ? error.message : "Qo'ng'iroq boshlanmadi", 'error');
    }
  };

  const renderContact = (peer: User) => (
    <div className="chat-item contact-item" key={peer.id}>
      <Avatar src={peer.avatarUrl} name={peer.displayName} size="lg" online={peer.online} />
      <span className="chat-item-body">
        <span className="chat-item-title truncate">
          <span className="truncate">{peer.displayName}</span>
          {peer.isVerified ? <BadgeCheck size={13} style={{ color: 'var(--accent)' }} /> : null}
        </span>
        <span className="chat-item-preview">@{peer.username}</span>
        <span className="contact-actions">
          <IconButton
            label={`${peer.displayName} bilan yozish`}
            className="active"
            onClick={() => void openChat(peer)}
            disabled={blockedIds.has(String(peer.id))}
          >
            <MessageCircle size={16} />
          </IconButton>
          <IconButton
            label={`${peer.displayName} bilan video qo'ng'iroq`}
            onClick={() => void startVideoCall(peer)}
            disabled={blockedIds.has(String(peer.id))}
          >
            <Video size={16} />
          </IconButton>
          <IconButton
            label={blockedIds.has(String(peer.id)) ? `${peer.displayName} ni blokdan chiqarish` : `${peer.displayName} ni bloklash`}
            onClick={() => void toggleBlock(peer)}
          >
            <Ban size={16} />
          </IconButton>
        </span>
      </span>
    </div>
  );

  const shown = text.length >= 2
    ? results
    : [...recent, ...directory.filter((item) => !recent.some((peer) => peer.id === item.id))];

  return (
    <div className="chats-page">
      <section className="chats-list" aria-label="Kontaktlar ro'yxati">
        <div className="chats-list-head">
          <div className="spread">
            <h2>Kontaktlar</h2>
          </div>
          <div className="sidebar-search">
            <input
              className="input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Ism, familiya, @username yoki telefon..."
              aria-label="Kontakt qidirish"
            />
          </div>
        </div>
        <div className="chats-scroll">
          {text.length >= 2 ? (
            <>
              <div className="list-section-label">
                Qidiruv natijalari {searching ? '· qidirilmoqda…' : `· ${results.length}`}
              </div>
              {shown.length ? shown.map(renderContact) : !searching ? (
                <EmptyState
                  icon={<SearchX size={20} />}
                  title="Hech kim topilmadi"
                  description="Ism, familiya, foydalanuvchi nomi yoki telefon raqami bilan qayta urinib ko'ring."
                />
              ) : null}
            </>
          ) : (
            <>
              <div className="list-section-label">
                Barcha ro'yxatdan o'tganlar {loadingDirectory ? '· yuklanmoqda…' : ''}
              </div>
              {shown.length ? shown.map(renderContact) : !loadingDirectory ? (
                <EmptyState
                  icon={<SearchX size={20} />}
                  title="Hali foydalanuvchi yo'q"
                  description="Ism, familiya yoki telefon raqami bo'yicha odam toping va unga xabar yozing."
                />
              ) : null}
              {directoryCursor ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  onClick={() => void loadDirectory(directoryCursor, true)}
                  disabled={loadingDirectory}
                >
                  Yana ko'rsatish
                </button>
              ) : null}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
