import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellOff, Heart, MessageCircle, AtSign, UserPlus } from 'lucide-react';
import type { AppNotification } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { formatDateLabel, formatRelativeTime } from '@/lib/format';
import { Avatar, EmptyState, IconButton, Spinner } from '@/components/common';

function iconFor(type: AppNotification['type']) {
  if (type === 'like' || type === 'reel_like') return <Heart size={15} />;
  if (type === 'comment') return <MessageCircle size={15} />;
  if (type === 'follow') return <UserPlus size={15} />;
  if (type === 'mention') return <AtSign size={15} />;
  return <Bell size={15} />;
}

export function NotificationsView() {
  const { notifications, users, loading, markNotificationsRead } = useApp();
  const navigate = useNavigate();
  const unread = notifications.filter((notification) => !notification.isRead).length;

  const groups = useMemo(() => {
    const buckets: Record<string, AppNotification[]> = { Bugun: [], Kecha: [], Eski: [] };
    notifications.forEach((notification) => {
      const key = formatDateLabel(notification.createdAt);
      const bucket = key === 'Bugun' || key === 'Kecha' ? key : 'Eski';
      buckets[bucket]!.push(notification);
    });
    return Object.entries(buckets).filter(([, items]) => items.length);
  }, [notifications]);

  const open = (notification: AppNotification) => {
    if (!notification.isRead) void markNotificationsRead([notification.id]);
    if (notification.type === 'message' && notification.entityId) navigate(`/chats/${notification.entityId}`);
    else if (notification.type === 'follow') navigate(`/u/${notification.actorId}`);
    else if (notification.type === 'reel_like') navigate('/reels');
    else navigate('/feed');
  };

  if (loading && !notifications.length) return <Spinner large label="Bildirishnomalar yuklanmoqda" />;

  return (
    <div className="notifications-page">
      <div className="section-head">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>Bildirishnomalar</h2>
          <p className="small muted">{unread ? `${unread} ta o'qilmagan` : "Hammasi o'qilgan"}</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void markNotificationsRead()} disabled={!unread}>
          Hammasini o'qilgan deb belgilash
        </button>
      </div>

      {groups.length ? (
        groups.map(([label, items]) => (
          <section className="card" key={label} style={{ padding: 8 }}>
            <div className="list-section-label">{label}</div>
            {items.map((notification) => {
              const actor = notification.actor ?? users[notification.actorId];
              return (
                <button
                  type="button"
                  className={`notification-item ${notification.isRead ? '' : 'unread'}`}
                  key={notification.id}
                  onClick={() => open(notification)}
                >
                  <div style={{ position: 'relative' }}>
                    <Avatar src={actor?.avatarUrl} name={actor?.displayName ?? 'Foydalanuvchi'} size="sm" />
                    <span className={`notif-icon ${notification.type === 'like' || notification.type === 'reel_like' ? 'like' : notification.type === 'follow' ? 'follow' : notification.type === 'comment' ? 'comment' : ''}`}
                      style={{ position: 'absolute', right: -7, bottom: -7, width: 20, height: 20, borderRadius: 7 }}>
                      {iconFor(notification.type)}
                    </span>
                  </div>
                  <span className="grow" style={{ textAlign: 'left' }}>
                    <span className="small" style={{ display: 'block' }}>{notification.body}</span>
                    <span className="tiny muted">{formatRelativeTime(notification.createdAt)}</span>
                  </span>
                  {notification.isRead ? null : <span className="badge" aria-label="O'qilmagan" />}
                </button>
              );
            })}
          </section>
        ))
      ) : (
        <EmptyState
          icon={<BellOff size={27} />}
          title="Bildirishnoma yo'q"
          description="Yangi lar sizga xabar berganda bu yerda paydo bo'ladi."
          action={<IconButton label="Lentaga o'tish" onClick={() => navigate('/feed')}><Bell size={18} /></IconButton>}
        />
      )}
    </div>
  );
}
