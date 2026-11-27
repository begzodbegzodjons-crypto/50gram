import type { CaptureFeature, CaptureState, MediaAttachment, P2PEngine } from '@50gram/shared';
import { pickFiles as pickFromInput } from './internal/pick';
import { createRecording, type RecordingKind, type RecordingSession } from './internal/recorder';
import { CAPTURE_ERRORS, createCaptureStateStore } from './internal/state';

export type { CaptureFeature, CaptureState } from '@50gram/shared';

export function createCaptureFeature(): CaptureFeature {
  let engine: P2PEngine | null = null;
  let active: RecordingSession | null = null;
  const store = createCaptureStateStore();

  function requireEngine(): P2PEngine {
    if (!engine) throw new Error(CAPTURE_ERRORS.notInitialized);
    return engine;
  }

  function begin(kind: RecordingKind): Promise<MediaAttachment> {
    if (active) throw new Error(CAPTURE_ERRORS.alreadyRecording);

    const session = createRecording(kind, requireEngine());
    active = session;
    void session.done.then(
      () => {
        if (active !== session) return;
        active = null;
        store.finish();
      },
      (error: unknown) => {
        if (active !== session || session.isCancelled()) return;
        active = null;
        store.fail(error instanceof Error && error.message ? error.message : CAPTURE_ERRORS.recordingFailed);
      },
    );
    store.begin(kind, session);
    return session.done;
  }

  return {
    init(ctx) {
      engine = ctx.engine;
    },
    startVoice: () => begin('voice'),
    startVideoNote: () => begin('video-note'),
    async stop(): Promise<MediaAttachment | null> {
      const session = active;
      if (!session) return null;
      try {
        return await session.stop();
      } finally {
        if (active === session) {
          active = null;
          store.finish();
        }
      }
    },
    cancel(): void {
      const session = active;
      if (session) {
        active = null;
        session.cancel();
      }
      store.cancel();
    },
    async pickFiles(accept?: string): Promise<MediaAttachment[]> {
      return pickFromInput(requireEngine(), accept, (message) => store.fail(message));
    },
    getState: () => store.getState(),
    onState: (handler) => store.onState(handler),
  };
}
