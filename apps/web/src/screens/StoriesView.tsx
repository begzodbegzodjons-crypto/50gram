import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Images, Plus } from 'lucide-react';
import type { ID } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { formatRelativeTime } from '@/lib/format';
import { StoriesViewer } from '@/components/StoriesViewer';
import { CreateStoryModal } from '@/components/CreateStoryModal';
import { Avatar, EmptyState, Spinner } from '@/components/common';

export function StoriesView() {
  const { stories, users, loading, user } = useApp();
  const navigate = useNavigate();
  const [viewerUserId, setViewerUserId] = useState<ID | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const groups = useMemo(() => {
    const map = new Map<ID, typeof stories>();
    stories.forEach((story) => {
      const list = map.get(story.userId) ?? [];
      list.push(story);
      map.set(story.userId, list);
    });
    return [...map.entries()].map(([userId, items]) => ({
      userId,
      items: items.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      latest: items[items.length - 1]!,
      author: items[0]!.user ?? users[userId],
    }));
  }, [stories, users]);

  if (loading && !stories.length) return <Spinner large label="Hikoyalar yuklanmoqda" />;

  return (
    <div className="feed-page">
      <div className="section-head">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>Hikoyalar</h2>
          <p className="small muted">Har bir hikoya 24 soatdan keyin yo'qoladi</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
          <Plus size={15} /> Hikoya qo'shish
        </button>
      </div>

      {groups.length ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))',
            gap: 14,
          }}
        >
          {groups.map((group) => (
            <div
              className="card"
              key={group.userId}
              role="button"
              tabIndex={0}
              onClick={() => setViewerUserId(group.userId)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setViewerUserId(group.userId);
                }
              }}
              aria-label={`${group.author?.displayName ?? 'Foydalanuvchi'} hikoyalarini ko'rish`}
              style={{ overflow: 'hidden', textAlign: 'left', padding: 0, transition: 'transform var(--t)' }}
            >
              <div style={{ position: 'relative', aspectRatio: '3 / 4' }}>
                {group.latest.kind === 'video' ? (
                  <video src={group.latest.mediaUrl} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <img src={group.latest.mediaUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} loading="lazy" />
                )}
                <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, transparent 45%, rgba(3,6,14,.85))' }} />
                <div style={{ position: 'absolute', left: 10, bottom: 10, right: 10, display: 'flex', alignItems: 'center', gap: 8, color: '#fff' }}>
                  <Avatar src={group.author?.avatarUrl} name={group.author?.displayName ?? 'Foydalanuvchi'} size="xs" />
                  <span className="small strong truncate">
                    {group.userId === user?.id ? 'Sizning hikoyangiz' : group.author?.displayName ?? 'Foydalanuvchi'}
                  </span>
                </div>
                <span className="badge" style={{ position: 'absolute', top: 10, right: 10 }}>{group.items.length}</span>
              </div>
              <div style={{ padding: '10px 12px' }}>
                <span className="tiny muted">{formatRelativeTime(group.latest.createdAt)}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ marginLeft: 'auto' }}
                  onClick={(event) => { event.stopPropagation(); navigate(`/u/${group.userId}`); }}
                >
                  Profil
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Images size={27} />}
          title="Faol hikoya yo'q"
          description="Birinchi hikoyani qo'shib, do'stlaringizga ko'rsating."
          action={<button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>Hikoya qo'shish</button>}
        />
      )}

      {viewerUserId ? (
        <StoriesViewer stories={stories} initialUserId={viewerUserId} onClose={() => setViewerUserId(null)} />
      ) : null}
      <CreateStoryModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
