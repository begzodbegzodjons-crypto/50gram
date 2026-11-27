/**
 * Jonli efir holatini boshqaruvchi sof reducer.
 * Hech qanday tarmoq yoki media chaqiruvi bu yerda amalga oshirilmaydi.
 */
import type { ID, LiveChatItem, LiveRole, LiveRoom, LiveState } from '@50gram/shared';

export const initialLiveState: LiveState = {
  room: null,
  role: 'viewer',
  status: 'idle',
  localStream: null,
  remoteStreams: [],
  chat: [],
  error: null,
};

export type LiveAction =
  | { type: 'connecting'; role: LiveRole }
  | { type: 'connected' }
  | { type: 'status'; status: LiveState['status'] }
  | { type: 'room-created'; room: LiveRoom; localStream?: MediaStream | null }
  | { type: 'room-joined'; room: LiveRoom; role: LiveRole; localStream?: MediaStream | null }
  | { type: 'room-updated'; room: LiveRoom }
  | { type: 'guest-added'; peerId: ID }
  | { type: 'guest-removed'; peerId: ID }
  | { type: 'viewer-count'; count: number }
  | { type: 'chat-append'; item: LiveChatItem }
  | { type: 'local-stream'; stream: MediaStream | null }
  | { type: 'remote-stream-added'; peerId: ID; name: string; stream: MediaStream }
  | { type: 'remote-stream-removed'; peerId: ID }
  | { type: 'error'; message: string | null }
  | { type: 'left' }
  | { type: 'reset' }
  | { type: 'create-room'; room: LiveRoom; localStream?: MediaStream | null }
  | { type: 'add-guest'; peerId: ID }
  | { type: 'remove-guest'; peerId: ID }
  | { type: 'append-chat'; item: LiveChatItem }
  | { type: 'leave' };

function mergeRoom(current: LiveRoom | null, next: LiveRoom): LiveRoom {
  if (!current || current.id !== next.id) return next;
  return next;
}

function uniqueIds(ids: ID[]): ID[] {
  return [...new Set(ids.filter((id) => id.length > 0))];
}

export function liveReducer(state: LiveState, action: LiveAction): LiveState {
  switch (action.type) {
    case 'connecting':
      return { ...state, status: 'connecting', role: action.role, error: null };

    case 'connected':
      return { ...state, status: 'live', error: null };

    case 'status':
      return { ...state, status: action.status };

    case 'room-created':
    case 'create-room':
      return {
        ...state,
        room: mergeRoom(state.room, action.room),
        role: 'host',
        status: 'live',
        localStream: action.localStream === undefined ? state.localStream : action.localStream,
        error: null,
      };

    case 'room-joined':
      return {
        ...state,
        room: mergeRoom(state.room, action.room),
        role: action.role,
        localStream: action.localStream === undefined ? state.localStream : action.localStream,
        error: null,
      };

    case 'room-updated': {
      const room = mergeRoom(state.room, action.room);
      return { ...state, room };
    }

    case 'guest-added':
    case 'add-guest': {
      if (!state.room) return state;
      const guestIds = uniqueIds([...state.room.guestIds, action.peerId]);
      const unchanged =
        guestIds.length === state.room.guestIds.length &&
        guestIds.every((id, index) => id === state.room?.guestIds[index]);
      if (unchanged) return state;
      return { ...state, room: { ...state.room, guestIds } };
    }

    case 'guest-removed':
    case 'remove-guest': {
      if (!state.room) return state;
      const guestIds = state.room.guestIds.filter((id) => id !== action.peerId);
      if (guestIds.length === state.room.guestIds.length) return state;
      return { ...state, room: { ...state.room, guestIds } };
    }

    case 'viewer-count': {
      if (!state.room) return state;
      const viewerCount = Math.max(0, Math.floor(action.count));
      if (viewerCount === state.room.viewerCount) return state;
      return { ...state, room: { ...state.room, viewerCount } };
    }

    case 'chat-append':
    case 'append-chat': {
      if (state.chat.some((item) => item.id === action.item.id)) return state;
      return { ...state, chat: [...state.chat, action.item] };
    }

    case 'local-stream':
      return { ...state, localStream: action.stream };

    case 'remote-stream-added': {
      const rest = state.remoteStreams.filter((item) => item.peerId !== action.peerId);
      return {
        ...state,
        remoteStreams: [...rest, { peerId: action.peerId, stream: action.stream, name: action.name }],
      };
    }

    case 'remote-stream-removed': {
      const remoteStreams = state.remoteStreams.filter((item) => item.peerId !== action.peerId);
      if (remoteStreams.length === state.remoteStreams.length) return state;
      return { ...state, remoteStreams };
    }

    case 'error':
      return { ...state, error: action.message };

    case 'left':
    case 'leave':
      return { ...initialLiveState, status: 'ended' };

    case 'reset':
      return initialLiveState;

    default:
      return state;
  }
}
