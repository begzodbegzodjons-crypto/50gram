import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ImagePlus, Sparkles } from 'lucide-react';
import type { ID } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { PostCard } from '@/components/PostCard';
import { StoryBar } from '@/components/StoryBar';
import { StoriesViewer } from '@/components/StoriesViewer';
import { CreatePostModal } from '@/components/CreatePostModal';
import { CreateStoryModal } from '@/components/CreateStoryModal';
import { EmptyState, PostSkeleton } from '@/components/common';

export function FeedView() {
  const { posts, stories, loading, user } = useApp();
  const navigate = useNavigate();
  const [viewerUserId, setViewerUserId] = useState<ID | null>(null);
  const [createPostOpen, setCreatePostOpen] = useState(false);
  const [createStoryOpen, setCreateStoryOpen] = useState(false);

  return (
    <div className="feed-page">
      <div className="section-head">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>Assalomu alaykum, {user?.displayName.split(' ')[0] ?? "do'st"} 👋</h2>
          <p className="small muted">Bugun nimalar bo'lyapti?</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreatePostOpen(true)}>
          <ImagePlus size={15} /> Post yaratish
        </button>
      </div>

      <StoryBar onOpen={setViewerUserId} onAdd={() => setCreateStoryOpen(true)} />

      {loading && !posts.length ? (
        <><PostSkeleton /><PostSkeleton /></>
      ) : posts.length ? (
        posts.map((post) => <PostCard post={post} key={post.id} />)
      ) : (
        <EmptyState
          icon={<Sparkles size={26} />}
          title="Lenta hali bo'sh"
          description="Birinchi postni nashr qilib, do'stlaringizga ilhom bering."
          action={<button type="button" className="btn btn-primary" onClick={() => setCreatePostOpen(true)}>Post yaratish</button>}
        />
      )}

      {viewerUserId ? (
        <StoriesViewer stories={stories} initialUserId={viewerUserId} onClose={() => setViewerUserId(null)} />
      ) : null}
      <CreatePostModal open={createPostOpen} onClose={() => setCreatePostOpen(false)} />
      <CreateStoryModal open={createStoryOpen} onClose={() => setCreateStoryOpen(false)} />
      <button type="button" className="btn btn-ghost" onClick={() => navigate('/stories')} style={{ alignSelf: 'center' }}>
        Barcha hikoyalar →
      </button>
    </div>
  );
}
