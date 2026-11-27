import type { CaptureState, Unsubscribe } from '@50gram/shared';

export type ActiveRecordingKind = NonNullable<CaptureState['recording']>;

/** Yozib olish vaqti va treklarini kuzatuvchi manba. */
export interface CaptureTimerSource {
  elapsedMs(): number;
  stream(): MediaStream | null;
}

export const CAPTURE_ERRORS = {
  notInitialized: 'Yozib olish moduli ishga tushirilmadi.',
  alreadyRecording: 'Oldingi yozib olish tugallanmadi.',
  notSupported: 'Bu brauzerda media yozib olish qo‘llab-quvvatlanmaydi.',
  permissionDenied: 'Mikrofon yoki kamera ruxsati berilmadi.',
  recordingFailed: 'Yozib olish amalga oshmadi. Qaytadan urinib ko‘ring.',
  saveFailed: 'Fayl saqlanmadi. Qaytadan urinib ko‘ring.',
  fileTooLarge: 'Fayl hajmi 50 MB dan oshmasligi kerak.',
  fileReadFailed: 'Fayl o‘qilmadi.',
  cancelled: 'Yozib olish bekor qilindi.',
} as const;

export interface CaptureStateStore {
  getState(): CaptureState;
  onState(handler: (state: CaptureState) => void): Unsubscribe;
  begin(kind: ActiveRecordingKind, source: CaptureTimerSource): void;
  finish(): void;
  fail(message: string): void;
  cancel(): void;
  dispose(): void;
}

export function createCaptureStateStore(): CaptureStateStore {
  let state: CaptureState = { recording: null, elapsedMs: 0, error: null };
  const handlers = new Set<(state: CaptureState) => void>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let source: CaptureTimerSource | null = null;

  function clearTimer(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  function stopTracks(): void {
    source?.stream()?.getTracks().forEach((track) => track.stop());
  }

  function emit(next: CaptureState): void {
    state = next;
    handlers.forEach((handler) => handler(state));
  }

  return {
    getState: () => state,
    onState(handler) {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    begin(kind, nextSource) {
      clearTimer();
      stopTracks();
      source = nextSource;
      emit({ recording: kind, elapsedMs: 0, error: null });
      timer = setInterval(() => {
        emit({ ...state, elapsedMs: source?.elapsedMs() ?? 0 });
      }, 250);
    },
    finish() {
      const elapsedMs = source?.elapsedMs() ?? state.elapsedMs;
      clearTimer();
      source = null;
      emit({ recording: null, elapsedMs, error: null });
    },
    fail(message) {
      clearTimer();
      stopTracks();
      source = null;
      emit({ recording: null, elapsedMs: 0, error: message });
    },
    cancel() {
      clearTimer();
      stopTracks();
      source = null;
      emit({ recording: null, elapsedMs: 0, error: null });
    },
    dispose() {
      clearTimer();
      stopTracks();
      source = null;
      handlers.clear();
    },
  };
}
