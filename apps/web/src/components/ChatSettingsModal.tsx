import { useEffect, useState } from 'react';
import { Bell, BellOff, Globe2, Pin, PinOff, Search, UserPlus, Users } from 'lucide-react';
import type { Chat, User } from '@50gram/shared';
import { api, type ChatSettings } from '@/lib/api';
import { useApp } from '@/store/AppContext';
import { Avatar, Modal } from './common';

interface ChatSettingsModalProps {
  chat: Chat | null;
  open: boolean;
  onClose: () => void;
}

const emptySettings: ChatSettings = { muted: false, pinned: false, archived: false };

export function ChatSettingsModal({ chat, open, onClose }: ChatSettingsModalProps) {
  const { user, toast, loadAll } = useApp();
  const [settings, setSettings] = useState<ChatSettings>(emptySettings);
  const [title, setTitle] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<User[]>([]);
  const [memberBusy, setMemberBusy] = useState(false);

  useEffect(() => {
    if (!open || !chat) return;
    setTitle(chat.title ?? '');
    setIsPublic(Boolean(chat.isPublic));
    setQuery('');
    setResults([]);
    void api.chats
      .settings(chat.id)
      .then(setSettings)
      .catch(() => setSettings(emptySettings));
  }, [chat, open]);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api.users
        .search(query)
        .then((found) => {
          if (!cancelled) setResults(found.filter((item) => item.id !== user?.id));
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, user?.id]);

  if (!chat) return null;

  const isDirect = chat.type === 'direct';
  const isOwner = !isDirect && chat.ownerId === user?.id;
  const memberIds = new Set((chat.members ?? []).map((member) => member.id));

  const patchSettings = async (patch: Partial<ChatSettings>) => {
    const previous = settings;
    const next = { ...settings, ...patch };
    setSettings(next);
    try {
      const saved = await api.chats.updateSettings(chat.id, patch);
      setSettings(saved);
      await loadAll();
    } catch (error) {
      setSettings(previous);
      toast(error instanceof Error ? error.message : 'Sozlama saqlanmadi', 'error');
    }
  };

  const saveTitle = async () => {
    if (!isOwner || !title.trim() || saving) return;
    setSaving(true);
    try {
      await api.chats.update(chat.id, { title: title.trim(), isPublic });
      await loadAll();
      toast('Kanal sozlamalari saqlandi', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Sozlama saqlanmadi', 'error');
    } finally {
      setSaving(false);
    }
  };

  const addMember = async (peer: User) => {
    if (memberBusy || memberIds.has(peer.id)) return;
    setMemberBusy(true);
    try {
      await api.chats.addMembers(chat.id, [peer.id]);
      await loadAll();
      setQuery('');
      setResults([]);
      toast(`${peer.displayName} kanalga qo'shildi`, 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : "A'zo qo'shilmadi", 'error');
    } finally {
      setMemberBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isDirect ? 'Suhbat sozlamalari' : chat.type === 'channel' ? 'Kanal sozlamalari' : 'Guruh sozlamalari'}
      description={isDirect ? chat.peer?.displayName ?? 'Shaxsiy suhbat' : `${chat.memberCount} a'zo`}
    >
      <div className="stack">
        <div className="row wrap" style={{ gap: 8 }}>
          <button
            type="button"
            className={`chip ${settings.muted ? 'active' : ''}`}
            onClick={() => void patchSettings({ muted: !settings.muted })}
          >
            {settings.muted ? <BellOff size={14} /> : <Bell size={14} />}
            {settings.muted ? 'Ovozsiz' : 'Bildirishnoma yoniq'}
          </button>
          <button
            type="button"
            className={`chip ${settings.pinned ? 'active' : ''}`}
            onClick={() => void patchSettings({ pinned: !settings.pinned })}
          >
            {settings.pinned ? <PinOff size={14} /> : <Pin size={14} />}
            {settings.pinned ? 'Qadashni olib tashlash' : 'Qadab qo\'yish'}
          </button>
        </div>

        {isOwner ? (
          <div className="stack-sm">
            <label className="field-label" htmlFor="chat-settings-title">
              {chat.type === 'channel' ? 'Kanal nomi' : 'Guruh nomi'}
            </label>
            <div className="row" style={{ gap: 8 }}>
              <input
                id="chat-settings-title"
                className="input grow"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={200}
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void saveTitle()}
                disabled={saving || !title.trim() || title.trim() === (chat.title ?? '')}
              >
                Saqlash
              </button>
            </div>
            {chat.type === 'channel' ? (
              <button
                type="button"
                className={`chip ${isPublic ? 'active' : ''}`}
                onClick={() => setIsPublic((value) => !value)}
              >
                <Globe2 size={14} /> {isPublic ? 'Ommaviy kanal' : 'Yopiq kanal'}
              </button>
            ) : null}
          </div>
        ) : null}

        {!isDirect ? (
          <div className="stack-sm">
            <div className="list-section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={14} /> A'zolar
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              {(chat.members ?? []).slice(0, 24).map((member) => (
                <span className="chip" key={member.id}>
                  <Avatar src={member.avatarUrl} name={member.displayName} size="xs" />
                  {member.displayName}
                </span>
              ))}
            </div>
            {isOwner ? (
              <>
                <div className="sidebar-search">
                  <Search size={15} />
                  <input
                    className="input"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Yangi a'zo qidirish..."
                    aria-label="Yangi a'zo qidirish"
                  />
                </div>
                {results.length ? (
                  <div className="stack-sm" style={{ maxHeight: 220, overflowY: 'auto' }}>
                    {results.map((peer) => {
                      const already = memberIds.has(peer.id);
                      return (
                        <button
                          type="button"
                          key={peer.id}
                          className="member-row"
                          disabled={already || memberBusy}
                          onClick={() => void addMember(peer)}
                        >
                          <Avatar src={peer.avatarUrl} name={peer.displayName} size="sm" />
                          <span className="grow">
                            <span className="strong small">{peer.displayName}</span>
                            <span className="tiny muted" style={{ display: 'block' }}>@{peer.username}</span>
                          </span>
                          <span className={`chip ${already ? 'active' : ''}`}>
                            {already ? "A'zo" : <><UserPlus size={13} /> Qo'shish</>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
