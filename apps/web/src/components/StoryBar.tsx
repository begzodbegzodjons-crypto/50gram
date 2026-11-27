import { Plus } from 'lucide-react';
import type { ID } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { Avatar } from './common';

interface StoryBarProps {
  onOpen: (userId: ID) => void;
  onAdd?: () => void;
}

export function StoryBar({ onOpen, onAdd }: StoryBarProps) {
  const { stories, users, user } = useApp();

  const seen = new Set<ID>();
  const tiles = stories.filter((story) => {
    if (seen.has(story.userId)) return false;
    seen.add(story.userId);
    return true;
  });
  tiles.sort((a, b) => {
    if (a.userId === user?.id) return -1;
    if (b.userId === user?.id) return 1;
    return b.createdAt.localeCompare(a.createdAt);
  });

  return (
    <div className="stories-bar" aria-label="Hikoyalar">
      {onAdd ? (
        <button type="button" className="story-tile" onClick={onAdd} aria-label="Yangi hikoya qo'shish">
          <span className="story-ring" style={{ background: 'var(--border)' }}>
            <span
              style={{
                display: 'grid',
                placeItems: 'center',
                width: '100%',
                height: '100%',
                borderRadius: '50%',
                background: 'var(--bg-elevated)',
                color: 'var(--primary)',
              }}
            >
              <Plus size={24} />
            </span>
          </span>
          <span>Hikoya qo'shish</span>
        </button>
      ) : null}

      {tiles.map((story) => {
        const author = story.user ?? users[story.userId];
        return (
          <button
            type="button"
            className="story-tile"
            key={story.id}
            onClick={() => onOpen(story.userId)}
            aria-label={`${author?.displayName ?? 'Foydalanuvchi'} hikoyasini ko'rish`}
          >
            <span className={`story-ring ${story.viewedByMe ? 'viewed' : ''}`}>
              <Avatar src={author?.avatarUrl} name={author?.displayName ?? 'Foydalanuvchi'} size="xl" />
            </span>
            <span>{author?.displayName?.split(' ')[0] ?? 'Foydalanuvchi'}</span>
          </button>
        );
      })}
    </div>
  );
}
