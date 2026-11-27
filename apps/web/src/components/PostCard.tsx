import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Heart,
  MapPin,
  MessageCircle,
  MoreVertical,
  Send,
  Trash2,
} from 'lucide-react';
import type { Post } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { formatCompactNumber, formatRelativeTime } from '@/lib/format';
import { Avatar, ConfirmDialog, IconButton } from './common';
import { CommentDrawer } from './CommentDrawer';

interface PostCardProps {
  post: Post;
}

export function PostCard({ post }: PostCardProps) {
  const { user, users, togglePostLike, deletePost, toast } = useApp();
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [heart, setHeart] = useState(false);
  const [saved, setSaved] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const author = post.user ?? users[post.userId];
  const isMine = post.userId === user?.id;
  const media = post.media[index] ?? post.media[0];

  const like = () => {
    if (!post.likedByMe) {
      setHeart(true);
      window.setTimeout(() => setHeart(false), 780);
    }
    void togglePostLike(post.id);
  };

  const share = async () => {
    const url = `${window.location.origin}/feed?post=${post.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: '50gram', text: post.caption || '50gram posti', url });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        toast('Havola nusxalandi', 'success');
      } else {
        toast('Ulashish uchun havola: ' + url);
      }
    } catch {
      /* share dialog dismissed */
    }
  };

  return (
    <article className="card post-card">
      <div className="post-head">
        <button type="button" onClick={() => navigate(`/u/${post.userId}`)} aria-label={author?.displayName ?? 'Profil'}>
          <Avatar src={author?.avatarUrl} name={author?.displayName ?? 'Foydalanuvchi'} size="sm" online={author?.online} />
        </button>
        <div className="post-meta">
          <button type="button" className="post-name" onClick={() => navigate(`/u/${post.userId}`)}>
            {author?.displayName ?? 'Foydalanuvchi'}
            {author?.isVerified ? <span style={{ color: 'var(--accent)' }}>✓</span> : null}
          </button>
          <div className="post-time">
            {formatRelativeTime(post.createdAt)}
            {post.location ? ` · ${post.location}` : ''}
          </div>
        </div>
        <div style={{ position: 'relative' }}>
          <IconButton label="Ko'proq" onClick={() => setMenuOpen(!menuOpen)}>
            <MoreVertical size={18} />
          </IconButton>
          {menuOpen ? (
            <div className="popover popover-menu" style={{ right: 0, top: '110%' }}>
              <button type="button" onClick={() => { setMenuOpen(false); void share(); }}><Send size={14} /> Ulashish</button>
              {isMine ? (
                <button type="button" className="danger" onClick={() => { setMenuOpen(false); setDeleteOpen(true); }}>
                  <Trash2 size={14} /> O'chirish
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {media ? (
        <div
          className="post-media"
          onDoubleClick={like}
          aria-label="Post media. Yoqtirish uchun ikki marta bosing."
        >
          {media.type === 'video' ? (
            <video src={media.url} controls playsInline loop muted />
          ) : (
            <img src={media.url} alt={post.caption || 'Post rasmi'} loading="lazy" />
          )}
          {post.media.length > 1 ? (
            <>
              {index > 0 ? (
                <button type="button" className="post-media-nav prev" aria-label="Oldingi rasm" onClick={() => setIndex(index - 1)}>
                  <ChevronLeft size={19} />
                </button>
              ) : null}
              {index < post.media.length - 1 ? (
                <button type="button" className="post-media-nav next" aria-label="Keyingi rasm" onClick={() => setIndex(index + 1)}>
                  <ChevronRight size={19} />
                </button>
              ) : null}
              <div className="post-dots" aria-hidden="true">
                {post.media.map((item, dotIndex) => <i key={item.url} className={dotIndex === index ? 'on' : ''} />)}
              </div>
            </>
          ) : null}
          {heart ? <Heart size={92} fill="currentColor" className="heart-burst" aria-hidden="true" /> : null}
        </div>
      ) : null}

      <div className="post-actions">
        <IconButton label={post.likedByMe ? 'Yoqtirishni olib tashlash' : 'Yoqtirish'} active={post.likedByMe} onClick={like}>
          <Heart size={21} fill={post.likedByMe ? 'currentColor' : 'none'} />
        </IconButton>
        <IconButton label="Izohlar" onClick={() => setCommentsOpen(true)}>
          <MessageCircle size={21} />
        </IconButton>
        <IconButton label="Ulashish" onClick={() => void share()}>
          <Send size={19} />
        </IconButton>
        <span className="grow" />
        <IconButton label={saved ? 'Saqlanganlardan olib tashlash' : 'Saqlash'} active={saved} onClick={() => {
          setSaved(!saved);
          toast(saved ? 'Saqlanganlardan olib tashlandi' : 'Post saqlandi', 'success');
        }}>
          <Bookmark size={20} fill={saved ? 'currentColor' : 'none'} />
        </IconButton>
      </div>

      <div className="post-body">
        <div className="post-likes">{formatCompactNumber(post.likesCount)} ta yoqtirish</div>
        <p className="post-caption">
          <b>{author?.displayName ?? 'Foydalanuvchi'}</b> {post.caption}
        </p>
        {post.commentsCount ? (
          <button type="button" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0, marginTop: 4 }} onClick={() => setCommentsOpen(true)}>
            {post.commentsCount} ta izohni ko'rish
          </button>
        ) : null}
        {post.location ? (
          <div className="row tiny muted" style={{ marginTop: 6 }}><MapPin size={12} /> {post.location}</div>
        ) : null}
      </div>

      <CommentDrawer
        open={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        entityId={post.id}
        kind="post"
      />
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Postni o'chirish?"
        message="Post butunlay o'chiriladi va qayta tiklab bo'lmaydi."
        confirmLabel="O'chirish"
        danger
        onConfirm={() => void deletePost(post.id)}
      />
    </article>
  );
}
