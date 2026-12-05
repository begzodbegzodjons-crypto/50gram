import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Hash, Mic, PhoneOff, Play, Radio, Send, UserPlus, Users, Video } from 'lucide-react';
import type { ID, LiveFeature, LiveRoom, LiveState, P2PEngine, PeerInfo } from '@50gram/shared';
import { api } from '@/lib/api';
import { LiveGuestPanel } from './LiveGuestPanel';

export interface LiveStudioViewProps {
  feature: LiveFeature;
  engine: P2PEngine;
  title?: string;
  channelId?: string | null;
  /** Serverdagi efir id'si — sahifa yangilanganda ham efirga qayta ulanadi. */
  streamId?: string | null;
  className?: string;
}

const panelStyle: CSSProperties = {
  background: 'linear-gradient(145deg, rgba(30, 41, 59, 0.74), rgba(15, 23, 42, 0.58))',
  backdropFilter: 'blur(22px)',
  border: '1px solid rgba(148, 163, 184, 0.18)',
  boxShadow: '0 22px 60px rgba(2, 6, 23, 0.42)',
  borderRadius: 22,
  color: '#e2e8f0',
};

const chipStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '6px 11px',
  borderRadius: 999,
  background: 'rgba(148, 163, 184, 0.12)',
  border: '1px solid rgba(148, 163, 184, 0.16)',
  fontSize: 12,
  fontWeight: 600,
};

const buttonBase: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  borderRadius: 12,
  padding: '10px 15px',
  border: '1px solid rgba(148, 163, 184, 0.2)',
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
  color: '#f8fafc',
};

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });
}

interface VideoTileProps {
  stream: MediaStream | null;
  label: string;
  local?: boolean;
}

function VideoTile({ stream, label, local = false }: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.srcObject = stream;
  }, [stream]);

  return (
    <div
      style={{
        position: 'relative',
        minHeight: 210,
        borderRadius: 18,
        overflow: 'hidden',
        background: local
          ? 'radial-gradient(circle at 30% 20%, rgba(56, 189, 248, 0.26), rgba(15, 23, 42, 0.95))'
          : 'radial-gradient(circle at 70% 20%, rgba(168, 85, 247, 0.24), rgba(15, 23, 42, 0.95))',
        border: '1px solid rgba(148, 163, 184, 0.16)',
      }}
    >
      {stream ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={local}
          style={{ width: '100%', height: '100%', minHeight: 210, objectFit: 'cover', display: 'block' }}
        />
      ) : (
        <div style={{ display: 'grid', placeItems: 'center', minHeight: 210 }}>
          {local ? <Video size={34} strokeWidth={1.5} /> : <Users size={34} strokeWidth={1.5} />}
        </div>
      )}
      <span
        style={{
          position: 'absolute',
          left: 12,
          bottom: 12,
          padding: '5px 10px',
          borderRadius: 999,
          background: 'rgba(2, 6, 23, 0.62)',
          backdropFilter: 'blur(10px)',
          fontSize: 12,
          fontWeight: 600,
        }}
      >
        {label}
      </span>
    </div>
  );
}

function toLiveRoom(stream: {
  id: string;
  hostId: string;
  conversationId: string | null;
  title: string;
  host?: { displayName?: string; username?: string } | null;
  createdAt: string;
  guests: Array<{ userId: string }>;
  viewerCount: number;
  isActive: boolean;
}): LiveRoom {
  return {
    id: stream.id,
    title: stream.title || 'Jonli efir',
    channelId: stream.conversationId,
    hostId: stream.hostId,
    hostName: stream.host?.displayName || stream.host?.username || 'Boshlovchi',
    createdAt: stream.createdAt,
    guestIds: stream.guests.map((guest) => guest.userId),
    viewerCount: stream.viewerCount,
    live: stream.isActive,
  };
}

export function LiveStudioView({ feature, engine, title, channelId, streamId, className = '' }: LiveStudioViewProps) {
  const [state, setState] = useState<LiveState>(() => feature.getState());
  const [peers, setPeers] = useState<PeerInfo[]>(() => engine.peers());
  const [streamTitle, setStreamTitle] = useState(title ?? 'Jonli efir');
  const [withCamera, setWithCamera] = useState(true);
  const [withMic, setWithMic] = useState(true);
  const [chatText, setChatText] = useState('');
  const [busy, setBusy] = useState(false);
  const [camOn, setCamOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const joinAttempted = useRef(false);

  useEffect(() => feature.onState(setState), [feature]);
  useEffect(() => {
    const tracks = state.localStream?.getTracks() ?? [];
    const video = tracks.find((track) => track.kind === 'video');
    const audio = tracks.find((track) => track.kind === 'audio');
    setCamOn(Boolean(video?.enabled));
    setMicOn(Boolean(audio?.enabled));
  }, [state.localStream]);
  useEffect(() => {
    setPeers(engine.peers());
    return engine.onPeers(setPeers);
  }, [engine]);

  useEffect(() => {
    if (!streamId || joinAttempted.current) return;
    const current = feature.getState();
    if (current.room?.id === streamId && (current.status === 'live' || current.status === 'connecting')) return;
    joinAttempted.current = true;
    let active = true;
    void api.live
      .list()
      .then(async (result) => {
        if (!active) return;
        const stream = result.streams.find((item) => item.id === streamId);
        if (!stream || !stream.isActive) return;
        await api.live.action(stream.id, 'join_viewer');
        await feature.joinRoom(stream.id, 'viewer', toLiveRoom(stream));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [engine, feature, streamId]);

  const room = state.room;
  const isActive = state.status === 'live' || state.status === 'connecting';
  const statusLabel =
    state.status === 'live'
      ? 'Jonli'
      : state.status === 'connecting'
        ? 'Ulanmoqda'
        : state.status === 'ended'
          ? 'Tugagan'
          : 'Tayyor';
  const statusColor = state.status === 'live' ? '#f43f5e' : state.status === 'connecting' ? '#f59e0b' : '#64748b';

  const startStream = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      await feature.createRoom({
        title: streamTitle,
        channelId: channelId ?? undefined,
        withCamera,
        withMic,
      });
    } catch {
      /* xato holati feature tomonidan e'lon qilinadi */
    } finally {
      setBusy(false);
    }
  };

  const submitChat = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = chatText.trim();
    if (!text) return;
    setChatText('');
    void feature.sendChat(text).catch(() => undefined);
  };

  const invite = async (peerId: ID): Promise<void> => {
    await feature.inviteGuest(peerId);
  };

  const toggleTrack = (kind: 'video' | 'audio'): void => {
    const tracks = state.localStream?.getTracks().filter((track) => track.kind === kind) ?? [];
    if (!tracks.length) return;
    const next = !tracks.every((track) => track.enabled);
    for (const track of tracks) track.enabled = next;
    if (kind === 'video') setCamOn(next);
    else setMicOn(next);
  };

  const isHost = Boolean(room && room.hostId === engine.self().userId);
  const leave = async (): Promise<void> => {
    if (room && isHost) {
      // Serverdagi efir ham yopilmasa, ro'yxatda "zombie" faol efir qolib ketadi.
      await api.live.action(room.id, 'end').catch(() => undefined);
    }
    feature.leaveRoom();
  };

  return (
    <section className={`live-studio ${className}`.trim()} style={{ ...panelStyle, padding: 20, display: 'grid', gap: 18 }}>
      <header className="live-studio-head" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <span style={{ ...chipStyle, color: statusColor, background: `${statusColor}22` }}>
          <Radio size={14} /> {statusLabel}
        </span>
        <strong style={{ fontSize: 17, letterSpacing: '-0.01em' }}>{room?.title ?? streamTitle}</strong>
        {room?.channelId ? (
          <span style={chipStyle}>
            <Hash size={13} /> Kanal
          </span>
        ) : null}
        <span style={chipStyle}>
          <Users size={13} /> {room?.viewerCount ?? 0} tomoshabin
        </span>
        <span style={chipStyle}>
          <UserPlus size={13} /> {room?.guestIds.length ?? 0} mehmon
        </span>
        <div className="live-studio-actions" style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {isActive ? (
            <button
              type="button"
              style={{ ...buttonBase, background: 'rgba(244, 63, 94, 0.18)', borderColor: 'rgba(244, 63, 94, 0.45)' }}
              onClick={() => void leave()}
            >
              <PhoneOff size={16} /> {isHost ? 'Efirni tugatish' : 'Efirdan chiqish'}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              style={{
                ...buttonBase,
                background: 'linear-gradient(135deg, #38bdf8, #6366f1)',
                borderColor: 'transparent',
                cursor: busy ? 'not-allowed' : 'pointer',
              }}
              onClick={() => void startStream()}
            >
              <Play size={16} /> Efirni boshlash
            </button>
          )}
        </div>
      </header>

      {isActive && state.localStream ? (
        <div className="live-studio-controls" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button
            type="button"
            className={`chip ${camOn ? 'active' : ''}`}
            onClick={() => toggleTrack('video')}
            aria-pressed={camOn}
          >
            <Video size={14} /> Kamera {camOn ? 'yoqilgan' : 'o‘chirilgan'}
          </button>
          <button
            type="button"
            className={`chip ${micOn ? 'active' : ''}`}
            onClick={() => toggleTrack('audio')}
            aria-pressed={micOn}
          >
            <Mic size={14} /> Mikrofon {micOn ? 'yoqilgan' : 'o‘chirilgan'}
          </button>
        </div>
      ) : null}

      {!isActive ? (
        <div className="live-studio-controls" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <label className="live-studio-field" style={{ display: 'grid', gap: 6, minWidth: 220, flex: 1, fontSize: 12, color: '#94a3b8' }}>
            Efir sarlavhasi
            <input
              className="input"
              value={streamTitle}
              onChange={(event) => setStreamTitle(event.target.value)}
              placeholder="Jonli efir sarlavhasi"
              maxLength={80}
            />
          </label>
          <button
            type="button"
            className={`chip ${withCamera ? 'active' : ''}`}
            onClick={() => setWithCamera((value) => !value)}
          >
            <Video size={14} /> Kamera {withCamera ? 'yoqilgan' : 'o‘chirilgan'}
          </button>
          <button
            type="button"
            className={`chip ${withMic ? 'active' : ''}`}
            onClick={() => setWithMic((value) => !value)}
          >
            <Mic size={14} /> Mikrofon {withMic ? 'yoqilgan' : 'o‘chirilgan'}
          </button>
        </div>
      ) : null}

      {state.error ? (
        <div style={{ padding: '10px 13px', borderRadius: 12, background: 'rgba(244, 63, 94, 0.14)', border: '1px solid rgba(244, 63, 94, 0.3)', fontSize: 13 }}>
          {state.error}
        </div>
      ) : null}

      <div className="live-studio-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 16, alignItems: 'start' }}>
        <div className="live-stage" style={{ display: 'grid', gap: 12 }}>
          <div
            className="live-video-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 12,
            }}
          >
            {state.localStream ? <VideoTile stream={state.localStream} label="Siz" local /> : null}
            {state.remoteStreams.map((item) => (
              <VideoTile key={item.peerId} stream={item.stream} label={item.name} />
            ))}
          </div>
          {state.remoteStreams.length === 0 && !state.localStream ? (
            <div style={{ ...chipStyle, justifySelf: 'start' }}>Efir boshlanganda video bu yerda ko‘rinadi</div>
          ) : null}

          <LiveGuestPanel
            guests={room?.guestIds ?? []}
            peers={peers}
            onInvite={(peerId) => invite(peerId)}
          />
        </div>

        <aside className="live-studio-chat" style={{ ...panelStyle, background: 'rgba(15, 23, 42, 0.6)', padding: 14, display: 'grid', gap: 12 }}>
          <strong style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Send size={15} /> Efir chati
          </strong>
          <div style={{ display: 'grid', gap: 9, maxHeight: 280, overflowY: 'auto', paddingRight: 4 }}>
            {state.chat.length === 0 ? (
              <span style={{ fontSize: 12, color: '#94a3b8' }}>Hali xabar yo‘q</span>
            ) : (
              state.chat.map((item) => (
                <div key={item.id} style={{ fontSize: 12, lineHeight: 1.45 }}>
                  <span style={{ color: '#7dd3fc', fontWeight: 700 }}>{item.authorName}</span>
                  <span style={{ color: '#64748b', marginLeft: 6 }}>{formatTime(item.createdAt)}</span>
                  <div style={{ color: '#cbd5e1' }}>{item.text}</div>
                </div>
              ))
            )}
          </div>
          <form onSubmit={submitChat} style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              value={chatText}
              onChange={(event) => setChatText(event.target.value)}
              placeholder="Xabar yozing..."
              maxLength={500}
              disabled={!isActive}
            />
            <button
              type="submit"
              aria-label="Xabar yuborish"
              disabled={!isActive || !chatText.trim()}
              style={{ ...buttonBase, padding: '10px 12px', background: 'linear-gradient(135deg, #38bdf8, #6366f1)', borderColor: 'transparent' }}
            >
              <Send size={16} />
            </button>
          </form>
        </aside>
      </div>
    </section>
  );
}
