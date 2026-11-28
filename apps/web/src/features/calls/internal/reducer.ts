/**
 * Qo'ng'iroq holatining sof reduceri. Hech qanday yon ta'sir yo'q:
 * signal, media va vaqtlar rtc.ts tomonidan boshqariladi.
 */
import type { CallKind, CallState, ID } from '@50gram/shared';

export type CallAction =
  | {
      type: 'START';
      peerId: ID;
      kind: CallKind;
      callKind?: CallKind;
      peerName?: string;
      fromName?: string;
      localStream?: MediaStream | null;
      stream?: MediaStream | null;
      startedAt?: number;
    }
  | {
      type: 'INCOMING';
      peerId: ID;
      kind: CallKind;
      callKind?: CallKind;
      peerName?: string;
      fromName?: string;
      startedAt?: number;
    }
  | { type: 'CONNECTING'; startedAt?: number }
  | { type: 'ACTIVE'; remoteStream?: MediaStream | null; stream?: MediaStream | null; startedAt?: number }
  | { type: 'PEER_MEDIA'; audio: boolean; video: boolean }
  | { type: 'REMOTE_PLAYING'; playing: boolean }
  | { type: 'MEDIA_NOTE'; note: string | null }
  | { type: 'DECLINED' }
  | { type: 'BUSY' }
  | { type: 'END'; error?: string | null }
  | { type: 'ERROR'; error?: string; message?: string }
  | { type: 'MUTE'; muted?: boolean }
  | { type: 'CAMERA'; cameraOff?: boolean }
  | { type: 'RESET' };

export const initialCallState: CallState = {
  status: 'idle',
  kind: 'audio',
  peerId: null,
  peerName: '',
  startedAt: null,
  localStream: null,
  remoteStream: null,
  remotePlaying: false,
  peerMedia: null,
  mediaNote: null,
  muted: false,
  cameraOff: false,
  error: null,
};

function ongoing(status: CallState['status']): boolean {
  return status === 'ringing' || status === 'connecting' || status === 'active';
}

export function callReducer(state: CallState, action: CallAction): CallState {
  switch (action.type) {
    case 'START': {
      if (ongoing(state.status)) return { ...state, status: 'busy' };
      return {
        ...state,
        status: 'connecting',
        kind: action.callKind ?? action.kind,
        peerId: action.peerId,
        peerName: action.peerName ?? action.fromName ?? '',
        startedAt: action.startedAt ?? Date.now(),
        localStream: action.localStream ?? action.stream ?? null,
        remoteStream: null,
        remotePlaying: false,
        peerMedia: null,
        mediaNote: null,
        muted: false,
        cameraOff: false,
        error: null,
      };
    }

    case 'INCOMING': {
      if (ongoing(state.status)) return { ...state, status: 'busy' };
      return {
        ...state,
        status: 'ringing',
        kind: action.callKind ?? action.kind,
        peerId: action.peerId,
        peerName: action.peerName ?? action.fromName ?? '',
        startedAt: action.startedAt ?? Date.now(),
        localStream: null,
        remoteStream: null,
        remotePlaying: false,
        peerMedia: null,
        mediaNote: null,
        muted: false,
        cameraOff: false,
        error: null,
      };
    }

    case 'CONNECTING':
      return {
        ...state,
        status: 'connecting',
        startedAt: state.startedAt ?? action.startedAt ?? Date.now(),
        error: null,
      };

    case 'ACTIVE': {
      const incoming = action.remoteStream ?? action.stream ?? state.remoteStream;
      // Masofaviy oqim obyekti barqaror bo'lishi shart: audio va video alohida
      // ontrack hodisalarida keladi. Eski stream ko'proq treklarga ega bo'lsa,
      // uni saqlaymiz (aks holda video bilan almashib ovoz yo'qoladi).
      const remoteStream =
        state.remoteStream && incoming && state.remoteStream !== incoming
          ? state.remoteStream.getTracks().length >= incoming.getTracks().length
            ? state.remoteStream
            : incoming
          : (incoming ?? state.remoteStream);
      return {
        ...state,
        status: 'active',
        remoteStream,
        startedAt: state.startedAt ?? action.startedAt ?? Date.now(),
        error: null,
      };
    }

    case 'PEER_MEDIA':
      return { ...state, peerMedia: { audio: action.audio, video: action.video } };

    case 'REMOTE_PLAYING':
      return { ...state, remotePlaying: action.playing };

    case 'MEDIA_NOTE':
      return { ...state, mediaNote: action.note };

    case 'DECLINED':
      return {
        ...state,
        status: 'declined',
        localStream: null,
        remoteStream: null,
        remotePlaying: false,
        peerMedia: null,
        mediaNote: null,
        error: null,
      };

    case 'BUSY':
      return {
        ...state,
        status: 'busy',
        localStream: null,
        remoteStream: null,
        remotePlaying: false,
        peerMedia: null,
        mediaNote: null,
        error: null,
      };

    case 'END':
      return {
        ...state,
        status: 'ended',
        localStream: null,
        remoteStream: null,
        remotePlaying: false,
        peerMedia: null,
        mediaNote: null,
        error: action.error ?? null,
      };

    case 'ERROR':
      return {
        ...state,
        status: 'ended',
        localStream: null,
        remoteStream: null,
        remotePlaying: false,
        peerMedia: null,
        mediaNote: null,
        error: action.error ?? action.message ?? 'Qo\'ng\'iroqda xatolik yuz berdi',
      };

    case 'MUTE':
      return { ...state, muted: action.muted ?? !state.muted };

    case 'CAMERA':
      return { ...state, cameraOff: action.cameraOff ?? !state.cameraOff };

    case 'RESET':
      return { ...initialCallState };

    default:
      return state;
  }
}
