import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Heart, Send, X } from 'lucide-react';
import type { ID, Story } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { formatRelativeTime } from '@/lib/format';
import { Avatar, IconButton } from './common';

interface StoriesViewerProps {
  stories: Story[];
  initialUserId: ID | null;
  onClose: () => void;
}

export function StoriesViewer({ stories, initialUserId, onClose }: StoriesViewerProps) {
  const { users, markStoryViewed, replyToStory, toast } = useApp();

  const groups = useMemo(() => {
    const map = new Map<ID, Story[]>();
    stories.forEach((story) => {
      const list = map.get(story.userId) ?? [];
      list.push(story);
      map.set(story.userId, list);
    });
    return [...map.entries()].map(([userId, items]) => ({
      userId,
      items: [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    }));
  }, [stories]);

  const startIndex = Math.max(
    0,
    groups.findIndex((group) => group.userId === initialUserId),
  );
  const [groupIndex, setGroupIndex] = useState(startIndex);
  const [storyIndex, setStoryIndex] = useState(0);
  const [reply, setReply] = useState('');
  const [liked, setLiked] = useState(false);

  const group = groups[groupIndex];
  const current = group?.items[storyIndex];

  const advance = useCallback(
    (direction: 1 | -1) => {
      if (!group) {
        onClose();
        return;
      }
      const nextStory = storyIndex + direction;
      if (nextStory >= 0 && nextStory < group.items.length) {
        setStoryIndex(nextStory);
        setLiked(false);
        return;
      }
      const nextGroup = groupIndex + direction;
      if (nextGroup >= 0 && nextGroup < groups.length) {
        setGroupIndex(nextGroup);
        setStoryIndex(direction === 1 ? 0 : groups[nextGroup]!.items.length - 1);
        setLiked(false);
        return;
      }
      onClose();
    },
    [group, groupIndex, groups, onClose, storyIndex],
  );

  useEffect(() => {
    if (!current) {
      onClose();
      return;
    }
    markStoryViewed(current.id);
    const timer = window.setTimeout(() => advance(1), 5000);
    return () => window.clearTimeout(timer);
    // Re-arm only when the actual story changes; context callbacks are recreated on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') advance(1);
      if (event.key === 'ArrowLeft') advance(-1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [advance, onClose]);

  if (!current || !group) return null;
  const author = current.user ?? users[current.userId];
  const displayName = author?.displayName ?? 'Foydalanuvchi';

  const submitReply = async (event: FormEvent) => {
    event.preventDefault();
    if (!reply.trim()) return;
    await replyToStory(current, reply.trim());
    setReply('');
  };

  return createPortal(
    <div className="stories-viewer" role="dialog" aria-modal="true" aria-label={`${displayName} hikoyasi`}>
      <div className="story-viewer-card">
        {current.kind === 'video' ? (
          <video src={current.mediaUrl} autoPlay muted loop playsInline />
        ) : (
          <img src={current.mediaUrl} alt={current.caption ?? `${displayName} hikoyasi`} />
        )}

        <div className="story-progress" aria-hidden="true">
          {group.items.map((item, index) => (
            <i key={item.id}>
              <b
                className={index === storyIndex ? 'active' : ''}
                style={{ transform: index < storyIndex ? 'scaleX(1)' : index > storyIndex ? 'scaleX(0)' : undefined }}
              />
            </i>
          ))}
        </div>

        <div className="story-viewer-head">
          <Avatar src={author?.avatarUrl} name={displayName} size="sm" />
          <div className="grow">
            <div className="small strong">{displayName}</div>
            <div className="tiny">{formatRelativeTime(current.createdAt)}</div>
          </div>
          <IconButton label="Yopish" onClick={onClose} style={{ color: '#fff' }}>
            <X size={19} />
          </IconButton>
        </div>

        <button type="button" className="story-tap-zone left" aria-label="Oldingi hikoya" onClick={() => advance(-1)} />
        <button type="button" className="story-tap-zone right" aria-label="Keyingi hikoya" onClick={() => advance(1)} />

        {current.caption ? <div className="story-caption">{current.caption}</div> : null}

        <form className="story-reply" onSubmit={submitReply}>
          <input
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            placeholder={`${displayName} ga javob yozing...`}
            aria-label="Hikoyaga javob"
            maxLength={300}
          />
          <IconButton
            label="Yoqtirish"
            className={liked ? 'active' : ''}
            style={{ color: liked ? '#f43f5e' : '#fff' }}
            onClick={() => {
              setLiked(!liked);
              toast(liked ? 'Yoqtirish olib tashlandi' : 'Hikoya yoqtirildi ❤️');
            }}
          >
            <Heart size={19} fill={liked ? 'currentColor' : 'none'} />
          </IconButton>
          <button type="submit" className="icon-btn" disabled={!reply.trim()} aria-label="Javob yuborish" style={{ color: '#fff' }}>
            <Send size={18} />
          </button>
        </form>
      </div>
    </div>,
    document.body,
  );
}
