import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BadgeCheck, Ban, BellRing, CalendarDays, Heart, MessageSquare, Pencil, UserMinus, UserPlus, Video } from 'lucide-react';
import type { Post, User } from '@50gram/shared';
import { api } from '@/lib/api';
import { useApp } from '@/store/AppContext';
import { formatCompactNumber } from '@/lib/format';
import { MEDIA_LIBRARY } from '@/lib/media';
import { enableCallNotifications, type PushStatus } from '@/lib/push';
import { calls } from '@/runtime';
import { Avatar, EmptyState, Modal, Spinner } from '@/components/common';

export function ProfileView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, users, posts, chats, updateProfile, setFollowing, createChat, toast } = useApp();
  const [other, setOther] = useState<User | null>(null);
  const [following, setFollowingLocal] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [form, setForm] = useState({ displayName: '', username: '', bio: '', avatarUrl: '' });
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState({ followers: 0, following: 0 });
  const [pushStatus, setPushStatus] = useState<PushStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const profile = id ? other ?? users[id] ?? null : user;

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setOther(null);
    void Promise.all([api.users.get(id), api.users.isFollowing(id), api.blocks.get(id)]).then(
      ([loadedUser, isFollow, blockState]) => {
        if (!cancelled) {
          setOther(loadedUser);
          setFollowingLocal(isFollow);
          setBlocked(blockState.blocked);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (!profile?.id) return;
    let cancelled = false;
    void api.users
      .stats(profile.id)
      .then((value) => {
        if (!cancelled) setStats(value);
      })
      .catch(() => {
        if (!cancelled) setStats({ followers: 0, following: 0 });
      });
    return () => {
      cancelled = true;
    };
  }, [profile?.id, following]);

  useEffect(() => {
    if (profile && !id) {
      setForm({
        displayName: profile.displayName,
        username: profile.username,
        bio: profile.bio ?? '',
        avatarUrl: profile.avatarUrl ?? '',
      });
    }
  }, [profile?.id, id]);

  if (!profile) return <Spinner large label="Profil yuklanmoqda" />;

  const isMine = !id || profile.id === user?.id;
  const myPosts = posts.filter((post) => post.userId === profile.id);
  const { followers, following: followingCount } = stats;

  const saveProfile = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await updateProfile({
        displayName: form.displayName.trim() || profile.displayName,
        username: form.username.trim().replace(/^@/, '') || profile.username,
        bio: form.bio.trim(),
        avatarUrl: form.avatarUrl || null,
      });
      setEditOpen(false);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Profil saqlanmadi', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleFollow = async () => {
    if (busy) return;
    setBusy(true);
    setFollowingLocal(!following);
    await setFollowing(profile.id, !following);
    setBusy(false);
  };

  const openChat = async () => {
    try {
      const existing = chats.find((chat) => chat.type === 'direct' && chat.peer?.id === profile.id);
      const chat = existing ?? (await createChat({ type: 'direct', memberIds: [profile.id] }));
      navigate(`/chats/${chat.id}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Chat ochilmadi', 'error');
    }
  };

  const startVideoCall = async () => {
    if (!profile || blocked) return;
    try {
      await calls.startCall(profile.id, 'video');
    } catch (error) {
      toast(error instanceof Error ? error.message : "Qo'ng'iroq boshlanmadi", 'error');
    }
  };

  const toggleBlock = async () => {
    if (!profile || busy) return;
    setBusy(true);
    try {
      const result = await api.blocks.set(profile.id, !blocked);
      setBlocked(result.blocked);
      toast(result.blocked ? 'Foydalanuvchi bloklandi' : 'Foydalanuvchi blokdan chiqarildi');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Bloklash amalga oshmadi', 'error');
    } finally {
      setBusy(false);
    }
  };

  const turnOnCallAlerts = async () => {
    setPushBusy(true);
    try {
      const status = await enableCallNotifications();
      setPushStatus(status);
      const messages: Record<PushStatus, string> = {
        enabled: 'Xabar va qo‘ng‘iroq bildirishnomalari yoqildi',
        unsupported: 'Bu brauzer bildirishnomalarni qo‘llab-quvvatlamaydi',
        denied: 'Bildirishnomalarga ruxsat berilmadi',
        unconfigured: 'Push xizmati hali sozlanmagan',
        failed: 'Obuna yaratilmadi, qayta urinib ko‘ring',
      };
      toast(messages[status], status === 'enabled' ? 'success' : 'error');
    } catch (error) {
      setPushStatus('failed');
      toast(error instanceof Error ? error.message : 'Bildirishnoma yoqilmadi', 'error');
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <div className="profile-page">
      <div className="profile-cover" />

      <div className="profile-head">
        <Avatar src={profile.avatarUrl} name={profile.displayName} size="xxl" online={profile.online} />
        <div className="profile-actions">
          {isMine ? (
            <>
              <button type="button" className="btn btn-primary" onClick={() => setEditOpen(true)}>
                <Pencil size={15} /> Profilni tahrirlash
              </button>
              <button type="button" className="btn" onClick={() => void turnOnCallAlerts()} disabled={pushBusy}>
                <BellRing size={15} />
                {pushStatus === 'enabled' ? 'Bildirishnomalar yoqilgan' : 'Xabar va qo‘ng‘iroq bildirishnomasi'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`btn ${following ? '' : 'btn-primary'}`}
                onClick={() => void toggleFollow()}
                disabled={busy}
              >
                {following ? <UserMinus size={15} /> : <UserPlus size={15} />}
                {following ? 'Obunadan chiqish' : 'Obuna bo\'lish'}
              </button>
              <button type="button" className="btn" onClick={() => void openChat()} disabled={blocked}>
                <MessageSquare size={15} /> Xabar
              </button>
              <button type="button" className="btn" onClick={() => void startVideoCall()} disabled={blocked}>
                <Video size={15} /> Video qo‘ng‘iroq
              </button>
              <button type="button" className="btn" onClick={() => void toggleBlock()} disabled={busy}>
                <Ban size={15} /> {blocked ? 'Blokdan chiqarish' : 'Bloklash'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="profile-info">
        <div className="profile-name">
          {profile.displayName}
          {profile.isVerified ? <BadgeCheck size={19} style={{ color: 'var(--accent)' }} /> : null}
        </div>
        <div className="muted small">@{profile.username}</div>
        {profile.bio ? <p className="small" style={{ marginTop: 10, maxWidth: 480 }}>{profile.bio}</p> : null}
        <div className="row tiny muted" style={{ marginTop: 10 }}>
          <CalendarDays size={13} />
          {new Date(profile.createdAt).toLocaleDateString('uz-UZ', { month: 'long', year: 'numeric' })} dan beri
        </div>

        <div className="profile-stats">
          <button type="button" onClick={() => toast(`${myPosts.length} ta post`)}>
            <strong>{myPosts.length}</strong><span>postlar</span>
          </button>
          <button type="button" onClick={() => toast(`${formatCompactNumber(followers)} ta obunachi`)}>
            <strong>{formatCompactNumber(followers)}</strong><span>obunachilar</span>
          </button>
          <button type="button" onClick={() => toast(`${formatCompactNumber(followingCount)} ta obuna`)}>
            <strong>{formatCompactNumber(followingCount)}</strong><span>obunalar</span>
          </button>
        </div>
      </div>

      <div className="section-head">
        <h3>Postlar</h3>
        <span className="small muted">{myPosts.length} ta</span>
      </div>

      {myPosts.length ? (
        <div className="posts-grid">
          {myPosts.map((post) => (
            <button type="button" key={post.id} onClick={() => setSelectedPost(post)} aria-label="Postni ko'rish">
              {post.media[0]?.type === 'video' ? (
                <video src={post.media[0].url} muted playsInline />
              ) : (
                <img src={post.media[0]?.url} alt={post.caption} loading="lazy" />
              )}
              <span className="grid-overlay">
                <span className="row"><Heart size={16} fill="currentColor" /> {formatCompactNumber(post.likesCount)}</span>
                <span className="row"><MessageSquare size={16} /> {post.commentsCount}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <EmptyState icon={<Heart size={26} />} title="Post yo'q" description="Hali hech qanday post nashr qilinmagan." />
      )}

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Profilni tahrirlash"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setEditOpen(false)}>Bekor qilish</button>
            <button type="button" className="btn btn-primary" onClick={() => void saveProfile()} disabled={saving}>
              Saqlash
            </button>
          </>
        }
      >
        <div className="stack">
          <div className="field">
            <label className="field-label" htmlFor="edit-name">Ism</label>
            <input id="edit-name" className="input" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="edit-username">Foydalanuvchi nomi</label>
            <input id="edit-username" className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="edit-bio">Bio</label>
            <textarea id="edit-bio" className="textarea" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} maxLength={240} />
          </div>
          <div className="field">
            <span className="field-label">Avatar tanlang</span>
            <div className="media-picker">
              <button
                type="button"
                className={!form.avatarUrl ? 'selected' : ''}
                onClick={() => setForm({ ...form, avatarUrl: '' })}
                aria-label="Oddiy avatar"
              >
                <Avatar name={profile.displayName} size="xl" />
              </button>
              {MEDIA_LIBRARY.slice(8, 12).map((item) => (
                <button
                  type="button"
                  key={item.url}
                  className={form.avatarUrl === item.url ? 'selected' : ''}
                  onClick={() => setForm({ ...form, avatarUrl: item.url })}
                  aria-label={item.label}
                >
                  <img src={item.url} alt="" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      <Modal open={selectedPost !== null} onClose={() => setSelectedPost(null)} title="Post" wide>
        {selectedPost ? (
          <div className="stack">
            {selectedPost.media.map((item) =>
              item.type === 'video' ? (
                <video key={item.url} src={item.url} controls muted loop style={{ borderRadius: 14, maxHeight: 420, width: '100%', objectFit: 'cover' }} />
              ) : (
                <img key={item.url} src={item.url} alt={selectedPost.caption} style={{ borderRadius: 14, maxHeight: 420, width: '100%', objectFit: 'cover' }} />
              ),
            )}
            <p className="small">{selectedPost.caption}</p>
            <div className="row muted tiny"><Heart size={13} /> {formatCompactNumber(selectedPost.likesCount)} <MessageSquare size={13} /> {selectedPost.commentsCount}</div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
