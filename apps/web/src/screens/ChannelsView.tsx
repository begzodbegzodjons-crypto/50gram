import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Megaphone, Plus, Radio } from 'lucide-react';
import type { LiveRoom, LiveStreamDto } from '@50gram/shared';
import { featureBus } from '@/core/event-bus';
import { LiveRoomCard } from '@/features/live';
import { api } from '@/lib/api';
import { engine, live } from '@/runtime';
import { useApp } from '@/store/AppContext';

export function ChannelsView() {
  const navigate = useNavigate();
  const { user, chats, createChat, toast } = useApp();
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [streams, setStreams] = useState<LiveStreamDto[]>([]);
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const channels = chats.filter((chat) => chat.type === 'channel');

  useEffect(() => {
    let active = true;
    const loadLocal = () => {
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
    void api.live
      .list()
      .then((result) => {
        if (active) setStreams(result.streams);
      })
      .catch(() => {
        if (active) setStreams([]);
      });
    const unsubscribe = featureBus.on('p2p:ready', loadLocal);
    loadLocal();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const backendRooms: LiveRoom[] = streams.map((stream) => ({
    id: stream.id,
    title: stream.title || stream.category || 'Jonli efir',
    channelId: stream.conversationId ?? stream.id,
    hostId: stream.hostId,
    hostName: stream.host?.displayName || stream.host?.username || 'Boshlovchi',
    createdAt: stream.createdAt,
    guestIds: stream.guests.map((guest) => guest.userId),
    viewerCount: stream.viewerCount,
    live: stream.isActive,
  }));
  const allRooms = [...backendRooms, ...rooms].filter(
    (room, index, list) => list.findIndex((item) => item.id === room.id) === index,
  );

  const create = async () => {
    if (!title.trim() || !user) return;
    setCreating(true);
    try {
      const created = await api.live.create({ title: title.trim(), category: 'Suhbat' });
      await live.createRoom({
        id: created.stream.id,
        title: title.trim(),
        channelId: created.stream.id ? `stream-${created.stream.id}` : `channel-${user.id}`,
        withCamera: true,
        withMic: true,
      });
      setStreams((current) => [
        {
          id: created.stream.id,
          hostId: user.id,
          conversationId: null,
          title: title.trim(),
          category: 'Suhbat',
          coverUrl: '',
          isActive: true,
          viewerCount: 1,
          likesCount: 0,
          joined: true,
          guests: [],
          comments: [],
          blockedIds: [],
          createdAt: new Date().toISOString(),
          host: user,
          channel: null,
        },
        ...current,
      ]);
      setTitle('');
      toast('Kanal ochildi va efir boshlandi', 'success');
      navigate('/live');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Kanal ochilmadi', 'error');
    } finally {
      setCreating(false);
    }
  };

  const join = async (room: LiveRoom) => {
    const stream = streams.find((item) => item.id === room.id);
    if (stream) {
      await api.live.action(stream.id, 'join_viewer');
      // Serverdagi efir ma'lumotini hint sifatida beramiz: boshqa qurilmada
      // mahalliy `live-room` yozuvi bo'lmaydi, lekin signaling kanali bir xil.
      await live.joinRoom(stream.id, 'viewer', room);
      navigate(`/live?stream=${encodeURIComponent(stream.id)}`);
      return;
    }
    await live.joinRoom(room.id, 'viewer');
    navigate('/live');
  };

  return (
    <div className="page-container">
      <div className="page-heading">
        <div>
          <h1>Kanallar</h1>
          <p>Kanal oching va jonli efirga mezbonlik qiling</p>
        </div>
        <span className="badge"><Radio size={13} /> {allRooms.length} kanal</span>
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

      {allRooms.length === 0 ? (
        <div className="empty-state">
          <h3>Hali kanal yo'q</h3>
          <p>Birinchi kanalni ochib, jonli efir boshlang.</p>
        </div>
      ) : (
        <div className="live-room-grid">
          {allRooms.map((room) => (
            <LiveRoomCard
              key={room.id}
              room={room}
              onJoin={() => {
                void join(room).catch((error: unknown) => {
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
