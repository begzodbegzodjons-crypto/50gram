import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallKind, CallState, Identity, SignalEnvelope, SignalingClient } from '@50gram/shared';
import { callReducer, initialCallState, type CallAction } from './reducer';
import { createCallController, parseSdpDirections, type CallController } from './rtc';

class FakeMergedStream {
  readonly tracks: MediaStreamTrack[] = [];
  addTrack(track: MediaStreamTrack): void {
    if (!this.tracks.includes(track)) this.tracks.push(track);
  }
  removeTrack(track: MediaStreamTrack): void {
    const index = this.tracks.indexOf(track);
    if (index >= 0) this.tracks.splice(index, 1);
  }
  getTracks(): MediaStreamTrack[] {
    return [...this.tracks];
  }
  getAudioTracks(): MediaStreamTrack[] {
    return this.tracks.filter((track) => track.kind === 'audio');
  }
  getVideoTracks(): MediaStreamTrack[] {
    return this.tracks.filter((track) => track.kind === 'video');
  }
}

class FakeStream {
  readonly audio = { kind: 'audio', enabled: true, stop: vi.fn() };
  readonly video = { kind: 'video', enabled: true, stop: vi.fn() };
  constructor(readonly kind: CallKind) {}
  getTracks() {
    return this.kind === 'video' ? [this.audio, this.video] : [this.audio];
  }
  getAudioTracks() {
    return [this.audio];
  }
  getVideoTracks() {
    return this.kind === 'video' ? [this.video] : [];
  }
}

class FakePc {
  static last: FakePc | null = null;
  static nextTransceivers: Array<{ direction: string; receiver: { track: { kind: string } }; sender: { replaceTrack: ReturnType<typeof vi.fn> } }> | null = null;
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  connectionState = 'new';
  signalingState = 'stable';
  readonly stats: Array<{ type: string; kind: string; bytesReceived: number }> = [];
  readonly restarts: number[] = [];
  readonly transceivers = FakePc.nextTransceivers ?? [];
  readonly senders: Array<{
    track: { kind: string } | null;
    state: { encodings: Array<Record<string, unknown>>; degradationPreference?: string };
    getParameters: () => { encodings: Array<Record<string, unknown>>; degradationPreference?: string };
    setParameters: (next: unknown) => Promise<void>;
  }> = [];
  async getStats(): Promise<unknown> {
    return {
      forEach: (callback: (stat: unknown) => void) => {
        for (const stat of this.stats) callback(stat);
      },
    };
  }
  restartIce(): void {
    this.restarts.push(Date.now());
  }
  onicecandidate: ((event: { candidate: { candidate: string; toJSON(): { candidate: string } } | null }) => void) | null = null;
  ontrack: ((event: { streams: MediaStream[]; track: MediaStreamTrack }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  readonly added: string[] = [];
  readonly candidates: unknown[] = [];
  constructor(_config: RTCConfiguration) {
    FakePc.last = this;
    FakePc.nextTransceivers = null;
  }
  getTransceivers(): unknown {
    return this.transceivers;
  }
  getSenders(): unknown {
    return this.senders;
  }
  addTrack(track: { kind: string }): void {
    this.added.push(track.kind);
    const state: { encodings: Array<Record<string, unknown>>; degradationPreference?: string } = {
      encodings: [{ active: true }],
    };
    this.senders.push({
      track,
      state,
      getParameters: () => ({
        encodings: state.encodings.map((encoding) => ({ ...encoding })),
        degradationPreference: state.degradationPreference,
      }),
      async setParameters(next) {
        const params = next as { encodings: Array<Record<string, unknown>>; degradationPreference?: string };
        state.encodings = params.encodings.map((encoding) => ({ ...encoding }));
        state.degradationPreference = params.degradationPreference;
      },
    });
  }
  async createOffer(): Promise<{ type: 'offer'; sdp: string }> {
    return { type: 'offer', sdp: 'v=0 offer' };
  }
  async createAnswer(): Promise<{ type: 'answer'; sdp: string }> {
    return { type: 'answer', sdp: 'v=0 answer' };
  }
  async setLocalDescription(desc: { type: string; sdp: string }): Promise<void> {
    this.localDescription = desc;
  }
  async setRemoteDescription(desc: { type: string; sdp: string }): Promise<void> {
    this.remoteDescription = desc;
  }
  async addIceCandidate(candidate: unknown): Promise<void> {
    this.candidates.push(candidate);
  }
  close(): void {
    this.connectionState = 'closed';
  }
}

const identity: Identity = {
  userId: 'me',
  deviceId: 'dev-me',
  publicKeyJwk: {},
  displayName: 'Men',
};

function offerEnvelope(from: string, to: string, callKind: CallKind = 'audio'): SignalEnvelope {
  return {
    id: 'o1',
    topic: `call:${to}`,
    from,
    to,
    kind: 'offer',
    payload: {
      sdp: { type: 'offer', sdp: 'v=0 remote' },
      callKind,
      fromName: 'Aziza',
    },
    createdAt: Date.now(),
  };
}

function envelope(kind: SignalEnvelope['kind'], to: string, payload: unknown): SignalEnvelope {
  return { id: `${kind}-1`, topic: `call:${to}`, from: 'dev-other', to, kind, payload, createdAt: Date.now() };
}

async function flushMicrotasks(count = 10): Promise<void> {
  for (let i = 0; i < count; i += 1) await Promise.resolve();
}

interface Harness {
  controller: CallController;
  sent: SignalEnvelope[];
  state: () => CallState;
  streams: FakeStream[];
}

function harness(): Harness {
  const sent: SignalEnvelope[] = [];
  let state = initialCallState;
  const signaling: SignalingClient = {
    async connect() {},
    join: vi.fn(),
    leave: vi.fn(),
    async send(value) {
      sent.push(value);
    },
    on: () => () => {},
    close: vi.fn(),
    isConnected: () => true,
  };
  const dispatch = (action: CallAction) => {
    state = callReducer(state, action);
  };
  return {
    controller: createCallController({ signaling, identity, getState: () => state, dispatch }),
    sent,
    state: () => state,
    streams: [],
  };
}

describe('WebRTC call controller', () => {
  beforeEach(() => {
    FakePc.last = null;
    vi.stubGlobal('RTCPeerConnection', FakePc);
    const streams: FakeStream[] = [];
    vi.stubGlobal('navigator', {
      mediaDevices: {
        async getUserMedia(constraints: { video?: boolean }) {
          const stream = new FakeStream(constraints.video ? 'video' : 'audio');
          streams.push(stream);
          return stream as unknown as MediaStream;
        },
      },
    });
    (globalThis as { __streams?: FakeStream[] }).__streams = streams;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('sends an offer and toggles the local audio track', async () => {
    const h = harness();
    await h.controller.startCall('peer-1', 'audio', 'Aziza');

    expect(h.state().status).toBe('connecting');
    expect(h.sent[0]).toMatchObject({
      kind: 'offer',
      topic: 'call:peer-1',
      to: 'peer-1',
      from: 'dev-me',
      payload: { callKind: 'audio', fromName: 'Men' },
    });
    // Media ulanishi taklifdan keyin tugaydi (tezkor ulanish uchun).
    await flushMicrotasks();
    h.controller.toggleMute();
    expect(h.state().muted).toBe(true);
    expect((globalThis as { __streams?: FakeStream[] }).__streams?.[0]?.audio.enabled).toBe(false);
  });

  it('sends the video call kind in the first offer', async () => {
    const h = harness();
    await h.controller.startCall('peer-2', 'video', 'Aziza');

    expect(h.state().status).toBe('connecting');
    expect(h.state().kind).toBe('video');
    expect(h.sent[0]).toMatchObject({
      kind: 'offer',
      payload: { callKind: 'video', fromName: 'Men' },
    });
    await flushMicrotasks();
    expect(h.state().localStream?.getVideoTracks()).toHaveLength(1);
  });

  it('applies mute/camera state to media that arrives after the user tapped', async () => {
    let resolveMedia!: (value: MediaStream) => void;
    const pending = new Promise<MediaStream>((resolve) => {
      resolveMedia = resolve;
    });
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: () => pending,
      },
    });
    const h = harness();
    await h.controller.startCall('peer-1', 'audio');
    h.controller.toggleMute();
    expect(h.state().muted).toBe(true);

    const stream = new FakeStream('audio');
    resolveMedia(stream as unknown as MediaStream);
    await flushMicrotasks(30);

    expect(h.state().localStream).toBe(stream);
    expect(stream.audio.enabled).toBe(false);
    const mediaSignals = h.sent.filter((item) => item.kind === 'media');
    expect(mediaSignals[mediaSignals.length - 1]?.payload).toMatchObject({ audio: false });
  });

  it('tunes senders for clear 720p video and high-quality voice', async () => {
    const h = harness();
    await h.controller.startCall('peer-1', 'video');
    await flushMicrotasks(30);
    const pc = FakePc.last!;
    const audio = pc.senders.find((sender) => sender.track?.kind === 'audio');
    const video = pc.senders.find((sender) => sender.track?.kind === 'video');
    expect(audio?.getParameters().encodings[0]).toMatchObject({
      maxBitrate: 96_000,
      priority: 'high',
    });
    expect(video?.getParameters().encodings[0]).toMatchObject({
      maxBitrate: 2_500_000,
      maxFramerate: 30,
      priority: 'high',
    });
    expect(video?.getParameters().degradationPreference).toBe('balanced');
  });

  it('accepts an incoming offer with an answer and becomes active on track', async () => {
    const h = harness();
    h.controller.handleEnvelope(offerEnvelope('dev-other', 'dev-me', 'video'));
    expect(h.state().status).toBe('ringing');
    expect(h.state().kind).toBe('video');
    expect(h.state().peerName).toBe('Aziza');

    await h.controller.answerCall(true);
    expect(h.state().status).toBe('connecting');
    expect(h.sent[0]).toMatchObject({ kind: 'answer', to: 'dev-other', topic: 'call:dev-other' });

    const remote = new FakeStream('video') as unknown as MediaStream;
    FakePc.last?.ontrack?.({ streams: [remote], track: remote.getTracks()[0]! });
    expect(h.state().status).toBe('active');
    expect(h.state().remoteStream).toBe(remote);
  });

  it('lets the caller renegotiate late media to avoid offer glare', async () => {
    const h = harness();
    h.controller.handleEnvelope(offerEnvelope('dev-other', 'dev-me', 'video'));
    await h.controller.answerCall(true);
    await flushMicrotasks();

    // Javob bergan tomon o'zi taklif yubormaydi: faqat caller ga signal beradi.
    expect(h.sent.filter((item) => item.kind === 'offer')).toHaveLength(0);
    expect(h.sent.some((item) => item.kind === 'restart')).toBe(true);
  });

  it('keeps answer transceivers sendrecv so media flows both ways', async () => {
    const audio = {
      direction: 'recvonly',
      receiver: { track: { kind: 'audio' } },
      sender: { replaceTrack: vi.fn() },
    };
    FakePc.nextTransceivers = [audio];
    const h = harness();
    h.controller.handleEnvelope({
      ...offerEnvelope('dev-other', 'dev-me', 'video'),
      payload: {
        sdp: {
          type: 'offer',
          sdp: 'm=audio 9 RTP\r\na=sendrecv\r\nm=video 11 RTP\r\na=sendrecv\r\n',
        },
        callKind: 'video',
      },
    });
    await h.controller.answerCall(true);
    expect(audio.direction).toBe('sendrecv');
  });

  it('declines an incoming offer and busy-blocks a conflicting call', async () => {
    const h = harness();
    h.controller.handleEnvelope(offerEnvelope('dev-other', 'dev-me'));
    await h.controller.answerCall(false);
    expect(h.state().status).toBe('declined');
    expect(h.sent[0]).toMatchObject({ kind: 'leave', payload: { declined: true } });

    const h2 = harness();
    await h2.controller.startCall('peer-1', 'audio');
    h2.controller.handleEnvelope(offerEnvelope('dev-other', 'dev-me'));
    expect(h2.state().status).toBe('busy');
    expect(h2.sent.some((item) => item.kind === 'leave' && (item.payload as { busy?: boolean }).busy)).toBe(true);
  });

  it('ends a ringing call after 25 seconds', () => {
    vi.useFakeTimers();
    const h = harness();
    h.controller.handleEnvelope(offerEnvelope('dev-other', 'dev-me'));
    vi.advanceTimersByTime(25_000);
    expect(h.state().status).toBe('ended');
    expect(h.state().error).toBe('Qo\'ng\'iroq vaqti tugadi');
  });

  it('applies ICE candidates and closes tracks on endCall', async () => {
    const h = harness();
    await h.controller.startCall('peer-1', 'audio');
    h.controller.handleEnvelope(envelope('ice', 'dev-me', { candidate: { candidate: 'candidate:1' } }));
    expect(FakePc.last?.candidates).toHaveLength(0);
    h.controller.handleEnvelope(envelope('answer', 'dev-me', { sdp: { type: 'answer', sdp: 'v=0 answer' } }));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(FakePc.last?.candidates).toHaveLength(1);

    const stream = (globalThis as { __streams?: FakeStream[] }).__streams?.[0];
    h.controller.endCall();
    expect(h.state().status).toBe('idle');
    expect(stream?.audio.stop).toHaveBeenCalledTimes(1);
    expect(h.sent.some((item) => item.kind === 'leave')).toBe(true);
  });

  it('keeps one stable remote stream when audio and video arrive separately', async () => {
    vi.stubGlobal('MediaStream', FakeMergedStream);
    const h = harness();
    await h.controller.startCall('peer-1', 'video');
    const pc = FakePc.last!;

    const audio = { kind: 'audio' } as MediaStreamTrack;
    const video = { kind: 'video' } as MediaStreamTrack;
    pc.ontrack?.({ streams: [], track: audio });
    const merged = h.state().remoteStream!;
    expect(merged.getTracks()).toEqual([audio]);
    pc.ontrack?.({ streams: [], track: video });
    expect(h.state().remoteStream).toBe(merged);
    expect(h.state().remoteStream?.getTracks()).toEqual([audio, video]);
    pc.ontrack?.({ streams: [], track: video });
    expect(h.state().remoteStream?.getTracks()).toHaveLength(2);
  });

  it('renegotiates after the startup grace and repeated zero-inbound-audio windows', async () => {
    vi.useFakeTimers();
    const h = harness();
    await h.controller.startCall('peer-1', 'audio');
    const pc = FakePc.last!;
    pc.connectionState = 'connected';
    pc.stats.push({ type: 'inbound-rtp', kind: 'audio', bytesReceived: 0 });
    h.controller.handleEnvelope(envelope('answer', 'dev-me', { sdp: { type: 'answer', sdp: 'v=0 answer' } }));
    await vi.advanceTimersByTimeAsync(10_500);
    expect(pc.restarts).toHaveLength(1);
    // Qayta muzokara: dastlabki offer + tiklash offer.
    expect(h.sent.filter((item) => item.kind === 'offer').length).toBeGreaterThanOrEqual(2);
    expect(h.state().mediaNote).toContain('Ovoz');
  });

  it('parses SDP media directions with RFC default', () => {
    expect(parseSdpDirections('v=0\r\na=sendonly\r\nm=audio 9 RTP\r\na=recvonly\r\nm=video 11 RTP\r\n')).toEqual({
      audio: true,
      video: true,
    });
    expect(parseSdpDirections('m=audio 9 RTP\r\na=inactive\r\nm=video 11 RTP\r\na=sendonly\r\n')).toEqual({
      audio: false,
      video: false,
    });
    expect(parseSdpDirections(null)).toEqual({ audio: true, video: true });
  });

  it('reads remote SDP directions from the sender perspective', () => {
    expect(
      parseSdpDirections('m=audio 9 RTP\r\na=sendonly\r\nm=video 11 RTP\r\na=recvonly\r\n', 'send'),
    ).toEqual({ audio: true, video: false });
  });

  it('answers a renegotiation offer during an active call', async () => {
    const h = harness();
    await h.controller.startCall('peer-1', 'video');
    h.controller.handleEnvelope(
      envelope('answer', 'dev-me', { sdp: { type: 'answer', sdp: 'v=0\r\na=ice-ufrag:old\r\nm=audio 9 RTP\r\na=sendrecv\r\n' } }),
    );
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    const answersBefore = h.sent.filter((item) => item.kind === 'answer').length;
    h.controller.handleEnvelope({
      ...offerEnvelope('dev-other', 'dev-me', 'video'),
      id: 'renegotiation-1',
      payload: { sdp: { type: 'offer', sdp: 'v=0\r\na=ice-ufrag:new\r\nm=audio 9 RTP\r\na=sendrecv\r\n' }, callKind: 'video' },
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(h.sent.filter((item) => item.kind === 'answer').length).toBe(answersBefore + 1);
    expect(h.state().status).toBe('connecting');
  });

  it('waits for the matching ICE generation before applying candidates', async () => {
    const h = harness();
    await h.controller.startCall('peer-1', 'audio');
    h.controller.handleEnvelope(
      envelope('ice', 'dev-me', {
        candidate: { candidate: 'candidate:old 1 udp 1 127.0.0.1 1 typ host', usernameFragment: 'old' },
      }),
    );
    expect(FakePc.last?.candidates).toHaveLength(0);
    h.controller.handleEnvelope(
      envelope('answer', 'dev-me', { sdp: { type: 'answer', sdp: 'v=0\r\na=ice-ufrag:new\r\nm=audio 9 RTP\r\na=sendrecv\r\n' } }),
    );
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(FakePc.last?.candidates).toHaveLength(0);
    h.controller.handleEnvelope({
      ...envelope('ice', 'dev-me', {
        candidate: { candidate: 'candidate:new 1 udp 1 127.0.0.1 1 typ host', usernameFragment: 'new' },
      }),
      id: 'ice-new',
    });
    expect(FakePc.last?.candidates).toHaveLength(1);
  });
});
