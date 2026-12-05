import type { CSSProperties } from 'react';
import { Hash, Play, Radio, Users } from 'lucide-react';
import type { LiveRoom } from '@50gram/shared';

export interface LiveRoomCardProps {
  room: LiveRoom;
  onJoin: (roomId: string) => void | Promise<void>;
  className?: string;
}

const cardStyle: CSSProperties = {
  position: 'relative',
  overflow: 'hidden',
  borderRadius: 20,
  padding: 18,
  color: '#e2e8f0',
  background: 'linear-gradient(150deg, rgba(30, 41, 59, 0.8), rgba(15, 23, 42, 0.62))',
  backdropFilter: 'blur(20px)',
  border: '1px solid rgba(148, 163, 184, 0.18)',
  boxShadow: '0 18px 50px rgba(2, 6, 23, 0.38)',
  display: 'grid',
  gap: 12,
};

const badgeStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  fontSize: 11,
  fontWeight: 800,
  letterSpacing: '0.04em',
  padding: '5px 10px',
  borderRadius: 999,
  color: '#fff',
  background: 'linear-gradient(135deg, #f43f5e, #e11d48)',
  boxShadow: '0 8px 24px rgba(244, 63, 94, 0.28)',
};

const metaStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  fontSize: 12,
  color: '#94a3b8',
};

export function LiveRoomCard({ room, onJoin, className = '' }: LiveRoomCardProps) {
  return (
    <article className={`live-room-card ${className}`.trim()} style={cardStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        {room.live ? (
          <span style={badgeStyle}>
            <Radio size={12} /> JONLI
          </span>
        ) : (
          <span style={{ ...badgeStyle, background: 'rgba(100, 116, 139, 0.35)', boxShadow: 'none' }}>TUGAGAN</span>
        )}
        {room.channelId ? (
          <span style={{ ...metaStyle, padding: '5px 10px', borderRadius: 999, background: 'rgba(148, 163, 184, 0.12)' }}>
            <Hash size={12} /> Kanal
          </span>
        ) : null}
      </div>

      <div style={{ display: 'grid', gap: 5 }}>
        <strong style={{ fontSize: 16, lineHeight: 1.3 }}>{room.title}</strong>
        <span style={metaStyle}>Efir egasi: {room.hostName}</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span style={metaStyle}>
          <Users size={14} /> {room.viewerCount} tomoshabin
        </span>
        <button
          type="button"
          disabled={!room.live}
          onClick={() => void onJoin(room.id)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
            borderRadius: 12,
            padding: '9px 14px',
            border: '1px solid transparent',
            background: room.live ? 'linear-gradient(135deg, #38bdf8, #6366f1)' : 'rgba(100, 116, 139, 0.3)',
            color: '#f8fafc',
            fontSize: 13,
            fontWeight: 700,
            cursor: room.live ? 'pointer' : 'not-allowed',
          }}
        >
          <Play size={14} /> Qo‘shilish
        </button>
      </div>
    </article>
  );
}
