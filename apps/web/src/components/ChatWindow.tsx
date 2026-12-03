import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCheck,
  Info,
  Mic,
  Phone,
  Radio,
  Video as VideoIcon,
  MoreVertical,
  Paperclip,
  Pencil,
  Reply,
  Search,
  Send,
  Share2,
  Smile,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { BlobRef, Chat, ID, MediaAttachment, Message } from '@50gram/shared';
import { featureBus } from '@/core/event-bus';
import { MediaBubble } from '@/features/media-note';
import { calls, capture, engine } from '@/runtime';
import { useApp } from '@/store/AppContext';
import { formatClock, formatDateLabel, formatDuration, formatRelativeTime } from '@/lib/format';
import { Avatar, ConfirmDialog, EmptyState, IconButton, Modal } from './common';
import { ChatSettingsModal } from './ChatSettingsModal';
import { EmojiPicker } from './EmojiPicker';
import { ForwardModal } from './ForwardModal';

interface ChatWindowProps {
  chat: Chat;
  onBack: () => void;
}

function parseAttachment(url: string | null): MediaAttachment | null {
  if (!url?.startsWith('p2p:')) return null;
  try {
    return JSON.parse(url.slice(4)) as MediaAttachment;
  } catch {
    return null;
  }
}

export function ChatWindow({ chat, onBack }: ChatWindowProps) {
  const {
    user,
    users,
    messages,
    typing,
    loadMessages,
    loadOlderMessages,
    sendMessage,
    editMessage,
    deleteMessage,
    reactMessage,
    sendTyping,
    markRead,
    toast,
  } = useApp();
  const navigate = useNavigate();
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastTypingAt = useRef(0);

  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [editText, setEditText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [reactionFor, setReactionFor] = useState<ID | null>(null);
  const [menuFor, setMenuFor] = useState<ID | null>(null);
  const [chatSearch, setChatSearch] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Message | null>(null);
  const [forwardFor, setForwardFor] = useState<Message | null>(null);
  const [olderLoading, setOlderLoading] = useState(false);
  const [olderExhausted, setOlderExhausted] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [captureState, setCaptureState] = useState(() => capture.getState());

  const list = messages[chat.id] ?? [];
  const filtered = chatSearch
    ? list.filter((message) => message.body.toLowerCase().includes(chatSearch.toLowerCase()))
    : list;

  useEffect(() => {
    setOlderExhausted(false);
    void loadMessages(chat.id);
  }, [chat.id, loadMessages]);

  const loadOlder = async () => {
    const first = list[0];
    if (!first || olderLoading) return;
    setOlderLoading(true);
    try {
      const loaded = await loadOlderMessages(chat.id, first.id);
      if (loaded === 0) setOlderExhausted(true);
    } catch {
      setOlderExhausted(true);
    } finally {
      setOlderLoading(false);
    }
  };

  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [list.length, chat.id]);

  useEffect(() => {
    const latest = list[list.length - 1];
    if (latest) void markRead(chat.id, latest.id).catch(() => undefined);
  }, [chat.id, list.length, markRead]);

  useEffect(() => capture.onState(setCaptureState), []);

  const typingUsers = useMemo(
    () =>
      (typing[chat.id] ?? [])
        .filter((id) => id !== user?.id)
        .map((id) => users[id]?.displayName.split(' ')[0] ?? 'Foydalanuvchi'),
    [typing, chat.id, user?.id, users],
  );

  const peer = chat.peer;
  const chatTitle = peer?.displayName ?? chat.title ?? 'Chat';
  const subtitle = typingUsers.length
    ? `${typingUsers.join(', ')} yozmoqda...`
    : peer?.online
      ? 'online'
      : peer?.lastSeen
        ? `oxirgi ko'rish: ${formatRelativeTime(peer.lastSeen)}`
        : chat.type === 'group'
          ? `${chat.memberCount} a'zo`
          : chat.type === 'channel'
            ? `${chat.memberCount} obunachi`
            : '';

  const handleDraft = (value: string) => {
    setDraft(value);
    const now = Date.now();
    if (value.trim() && now - lastTypingAt.current > 1500) {
      lastTypingAt.current = now;
      sendTyping(chat.id, true);
    }
  };

  const send = async () => {
    if (!draft.trim()) return;
    const body = draft.trim();
    setDraft('');
    setReplyTo(null);
    sendTyping(chat.id, false);
    await sendMessage(chat.id, { kind: 'text', body, replyTo: replyTo?.id });
  };

  const onComposerKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  const sendAttachment = (attachment: MediaAttachment) => {
    featureBus.emit('chat:send-attachment', { chatId: chat.id, attachment });
  };

  const pickAndSendFiles = () => {
    void capture
      .pickFiles('image/*,video/*,audio/*,.pdf,.doc,.docx,.zip')
      .then((attachments) => {
        attachments.forEach(sendAttachment);
        if (attachments.length) toast(`${attachments.length} ta fayl yuborildi`, 'success');
      })
      .catch((error: unknown) => toast(error instanceof Error ? error.message : 'Fayl yuborilmadi', 'error'));
  };

  const beginRecording = (kind: 'voice' | 'video-note') => {
    const started = kind === 'voice' ? capture.startVoice() : capture.startVideoNote();
    void started
      .then((attachment) => sendAttachment(attachment))
      .catch((error: unknown) => toast(error instanceof Error ? error.message : 'Yozib bo\'lmadi', 'error'));
  };

  const stopRecording = () => {
    void capture.stop().catch(() => undefined);
  };

  const openActions = (message: Message, action: 'reply' | 'edit' | 'react') => {
    setMenuFor(null);
    if (action === 'reply') setReplyTo(message);
    if (action === 'edit') {
      setEditing(message);
      setEditText(message.body);
    }
    if (action === 'react') setReactionFor(message.id);
  };

  return (
    <div className="chat-window">
      <header className="chat-header">
        <IconButton label="Orqaga" className="chat-back" onClick={onBack}>
          <span aria-hidden="true" style={{ fontSize: 19 }}>←</span>
        </IconButton>
        <button
          type="button"
          onClick={() => peer && navigate(`/u/${peer.id}`)}
          aria-label={chatTitle}
        >
          <Avatar
            src={peer?.avatarUrl ?? chat.avatarUrl}
            name={chatTitle}
            size="sm"
            online={peer?.online}
          />
        </button>
        <div className="chat-header-meta">
          <div className="chat-header-title truncate">{chatTitle}</div>
          <div className="chat-header-sub truncate">{subtitle}</div>
        </div>
        <IconButton
          label="Xabarlarni qidirish"
          className="chat-header-secondary"
          active={chatSearch !== null}
          onClick={() => setChatSearch(chatSearch === null ? '' : null)}
        >
          <Search size={18} />
        </IconButton>
        <IconButton
          label="Chat sozlamalari"
          className="chat-header-secondary"
          onClick={() => setSettingsOpen(true)}
        >
          <Info size={18} />
        </IconButton>
        {peer ? (
          <>
            <IconButton label="Ovozli qo'ng'iroq" onClick={() => void calls.startCall(peer.id, 'audio')}>
              <Phone size={18} />
            </IconButton>
            <IconButton label="Video qo'ng'iroq" onClick={() => void calls.startCall(peer.id, 'video')}>
              <VideoIcon size={18} />
            </IconButton>
          </>
        ) : chat.type === 'group' || chat.type === 'channel' ? (
          <IconButton
            label="Jonli efirni boshlash"
            onClick={() => navigate(`/live?channel=${encodeURIComponent(chat.id)}`)}
          >
            <Radio size={18} />
          </IconButton>
        ) : null}
        <div className="tooltip" style={{ position: 'relative' }}>
          <IconButton label="Ko'proq" onClick={() => setMoreOpen(!moreOpen)}>
            <MoreVertical size={18} />
          </IconButton>
          {moreOpen ? (
            <div className="popover popover-menu" style={{ right: 0, top: '110%' }}>
              {peer ? (
                <button type="button" onClick={() => { navigate(`/u/${peer.id}`); setMoreOpen(false); }}>
                  <Info size={15} /> Foydalanuvchi profili
                </button>
              ) : null}
              <button type="button" onClick={() => { navigate('/stories'); setMoreOpen(false); }}>
                <Smile size={15} /> Hikoyalar
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {chatSearch !== null ? (
        <div style={{ padding: '8px 20px', borderBottom: '1px solid var(--border)' }}>
          <input
            className="input"
            autoFocus
            value={chatSearch}
            onChange={(event) => setChatSearch(event.target.value)}
            placeholder="Xabarlarda qidirish..."
            aria-label="Xabarlarni qidirish"
          />
        </div>
      ) : null}

      <div className="messages-scroll" ref={scrollRef}>
        {filtered.length ? (
          <>
          {!chatSearch && list.length >= 50 && !olderExhausted ? (
            <div className="older-messages">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadOlder()} disabled={olderLoading}>
                {olderLoading ? 'Yuklanmoqda…' : 'Eski xabarlarni yuklash'}
              </button>
            </div>
          ) : null}
          {filtered.map((message, index) => {
            const mine = message.senderId === user?.id;
            const previous = filtered[index - 1];
            const showDate =
              !previous ||
              new Date(previous.createdAt).toDateString() !== new Date(message.createdAt).toDateString();
            const showAvatar =
              !mine && (!previous || previous.senderId !== message.senderId);
            const sender = message.sender ?? users[message.senderId];

            return (
              <div key={message.id}>
                {showDate ? (
                  <div className="date-separator">{formatDateLabel(message.createdAt)}</div>
                ) : null}
                <div className={`message-row ${mine ? 'mine' : ''} ${showAvatar ? 'show-avatar' : ''}`}>
                  {mine ? null : (
                    <span className="message-avatar">
                      <Avatar src={sender?.avatarUrl} name={sender?.displayName ?? 'Foydalanuvchi'} size="xs" />
                    </span>
                  )}
                  <div className="message-group">
                    <div
                      className={`message-bubble ${message.kind === 'image' || message.kind === 'video' ? 'image-bubble' : ''}`}
                      onClick={() => openActions(message, 'reply')}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        setMenuFor(message.id);
                      }}
                    >
                      {message.replyMessage ? (
                        <div className="message-reply">
                          <strong>{users[message.replyMessage.senderId]?.displayName ?? 'Foydalanuvchi'}</strong>
                          <span className="truncate">{message.replyMessage.body.slice(0, 70)}</span>
                        </div>
                      ) : null}
                      {parseAttachment(message.mediaUrl) ? (
                        <MediaBubble
                          attachment={parseAttachment(message.mediaUrl)!}
                          resolveBlob={(ref: BlobRef) => engine.getBlob(ref)}
                          compact
                        />
                      ) : message.kind === 'image' && message.mediaUrl ? (
                        <img src={message.mediaUrl} alt={message.body || 'Rasm'} loading="lazy" />
                      ) : message.kind === 'video' && message.mediaUrl ? (
                        <video src={message.mediaUrl} controls playsInline preload="metadata" />
                      ) : message.kind === 'voice' && message.mediaUrl ? (
                        <span className="message-voice">
                          <audio src={message.mediaUrl} controls preload="metadata" />
                        </span>
                      ) : message.kind === 'file' && message.mediaUrl ? (
                        <a
                          className="message-file"
                          href={message.mediaUrl}
                          target="_blank"
                          rel="noreferrer"
                          download
                        >
                          📎 {message.body || 'Faylni yuklab olish'}
                        </a>
                      ) : (
                        <span>{message.body}</span>
                      )}
                    </div>

                    <div className="message-meta">
                      {message.editedAt ? <span>tahrirlangan</span> : null}
                      <span>{formatClock(message.createdAt)}</span>
                      {mine ? <CheckCheck size={13} style={{ color: 'var(--accent)' }} /> : null}
                    </div>

                    {message.reactions.length ? (
                      <div className="reaction-row">
                        {message.reactions.map((reaction) => {
                          const mineReaction = reaction.userId === user?.id;
                          return (
                            <button
                              type="button"
                              key={`${reaction.userId}-${reaction.emoji}`}
                              className={`reaction-pill ${mineReaction ? 'mine' : ''}`}
                              onClick={() => void reactMessage(message.id, reaction.emoji)}
                              aria-label={`${reaction.emoji} reaksiyasi`}
                            >
                              {reaction.emoji}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    <div className="message-actions">
                      <IconButton label="Emoji" small onClick={() => openActions(message, 'react')}>
                        <Smile size={14} />
                      </IconButton>
                      <IconButton label="Javob berish" small onClick={() => openActions(message, 'reply')}>
                        <Reply size={14} />
                      </IconButton>
                      <IconButton label="Ulashish" small onClick={() => setForwardFor(message)}>
                        <Share2 size={14} />
                      </IconButton>
                      {mine ? (
                        <IconButton label="Tahrirlash" small onClick={() => openActions(message, 'edit')}>
                          <Pencil size={13} />
                        </IconButton>
                      ) : null}
                      {mine ? (
                        <IconButton label="O'chirish" small danger onClick={() => setConfirmDelete(message)}>
                          <Trash2 size={14} />
                        </IconButton>
                      ) : null}
                      {reactionFor === message.id ? (
                        <div style={{ position: 'absolute', right: 0, bottom: '110%' }}>
                          <EmojiPicker
                            onSelect={(emoji) => void reactMessage(message.id, emoji)}
                            onClose={() => setReactionFor(null)}
                          />
                        </div>
                      ) : null}
                      {menuFor === message.id ? (
                        <div className="popover popover-menu" style={{ right: 0, bottom: '110%' }}>
                          <button type="button" onClick={() => openActions(message, 'reply')}><Reply size={14} /> Javob berish</button>
                          <button type="button" onClick={() => { setMenuFor(null); setForwardFor(message); }}><Share2 size={14} /> Ulashish</button>
                          <button type="button" onClick={() => openActions(message, 'react')}><Smile size={14} /> Reaksiya</button>
                          {mine ? <button type="button" onClick={() => openActions(message, 'edit')}><Pencil size={14} /> Tahrirlash</button> : null}
                          {mine ? <button type="button" className="danger" onClick={() => { setMenuFor(null); setConfirmDelete(message); }}><Trash2 size={14} /> O'chirish</button> : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          </>
        ) : (
          <EmptyState
            icon={<Reply size={26} />}
            title="Xabarlar yo'q"
            description="Birinchi xabarni yuborib suhbatni boshlang."
          />
        )}

        {typingUsers.length ? (
          <div className="typing-line">
            <div className="typing-dots"><i /><i /><i /></div>
            {typingUsers.join(', ')} yozmoqda...
          </div>
        ) : null}
      </div>

      <div className="composer">
        {replyTo ? (
          <div className="row small muted" style={{ padding: '0 4px' }}>
            <Reply size={14} />
            <span className="grow truncate">Javob: {replyTo.body.slice(0, 60)}</span>
            <IconButton label="Javobni bekor qilish" small onClick={() => setReplyTo(null)}><X size={14} /></IconButton>
          </div>
        ) : null}

        {captureState.recording ? (
          <div className="row" style={{ padding: '0 4px' }}>
            <span className="record-badge">
              <span className="record-dot" />
              {captureState.recording === 'voice' ? 'Ovoz' : 'Video'} yozib olinmoqda {formatDuration(captureState.elapsedMs / 1000)}
            </span>
            <button type="button" className="btn btn-sm btn-danger" style={{ marginLeft: 'auto' }} onClick={stopRecording}>
              <Square size={12} /> Yuborish
            </button>
            <IconButton label="Bekor qilish" onClick={() => capture.cancel()}><X size={16} /></IconButton>
          </div>
        ) : null}
        {captureState.error ? <div className="muted small" style={{ color: 'var(--danger)' }}>{captureState.error}</div> : null}

        <div className="composer-box">
          <div style={{ position: 'relative' }}>
            <IconButton label="Emoji tanlash" active={emojiOpen} onClick={() => setEmojiOpen(!emojiOpen)}>
              <Smile size={19} />
            </IconButton>
            {emojiOpen ? (
              <div style={{ position: 'absolute', bottom: '115%', left: 0 }}>
                <EmojiPicker
                  onSelect={(emoji) => setDraft((current) => current + emoji)}
                  onClose={() => setEmojiOpen(false)}
                />
              </div>
            ) : null}
          </div>
          <textarea
            className="composer-input"
            rows={1}
            value={draft}
            onChange={(event) => handleDraft(event.target.value)}
            onKeyDown={onComposerKey}
            placeholder="Xabar yozing..."
            aria-label="Xabar matni"
          />
          <div className="composer-actions">
            <IconButton label="Fayl biriktirish" onClick={pickAndSendFiles}>
              <Paperclip size={18} />
            </IconButton>
            {!captureState.recording ? (
              <>
                <IconButton
                  label="Dumaloq video yozish"
                  onClick={() => beginRecording('video-note')}
                  title="Dumaloq video"
                >
                  <VideoIcon size={18} />
                </IconButton>
                <IconButton
                  label="Ovozli xabar yozish"
                  onClick={() => beginRecording('voice')}
                  title="Ovozli xabar"
                >
                  <Mic size={18} />
                </IconButton>
              </>
            ) : null}
            {!draft.trim() && !captureState.recording ? null : (
              <button type="button" className="send-btn" onClick={() => void send()} disabled={!draft.trim()} aria-label="Xabar yuborish">
                <Send size={17} />
              </button>
            )}
          </div>
        </div>
      </div>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title="Xabarni tahrirlash"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>Bekor qilish</button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (editing && editText.trim()) void editMessage(editing.id, editText.trim());
                setEditing(null);
              }}
            >
              Saqlash
            </button>
          </>
        }
      >
        <textarea className="textarea" value={editText} onChange={(event) => setEditText(event.target.value)} aria-label="Yangi xabar matni" />
      </Modal>

      <ChatSettingsModal chat={chat} open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <ForwardModal message={forwardFor} onClose={() => setForwardFor(null)} />

      <ConfirmDialog
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Xabarni o'chirish?"
        message="Bu amalni qaytarib bo'lmaydi."
        confirmLabel="O'chirish"
        danger
        onConfirm={() => {
          if (confirmDelete) void deleteMessage(confirmDelete.id);
        }}
      />
    </div>
  );
}
