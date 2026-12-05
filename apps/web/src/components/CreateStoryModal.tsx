import { useState } from 'react';
import { Video } from 'lucide-react';
import type { MediaKind } from '@50gram/shared';
import { useApp } from '@/store/AppContext';
import { MEDIA_LIBRARY, SAMPLE_VIDEOS } from '@/lib/media';
import { Modal } from './common';

interface CreateStoryModalProps {
  open: boolean;
  onClose: () => void;
}

export function CreateStoryModal({ open, onClose }: CreateStoryModalProps) {
  const { createStory, toast } = useApp();
  const [mediaUrl, setMediaUrl] = useState<string>(MEDIA_LIBRARY[0]!.url);
  const [kind, setKind] = useState<MediaKind>('image');
  const [caption, setCaption] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!mediaUrl || saving) return;
    setSaving(true);
    try {
      await createStory({ mediaUrl, kind, caption: caption.trim() || undefined });
      setCaption('');
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Hikoya qo\'shilmadi', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Yangi hikoya"
      description="24 soat davomida ko'rinadi"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Bekor qilish</button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={saving}>
            {saving ? 'Qo\'shilmoqda...' : 'Hikoyani qo\'shish'}
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className={`chip ${kind === 'image' ? 'active' : ''}`} onClick={() => { setKind('image'); setMediaUrl(MEDIA_LIBRARY[0]!.url); }}>
            Rasm
          </button>
          <button type="button" className={`chip ${kind === 'video' ? 'active' : ''}`} onClick={() => { setKind('video'); setMediaUrl(SAMPLE_VIDEOS[0]!); }}>
            <Video size={13} /> Video
          </button>
        </div>

        {kind === 'image' ? (
          <div className="media-picker">
            {MEDIA_LIBRARY.slice(0, 8).map((item) => (
              <button
                type="button"
                key={item.url}
                className={mediaUrl === item.url ? 'selected' : ''}
                onClick={() => setMediaUrl(item.url)}
                aria-label={item.label}
              >
                <img src={item.url} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        ) : (
          <div className="stack-sm">
            {SAMPLE_VIDEOS.slice(0, 3).map((url) => (
              <button
                type="button"
                className={`chip ${mediaUrl === url ? 'active' : ''}`}
                key={url}
                onClick={() => setMediaUrl(url)}
                style={{ justifyContent: 'flex-start' }}
              >
                <Video size={13} /> Video {SAMPLE_VIDEOS.indexOf(url) + 1}
              </button>
            ))}
          </div>
        )}

        <div className="field">
          <label className="field-label" htmlFor="story-caption">Matn (ixtiyoriy)</label>
          <input
            id="story-caption"
            className="input"
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
            placeholder="Hikoyangizga qisqa izoh..."
            maxLength={180}
          />
        </div>
      </div>
    </Modal>
  );
}
