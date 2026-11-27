import { useState, type CSSProperties } from 'react';
import { UserPlus, Users } from 'lucide-react';
import type { ID, PeerInfo } from '@50gram/shared';

export interface LiveGuestPanelProps {
  guests: ID[];
  peers: PeerInfo[];
  onInvite: (peerId: ID) => void | Promise<void>;
  className?: string;
}

const panelStyle: CSSProperties = {
  padding: 14,
  borderRadius: 18,
  background: 'rgba(15, 23, 42, 0.55)',
  border: '1px solid rgba(148, 163, 184, 0.14)',
  display: 'grid',
  gap: 11,
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  padding: '8px 10px',
  borderRadius: 12,
  background: 'rgba(148, 163, 184, 0.08)',
  fontSize: 12,
};

export function LiveGuestPanel({ guests, peers, onInvite, className = '' }: LiveGuestPanelProps) {
  const [pendingId, setPendingId] = useState<ID | null>(null);
  const [error, setError] = useState<string | null>(null);

  const guestUserIds = new Set(guests);
  const guestDevices = new Set<string>(guests);
  for (const peer of peers) {
    if (guestUserIds.has(peer.userId)) guestDevices.add(peer.deviceId);
  }
  const candidates = peers.filter(
    (peer) => peer.online && !guestUserIds.has(peer.userId) && !guestDevices.has(peer.deviceId),
  );

  const nameOf = (id: ID): string =>
    peers.find((peer) => peer.userId === id || peer.deviceId === id)?.displayName ?? 'Mehmon';

  const invite = async (peerId: ID): Promise<void> => {
    setPendingId(peerId);
    setError(null);
    try {
      await onInvite(peerId);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : 'Taklif yuborilmadi');
    } finally {
      setPendingId(null);
    }
  };

  return (
    <section className={`live-guests ${className}`.trim()} style={panelStyle}>
      <strong style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
        <UserPlus size={15} /> Mehmonlar
      </strong>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {guests.length === 0 ? (
          <span style={{ fontSize: 12, color: '#94a3b8' }}>Hali mehmon yo‘q</span>
        ) : (
          guests.map((id) => (
            <span key={id} style={rowStyle}>
              <Users size={13} /> {nameOf(id)}
            </span>
          ))
        )}
      </div>

      <span style={{ fontSize: 12, color: '#94a3b8' }}>Taklif etish</span>
      <div style={{ display: 'grid', gap: 7 }}>
        {candidates.length === 0 ? (
          <span style={{ fontSize: 12, color: '#64748b' }}>Taklif qilish uchun onlayn foydalanuvchi yo‘q</span>
        ) : (
          candidates.map((peer) => (
            <div key={peer.deviceId} style={{ ...rowStyle, justifyContent: 'space-between' }}>
              <span>{peer.displayName}</span>
              <button
                type="button"
                disabled={pendingId !== null}
                onClick={() => void invite(peer.userId)}
                style={{
                  borderRadius: 10,
                  padding: '6px 10px',
                  border: '1px solid rgba(56, 189, 248, 0.38)',
                  background: 'rgba(56, 189, 248, 0.14)',
                  color: '#bae6fd',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: pendingId !== null ? 'not-allowed' : 'pointer',
                }}
              >
                {pendingId === peer.userId ? 'Yuborilmoqda...' : 'Taklif etish'}
              </button>
            </div>
          ))
        )}
      </div>

      {error ? <span style={{ fontSize: 12, color: '#fb7185' }}>{error}</span> : null}
    </section>
  );
}
