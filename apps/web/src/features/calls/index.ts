/**
 * Qo'ng'iroq feature'sining yagona ochiq kirish nuqtasi.
 */
import type {
  CallKind,
  CallState,
  CallsFeature,
  ID,
  P2PEngine,
  SignalingClient,
  Unsubscribe,
} from '@50gram/shared';
import { SIGNAL_TOPIC } from '@50gram/shared';
import { callReducer, initialCallState, type CallAction } from './internal/reducer';
import { createCallController, type CallController } from './internal/rtc';
import { getTurnIceServers } from './internal/turn';

export { CallOverlay } from './components/CallOverlay';

/** TURN ma'lumotlarini qo'ng'iroq boshlanishidan oldin foneda olamiz. */
export function prewarmCalls(): void {
  void getTurnIceServers();
}

export function createCallsFeature(): CallsFeature {
  let state: CallState = initialCallState;
  let engine: P2PEngine | null = null;
  let controller: CallController | null = null;
  let unsubscribeSignal: Unsubscribe | null = null;
  const listeners = new Set<(next: CallState) => void>();

  const dispatch = (action: CallAction): void => {
    const next = callReducer(state, action);
    if (next === state) return;
    state = next;
    for (const listener of [...listeners]) listener(next);
  };

  const activeController = (): CallController | null => {
    if (controller) return controller;
    dispatch({ type: 'ERROR', error: 'Qo\'ng\'iroq tizimi hali tayyor emas' });
    return null;
  };

  return {
    init(ctx: { engine: P2PEngine; signaling: SignalingClient }): void {
      engine = ctx.engine;
      const identity = ctx.engine.self();

      unsubscribeSignal?.();
      controller?.dispose();
      dispatch({ type: 'RESET' });

      ctx.signaling.join(SIGNAL_TOPIC.call(identity.userId));
      ctx.signaling.join(SIGNAL_TOPIC.call(identity.deviceId));

      controller = createCallController({
        signaling: ctx.signaling,
        identity,
        getState: () => state,
        dispatch,
      });
      unsubscribeSignal = ctx.signaling.on((envelope) => controller?.handleEnvelope(envelope));
    },

    async startCall(peerId: ID, kind: CallKind): Promise<void> {
      const current = activeController();
      if (!current) return;
      const peerName = engine?.resolvePeer?.(peerId)?.displayName ?? '';
      await current.startCall(peerId, kind, peerName);
    },

    async answerCall(accept: boolean): Promise<void> {
      const current = activeController();
      if (!current) return;
      await current.answerCall(accept);
    },

    endCall(): void {
      activeController()?.endCall();
    },

    toggleMute(): void {
      activeController()?.toggleMute();
    },

    toggleCamera(): void {
      activeController()?.toggleCamera();
    },

    setRemotePlaying(playing: boolean): void {
      dispatch({ type: 'REMOTE_PLAYING', playing });
    },

    getState(): CallState {
      return state;
    },

    onState(handler: (state: CallState) => void): Unsubscribe {
      listeners.add(handler);
      return () => {
        listeners.delete(handler);
      };
    },
  };
}
