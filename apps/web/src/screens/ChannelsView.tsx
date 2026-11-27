import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Radio } from 'lucide-react';
import type { LiveRoom } from '@50gram/shared';
import { featureBus } from '@/core/event-bus';
import { LiveRoomCard } from '@/features/live';
import { engine, live } from '@/runtime';
import { useApp } from '@/store/AppContext';

export function ChannelsView() {
  const navigate = useNavigate();
  const { user, toast } = useApp();
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let active = true;
    const load = () => {
      void engine.listRecords<LiveRoom>({ type: 'live-room' }).then((records) => {
        if (!active) return;
        const unique = new Map<string, LiveRoom>();
        for (const record of records) {
          const room = record.payload;
          if (room && typeof room.id === 'string') unique.set(room.id, room);
        }
        setRooms([...unique.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      });
    };
    const unsubscribe = featureBus.on('p2p:ready', load);
    load();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const create = async () => {
    if (!title.trim() || !user) return;
    setCreating(true);
    try {
      await live.createRoom({
        title: title.trim(),
        channelId: `channel-${user.id}`,
        withCamera: true,
        withMic: true,
      });
      setTitle('');
      toast('Kanal ochildi va efir boshlandi', 'success');
      navigate('/live');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Kanal ochilmadi', 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="page-container">
      <div className="page-heading">
        <div>
          <h1>Kanallar</h1>
          <p>Kanal oching va jonli efirga mezbonlik qiling</p>
        </div>
        <span className="badge"><Radio size={13} /> {rooms.length} kanal</span>
      </div>

      <div className="card channel-create">
        <input
          className="input"
          placeholder="Kanal nomi, masalan: Dizayn studiyasi"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') void create(); }}
          aria-label="Kanal nomi"
        />
        <button type="button" className="btn btn-primary" onClick={() => void create()} disabled={creating || !title.trim()}>
          <Plus size={16} /> {creating ? 'Ochilmoqda…' : 'Kanal ochish'}
        </button>
      </div>

      {rooms.length === 0 ? (
        <div className="empty-state">
          <h3>Hali kanal yo'q</h3>
          <p>Birinchi kanalni ochib, jonli efir boshlang.</p>
        </div>
      ) : (
        <div className="live-room-grid">
          {rooms.map((room) => (
            <LiveRoomCard
              key={room.id}
              room={room}
              onJoin={() => {
                void live.joinRoom(room.id, 'viewer').then(() => navigate('/live')).catch((error: unknown) => {
                  toast(error instanceof Error ? error.message : "Efirga qo'shilib bo'lmadi", 'error');
                });
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
