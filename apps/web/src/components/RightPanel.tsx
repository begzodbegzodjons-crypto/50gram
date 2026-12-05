import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Flame,
  Hash,
  MessageSquare,
  RotateCcw,
  Sparkles,
  Users as UsersIcon,
} from 'lucide-react';
import type { ID, User } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { api } from '@/lib/api';
import { formatCompactNumber, firstWord } from '@/lib/format';
import { Avatar, IconButton } from './common';

export function RightPanel() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const {
    user,
    users,
    chats,
    selectedChatId,
    posts,
    reels,
    notifications,
    isDemo,
    setFollowing,
    markNotificationsRead,
    resetDemo,
  } = useApp();

  const selectedChat = chats.find((chat) => chat.id === selectedChatId) ?? null;
  const isChats = pathname === '/' || pathname.startsWith('/chats');
  const [followMap, setFollowMap] = useState<Record<ID, boolean>>({});

  const suggestions = useMemo<User[]>(
    () => Object.values(users).filter((candidate) => candidate.id !== user?.id).slice(0, 4),
    [users, user?.id],
  );

  const suggestionKey = suggestions.map((candidate) => candidate.id).join(',');
  useEffect(() => {
    if (!suggestionKey) return;
    let cancelled = false;
    void Promise.all(
      suggestionKey.split(',').map(async (id) => ({
        id,
        following: await api.users.isFollowing(id),
      })),
    ).then((entries) => {
      if (!cancelled) {
        setFollowMap(Object.fromEntries(entries.map((entry) => [entry.id, entry.following])));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [suggestionKey]);

  if (isChats) {
    return (
      <aside className="right-panel" aria-label="Chat ma'lumotlari">
        {selectedChat ? (
          <>
            <div className="section-head">
              <h3>Chat haqida</h3>
              <span className="badge muted">{selectedChat.type === 'direct' ? 'Shaxsiy' : selectedChat.type === 'group' ? 'Guruh' : 'Kanal'}</span>
            </div>
            <div className="card card-pad stack" style={{ marginBottom: 22 }}>
              <div className="row">
                <Avatar
                  src={selectedChat.peer?.avatarUrl ?? selectedChat.avatarUrl}
                  name={selectedChat.peer?.displayName ?? selectedChat.title ?? 'Chat'}
                  size="lg"
                  online={selectedChat.peer?.online}
                />
                <div className="grow">
                  <div className="strong">
                    {selectedChat.peer?.displayName ?? selectedChat.title ?? 'Chat'}
                  </div>
                  <div className="tiny muted">
                    {selectedChat.peer ? `@${selectedChat.peer.username}` : `${selectedChat.memberCount} a'zo`}
                  </div>
                </div>
              </div>
              {selectedChat.peer?.bio ? <p className="small muted">{selectedChat.peer.bio}</p> : null}
              <div className="row wrap" style={{ gap: 8 }}>
                {selectedChat.peer ? (
                  <button type="button" className="btn btn-sm" onClick={() => navigate(`/u/${selectedChat.peer!.id}`)}>
                    Profilni ko'rish
                  </button>
                ) : null}
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => navigate('/stories')}>
                  Hikoyalar
                </button>
              </div>
            </div>

            <div className="section-head">
              <h3>A'zolar</h3>
              <span className="small muted">{selectedChat.memberCount}</span>
            </div>
            <div className="stack-sm">
              {(selectedChat.members ?? (selectedChat.peer ? [selectedChat.peer] : []))
                .filter((member) => member.id !== user?.id)
                .map((member) => (
                  <button
                    type="button"
                    className="member-row"
                    key={member.id}
                    onClick={() => navigate(`/u/${member.id}`)}
                  >
                    <Avatar src={member.avatarUrl} name={member.displayName} size="sm" online={member.online} />
                    <span className="grow truncate small">{member.displayName}</span>
                    <span className="tiny muted">{member.online ? 'online' : 'offline'}</span>
                  </button>
                ))}
            </div>
          </>
        ) : (
          <>
            <div className="section-head">
              <h3>Tez harakatlar</h3>
            </div>
            <div className="stack-sm">
              <button type="button" className="quick-stat" onClick={() => navigate('/chats')}>
                <span className="icon"><MessageSquare size={18} /></span>
                <span className="grow">
                  <strong className="small" style={{ display: 'block' }}>Chatlarga o'tish</strong>
                  <span className="tiny muted">{chats.filter((chat) => chat.unreadCount > 0).length} ta o'qilmagan</span>
                </span>
              </button>
              <button type="button" className="quick-stat" onClick={() => navigate('/feed')}>
                <span className="icon"><Sparkles size={18} /></span>
                <span className="grow">
                  <strong className="small" style={{ display: 'block' }}>Lentani ko'rish</strong>
                  <span className="tiny muted">{posts.length} ta yangi post</span>
                </span>
              </button>
            </div>
            <div className="divider" />
            <div className="panel-title">So'nggi chatlar</div>
            {chats.slice(0, 4).map((chat) => (
              <button type="button" className="member-row" key={chat.id} onClick={() => navigate(`/chats/${chat.id}`)}>
                <Avatar
                  src={chat.peer?.avatarUrl}
                  name={chat.peer?.displayName ?? chat.title ?? 'Chat'}
                  size="sm"
                />
                <span className="grow truncate small">{chat.peer?.displayName ?? chat.title}</span>
                {chat.unreadCount ? <span className="badge">{chat.unreadCount}</span> : null}
              </button>
            ))}
          </>
        )}
        {isDemo ? <DemoCard resetDemo={resetDemo} /> : null}
      </aside>
    );
  }

  if (pathname === '/feed') {
    return (
      <aside className="right-panel" aria-label="Tavsiyalar">
        <div className="section-head">
          <h3>Sizga tavsiya</h3>
          <UsersIcon size={16} className="muted" />
        </div>
        <div className="stack-sm">
          {suggestions.map((candidate) => {
            const following = followMap[candidate.id] ?? false;
            return (
              <div className="suggestion-row" key={candidate.id}>
                <button type="button" onClick={() => navigate(`/u/${candidate.id}`)} aria-label={candidate.displayName}>
                  <Avatar src={candidate.avatarUrl} name={candidate.displayName} size="sm" online={candidate.online} />
                </button>
                <button type="button" className="grow truncate small strong" onClick={() => navigate(`/u/${candidate.id}`)}>
                  {candidate.displayName}
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${following ? 'btn-ghost' : 'btn-primary'}`}
                  onClick={() => {
                    void setFollowing(candidate.id, !following);
                    setFollowMap((current) => ({ ...current, [candidate.id]: !following }));
                  }}
                >
                  {following ? 'Obuna' : 'Obuna bo\'lish'}
                </button>
              </div>
            );
          })}
        </div>
        <div className="divider" />
        <div className="panel-title">Mashhur mavzular</div>
        <div className="row wrap" style={{ gap: 7 }}>
          {['#50gram', '#Toshkent', '#Dizayn', '#Sayohat', '#Reels', '#Fotografiya'].map((tag) => (
            <span className="chip" key={tag}>
              <Hash size={12} /> {tag.replace('#', '')}
            </span>
          ))}
        </div>
        {isDemo ? <DemoCard resetDemo={resetDemo} /> : null}
      </aside>
    );
  }

  if (pathname === '/reels') {
    return (
      <aside className="right-panel" aria-label="Reels ma'lumotlari">
        <div className="section-head">
          <h3>Trend reels</h3>
          <Flame size={16} style={{ color: 'var(--danger)' }} />
        </div>
        <div className="stack-sm">
          {reels.slice(0, 5).map((reel, index) => (
            <div className="trend-item" key={reel.id}>
              <b>{String(index + 1).padStart(2, '0')}</b>
              <span className="grow truncate">{reel.caption}</span>
              <span className="tiny muted">{formatCompactNumber(reel.viewsCount)}</span>
            </div>
          ))}
        </div>
        <div className="divider" />
        <div className="card card-pad">
          <div className="panel-title">Nasos qilish</div>
          <p className="small muted">Yuqoriga/pastga o'tish uchun o'q tugmalari yoki g'ildirakdan foydalaning. Ovozni ochish uchun pastki tugmani bosing.</p>
        </div>
        {isDemo ? <DemoCard resetDemo={resetDemo} /> : null}
      </aside>
    );
  }

  if (pathname === '/notifications') {
    const unread = notifications.filter((notification) => !notification.isRead).length;
    return (
      <aside className="right-panel" aria-label="Bildirishnoma statistikasi">
        <div className="section-head">
          <h3>Xulosa</h3>
          <Bell size={16} className="muted" />
        </div>
        <div className="card card-pad stack">
          <div className="quick-stat">
            <span className="icon"><Bell size={18} /></span>
            <span>
              <strong style={{ display: 'block' }}>{unread}</strong>
              <span className="tiny muted">o'qilmagan</span>
            </span>
          </div>
          <button type="button" className="btn btn-primary btn-block" onClick={() => void markNotificationsRead()} disabled={!unread}>
            Hammasini o'qilgan deb belgilash
          </button>
        </div>
        {isDemo ? <DemoCard resetDemo={resetDemo} /> : null}
      </aside>
    );
  }

  return (
    <aside className="right-panel" aria-label="Profil ma'lumotlari">
      <div className="section-head">
        <h3>{user ? firstWord(user.displayName) : 'Profil'} haqida</h3>
        <IconButton label="Hikoyalar" onClick={() => navigate('/stories')}>
          <Sparkles size={16} />
        </IconButton>
      </div>
      <div className="card card-pad stack">
        <p className="small muted">{user?.bio ?? 'O\'zingiz haqingizda qisqa matn qo\'shing.'}</p>
        <div className="row wrap" style={{ gap: 16 }}>
          <span><strong>{posts.filter((post) => post.userId === user?.id).length}</strong> <span className="tiny muted">post</span></span>
          <span><strong>{chats.length}</strong> <span className="tiny muted">chat</span></span>
          <span><strong>{formatCompactNumber(reels.reduce((sum, reel) => sum + reel.viewsCount, 0))}</strong> <span className="tiny muted">ko'rish</span></span>
        </div>
      </div>
      {isDemo ? <DemoCard resetDemo={resetDemo} /> : null}
    </aside>
  );
}

function DemoCard({ resetDemo }: { resetDemo: () => Promise<void> }) {
  return (
    <div className="card card-pad stack" style={{ marginTop: 24 }}>
      <div className="panel-title">Demo rejimi</div>
      <p className="small muted">Barcha o'zgarishlar brauzeringizda saqlanadi. Boshqa oynada ham sinab ko'rishingiz mumkin.</p>
      <button type="button" className="btn btn-sm" onClick={() => void resetDemo()}>
        <RotateCcw size={14} /> Ma'lumotlarni tiklash
      </button>
    </div>
  );
}
