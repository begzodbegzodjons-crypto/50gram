import { describe, expect, it } from 'vitest';
import type { CallState } from '@50gram/shared';
import { callReducer, initialCallState } from './reducer';

function fakeStream(): MediaStream {
  return { id: 'stream' } as unknown as MediaStream;
}

function stateWith(patch: Partial<CallState>): CallState {
  return { ...initialCallState, ...patch };
}

describe('callReducer', () => {
  it('starts an outgoing call in connecting state', () => {
    const local = fakeStream();
    const next = callReducer(initialCallState, {
      type: 'START',
      peerId: '42',
      kind: 'video',
      peerName: 'Aziza',
      localStream: local,
      startedAt: 1000,
    });

    expect(next.status).toBe('connecting');
    expect(next.kind).toBe('video');
    expect(next.peerId).toBe('42');
    expect(next.peerName).toBe('Aziza');
    expect(next.localStream).toBe(local);
    expect(next.startedAt).toBe(1000);
    expect(next.error).toBeNull();
  });

  it('moves from ringing to active when the remote track arrives', () => {
    const ringing = callReducer(initialCallState, {
      type: 'INCOMING',
      peerId: '7',
      kind: 'audio',
      fromName: 'Bobur',
      startedAt: 500,
    });
    expect(ringing.status).toBe('ringing');
    expect(ringing.peerName).toBe('Bobur');

    const remote = fakeStream();
    const active = callReducer(ringing, { type: 'ACTIVE', remoteStream: remote });
    expect(active.status).toBe('active');
    expect(active.remoteStream).toBe(remote);
    expect(active.startedAt).toBe(500);

    const connecting = callReducer(ringing, { type: 'CONNECTING' });
    expect(connecting.status).toBe('connecting');
    expect(connecting.startedAt).toBe(500);
  });

  it('marks a declined ringing call', () => {
    const ringing = callReducer(initialCallState, {
      type: 'INCOMING',
      peerId: '7',
      kind: 'video',
    });
    const declined = callReducer(ringing, { type: 'DECLINED' });

    expect(declined.status).toBe('declined');
    expect(declined.peerId).toBe('7');
    expect(declined.remoteStream).toBeNull();
  });

  it('reports busy for a direct action and for a simultaneous incoming call', () => {
    const busy = callReducer(initialCallState, { type: 'BUSY' });
    expect(busy.status).toBe('busy');

    const outgoing = callReducer(initialCallState, { type: 'START', peerId: '3', kind: 'audio' });
    const conflict = callReducer(outgoing, {
      type: 'INCOMING',
      peerId: '9',
      kind: 'video',
    });
    expect(conflict.status).toBe('busy');
  });

  it('toggles mute and camera, including explicit values', () => {
    const active = stateWith({
      status: 'active',
      localStream: fakeStream(),
      remoteStream: fakeStream(),
    });

    const muted = callReducer(active, { type: 'MUTE' });
    expect(muted.muted).toBe(true);
    expect(muted.status).toBe('active');
    expect(callReducer(muted, { type: 'MUTE' }).muted).toBe(false);
    expect(callReducer(muted, { type: 'MUTE', muted: false }).muted).toBe(false);

    const cameraOff = callReducer(active, { type: 'CAMERA' });
    expect(cameraOff.cameraOff).toBe(true);
    expect(callReducer(cameraOff, { type: 'CAMERA' }).cameraOff).toBe(false);
    expect(callReducer(active, { type: 'CAMERA', cameraOff: true }).cameraOff).toBe(true);
  });

  it('ends, reports errors and resets the call', () => {
    const active = stateWith({
      status: 'active',
      localStream: fakeStream(),
      remoteStream: fakeStream(),
    });

    const ended = callReducer(active, { type: 'END' });
    expect(ended.status).toBe('ended');
    expect(ended.localStream).toBeNull();
    expect(ended.remoteStream).toBeNull();

    const failed = callReducer(active, { type: 'ERROR', error: 'Qurilma topilmadi' });
    expect(failed.status).toBe('ended');
    expect(failed.error).toBe('Qurilma topilmadi');

    expect(callReducer(failed, { type: 'RESET' })).toEqual(initialCallState);
  });
});
