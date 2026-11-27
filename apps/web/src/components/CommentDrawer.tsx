import { useEffect, useState, type FormEvent } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import type { Comment, ID } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { formatRelativeTime } from '@/lib/format';
import { Avatar, EmptyState, Modal, Spinner } from './common';

interface CommentDrawerProps {
  open: boolean;
  onClose: () => void;
  entityId: ID | null;
  kind: 'post' | 'reel';
  title?: string;
}

export function CommentDrawer({ open, onClose, entityId, kind, title }: CommentDrawerProps) {
  const { user, users, loadComments, loadReelComments, addComment, addReelComment } = useApp();
  const [comments, setComments] = useState<Comment[]>([]);
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open || !entityId) return;
    let cancelled = false;
    setLoading(true);
    const loader = kind === 'post' ? loadComments : loadReelComments;
    void loader(entityId)
      .then((items) => {
        if (!cancelled) setComments(items);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Loaders come from context and change identity on every render; fetch only when the target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entityId, kind]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!entityId || !body.trim() || sending) return;
    setSending(true);
    try {
      const comment =
        kind === 'post'
          ? await addComment(entityId, body.trim())
          : await addReelComment(entityId, body.trim());
      setComments((current) => [...current, comment]);
      setBody('');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={title ?? 'Izohlar'} description={`${comments.length} ta izoh`}>
      <div className="comment-drawer-body">
        <div className="comment-list">
          {loading ? (
            <Spinner label="Izohlar yuklanmoqda" />
          ) : comments.length ? (
            comments.map((comment) => {
              const author = comment.user ?? users[comment.userId];
              return (
                <div className="comment-item" key={comment.id}>
                  <Avatar src={author?.avatarUrl} name={author?.displayName ?? 'Foydalanuvchi'} size="sm" />
                  <div className="comment-bubble">
                    <strong>{author?.displayName ?? 'Foydalanuvchi'}</strong>
                    {comment.body}
                    <div className="tiny muted" style={{ marginTop: 4 }}>
                      {formatRelativeTime(comment.createdAt)}
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <EmptyState
              icon={<MessageCircle size={26} />}
              title="Hali izoh yo'q"
              description="Birinchi bo'lib izoh qoldiring."
            />
          )}
        </div>

        <form className="comment-form" onSubmit={submit}>
          <Avatar src={user?.avatarUrl} name={user?.displayName ?? 'Men'} size="sm" />
          <input
            className="input"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Izoh yozing..."
            aria-label="Izoh matni"
            maxLength={500}
          />
          <button type="submit" className="send-btn" disabled={!body.trim() || sending} aria-label="Izoh yuborish">
            <Send size={16} />
          </button>
        </form>
      </div>
    </Modal>
  );
}
