import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import type { User } from '@50gram/shared';
import { api } from '@/lib/api';
import { useApp } from '@/store/AppContext';
import { Avatar, Modal } from './common';

interface NewChatModalProps {
  open: boolean;
  onClose: () => void;
}

export function NewChatModal({ open, onClose }: NewChatModalProps) {
  const { chats, createChat, toast } = useApp();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<User[]>([]);
  const [selected, setSelected] = useState<User[]>([]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api.users
        .search(query)
        .then((users) => {
          if (!cancelled) setResults(users);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelected([]);
      setTitle('');
    }
  }, [open]);

  const toggleUser = (user: User) => {
    setSelected((current) =>
      current.some((u) => u.id === user.id)
        ? current.filter((u) => u.id !== user.id)
        : [...current, user],
    );
  };

  const submit = async () => {
    if (!selected.length || busy) return;
    setBusy(true);
    try {
      if (selected.length === 1) {
        const peer = selected[0]!;
        const existing = chats.find((c) => c.type === 'direct' && c.peer?.id === peer.id);
        const chat = existing ?? (await createChat({ type: 'direct', memberIds: [peer.id] }));
        navigate(`/chats/${chat.id}`);
      } else {
        const chat = await createChat({
          type: 'group',
          title: title.trim() || selected.map((u) => u.displayName.split(' ')[0]).join(', '),
          memberIds: selected.map((u) => u.id),
        });
        navigate(`/chats/${chat.id}`);
      }
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Chat yaratilmadi', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Yangi chat"
      description="Foydalanuvchilarni qidiring yoki guruh tuzing"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Bekor qilish</button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={!selected.length || busy}>
            {selected.length > 1 ? 'Guruh yaratish' : 'Chat ochish'}
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="sidebar-search">
          <Search size={16} />
          <input
            className="input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ism yoki foydalanuvchi nomi..."
            aria-label="Foydalanuvchi qidirish"
          />
        </div>

        {selected.length ? (
          <div className="row wrap" style={{ gap: 6 }}>
            {selected.map((user) => (
              <button type="button" className="chip active" key={user.id} onClick={() => toggleUser(user)}>
                {user.displayName} ✕
              </button>
            ))}
          </div>
        ) : null}

        {selected.length > 1 ? (
          <div className="field">
            <label className="field-label" htmlFor="group-title">Guruh nomi</label>
            <div style={{ position: 'relative' }}>
              <Users size={16} style={{ position: 'absolute', left: 13, top: 14, color: 'var(--muted)' }} />
              <input
                id="group-title"
                className="input"
                style={{ paddingLeft: 36 }}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Masalan: Dizayn jamoasi"
              />
            </div>
          </div>
        ) : null}

        <div className="stack-sm" style={{ maxHeight: 300, overflowY: 'auto' }}>
          {results.length ? (
            results.map((user) => {
              const active = selected.some((u) => u.id === user.id);
              return (
                <button
                  type="button"
                  key={user.id}
                  className={`member-row ${active ? 'selected' : ''}`}
                  onClick={() => toggleUser(user)}
                  aria-pressed={active}
                  style={{ background: active ? 'var(--grad-soft)' : undefined }}
                >
                  <Avatar src={user.avatarUrl} name={user.displayName} size="sm" online={user.online} />
                  <span className="grow">
                    <span className="strong small">{user.displayName}</span>
                    <span className="tiny muted" style={{ display: 'block' }}>@{user.username}</span>
                  </span>
                  <span className={`chip ${active ? 'active' : ''}`}>{active ? 'Tanlandi' : 'Tanlash'}</span>
                </button>
              );
            })
          ) : (
            <p className="muted small center" style={{ padding: 24 }}>Foydalanuvchi topilmadi</p>
          )}
        </div>
      </div>
    </Modal>
  );
}
