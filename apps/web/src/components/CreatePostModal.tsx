import { useState, type ChangeEvent } from 'react';
import { ImagePlus, Loader2, MapPin } from 'lucide-react';
import type { MediaItem } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { MEDIA_LIBRARY } from '@/lib/media';
import { Modal } from './common';

interface CreatePostModalProps {
  open: boolean;
  onClose: () => void;
}

export function CreatePostModal({ open, onClose }: CreatePostModalProps) {
  const { createPost, upload, toast } = useApp();
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const toggle = (item: MediaItem) => {
    setMedia((current) =>
      current.some((m) => m.url === item.url)
        ? current.filter((m) => m.url !== item.url)
        : [...current, { url: item.url, type: item.type }],
    );
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const result = await upload(file);
      setMedia((current) => [
        ...current,
        { url: result.url, type: file.type.startsWith('video') ? 'video' : 'image' },
      ]);
      toast('Fayl yuklandi', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Fayl yuklanmadi', 'error');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  const submit = async () => {
    if (!media.length || saving) return;
    setSaving(true);
    try {
      await createPost({ caption: caption.trim(), media, location: location.trim() || undefined });
      setCaption('');
      setLocation('');
      setMedia([]);
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Post nashr qilinmadi', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Yangi post"
      description="Kontent tanlang va tavsif yozing"
      wide
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Bekor qilish
          </button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={!media.length || saving}>
            {saving ? 'Nashr qilinmoqda...' : 'Nashr qilish'}
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <label className="field-label" htmlFor="post-caption">Tavsif</label>
          <textarea
            id="post-caption"
            className="textarea"
            placeholder="Nima haqida yozmoqchisiz?"
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
            maxLength={1200}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="post-location">Joylashuv (ixtiyoriy)</label>
          <div style={{ position: 'relative' }}>
            <MapPin size={16} style={{ position: 'absolute', left: 13, top: 14, color: 'var(--muted)' }} />
            <input
              id="post-location"
              className="input"
              style={{ paddingLeft: 36 }}
              placeholder="Masalan: Toshkent, O'zbekiston"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <span className="field-label">Media tanlang ({media.length} ta)</span>
          <div className="media-picker">
            {MEDIA_LIBRARY.map((item) => (
              <button
                type="button"
                key={item.url}
                className={media.some((m) => m.url === item.url) ? 'selected' : ''}
                onClick={() => toggle(item)}
                aria-label={item.label}
                aria-pressed={media.some((m) => m.url === item.url)}
              >
                <img src={item.url} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        </div>

        <label className="btn btn-ghost" style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
          <ImagePlus size={16} />
          {uploading ? 'Yuklanmoqda...' : 'Fayldan yuklash'}
          <input type="file" accept="image/*,video/*" className="sr-only" onChange={handleFile} disabled={uploading} />
          {uploading ? <Loader2 size={14} className="spinner" style={{ width: 14, height: 14 }} /> : null}
        </label>
      </div>
    </Modal>
  );
}
