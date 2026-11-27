import { describe, expect, it } from 'vitest';
import type { ID, LiveChatItem, LiveRoom } from '@50gram/shared';
import { initialLiveState, liveReducer } from './reducer';

function makeRoom(): LiveRoom {
  return {
    id: 'room-1',
    title: 'Jonli efir',
    channelId: null,
    hostId: 'host-1',
    hostName: 'Aziz',
    createdAt: '2026-01-01T10:00:00.000Z',
    guestIds: [],
    viewerCount: 0,
    live: true,
  };
}

function makeChat(id: string, text: string): LiveChatItem {
  return {
    id,
    roomId: 'room-1',
    authorId: 'host-1',
    authorName: 'Aziz',
    text,
    createdAt: '2026-01-01T10:01:00.000Z',
  };
}

function stubStream(id: string): MediaStream {
  return { id } as unknown as MediaStream;
}

describe('liveReducer', () => {
  it('creates a room and keeps the local stream', () => {
    const room = makeRoom();
    const stream = stubStream('local');

    const state = liveReducer(initialLiveState, { type: 'room-created', room, localStream: stream });

    expect(state.room).toEqual(room);
    expect(state.role).toBe('host');
    expect(state.status).toBe('live');
    expect(state.localStream).toBe(stream);
    expect(state.error).toBeNull();
  });

  it('adds and removes guests without duplicates', () => {
    const live = liveReducer(initialLiveState, { type: 'room-created', room: makeRoom() });
    const withFirst = liveReducer(live, { type: 'guest-added', peerId: 'guest-1' });
    const duplicate = liveReducer(withFirst, { type: 'guest-added', peerId: 'guest-1' });
    const withSecond = liveReducer(duplicate, { type: 'guest-added', peerId: 'guest-2' });

    expect(withFirst.room?.guestIds).toEqual(['guest-1']);
    expect(duplicate.room?.guestIds).toEqual(['guest-1']);
    expect(withSecond.room?.guestIds).toEqual(['guest-1', 'guest-2']);

    const removed: ID[] = ['guest-1'];
    const afterRemove = liveReducer(withSecond, { type: 'guest-removed', peerId: removed[0]! });
    expect(afterRemove.room?.guestIds).toEqual(['guest-2']);
  });

  it('appends chat items once and keeps remote streams unique per peer', () => {
    const live = liveReducer(initialLiveState, { type: 'room-created', room: makeRoom() });
    const first = makeChat('chat-1', 'Assalomu alaykum');
    const withChat = liveReducer(live, { type: 'chat-append', item: first });
    const duplicate = liveReducer(withChat, { type: 'chat-append', item: first });
    const withSecond = liveReducer(duplicate, {
      type: 'chat-append',
      item: makeChat('chat-2', 'Efir yaxshi ko‘rinmoqda'),
    });

    expect(withChat.chat).toEqual([first]);
    expect(duplicate.chat).toHaveLength(1);
    expect(withSecond.chat.map((item) => item.id)).toEqual(['chat-1', 'chat-2']);

    const stream = stubStream('remote');
    const withStream = liveReducer(withSecond, {
      type: 'remote-stream-added',
      peerId: 'guest-1',
      name: 'Malika',
      stream,
    });
    const replaced = liveReducer(withStream, {
      type: 'remote-stream-added',
      peerId: 'guest-1',
      name: 'Malika',
      stream,
    });
    expect(replaced.remoteStreams).toHaveLength(1);
    expect(replaced.remoteStreams[0]?.name).toBe('Malika');

    const withoutStream = liveReducer(replaced, { type: 'remote-stream-removed', peerId: 'guest-1' });
    expect(withoutStream.remoteStreams).toEqual([]);
  });

  it('resets state on leave and on explicit reset', () => {
    const live = liveReducer(initialLiveState, { type: 'room-created', room: makeRoom() });
    const withChat = liveReducer(live, { type: 'chat-append', item: makeChat('chat-1', 'Salom') });

    const ended = liveReducer(withChat, { type: 'leave' });
    expect(ended.status).toBe('ended');
    expect(ended.room).toBeNull();
    expect(ended.chat).toEqual([]);
    expect(ended.remoteStreams).toEqual([]);
    expect(ended.localStream).toBeNull();

    const reset = liveReducer(withChat, { type: 'reset' });
    expect(reset.status).toBe('idle');
    expect(reset).toEqual(initialLiveState);
  });
});
