/** WebSocket transport with exponential-backoff reconnect; BroadcastChannel in demo mode. */
import type { RealtimeCommand, RealtimeEvent } from '@50gram/shared';
import { getTokens, isDemoMode, websocketUrl } from './api';
import { subscribeDemoChannel } from './demo';

export interface RealtimeConnection {
  send(command: RealtimeCommand): void;
  close(): void;
}

export function connectRealtime(
  token: string | null,
  onEvent: (event: RealtimeEvent) => void,
  onOpen?: () => void,
): RealtimeConnection {
  // Demo mode: translate in-memory BroadcastChannel messages into RealtimeEvent.
  if (isDemoMode()) {
    const unsubscribe = subscribeDemoChannel((message) => {
      if (message.kind === 'realtime') onEvent(message.event);
    });
    return {
      send: () => undefined,
      close: unsubscribe,
    };
  }

  if (!token) {
    return { send: () => undefined, close: () => undefined };
  }

  let socket: WebSocket | null = null;
  let closed = false;
  let attempt = 0;
  let timer: number | undefined;
  const pending: RealtimeCommand[] = [];

  const scheduleReconnect = () => {
    if (closed || isDemoMode()) return;
    const delay = Math.min(30_000, 700 * 2 ** attempt);
    attempt += 1;
    timer = window.setTimeout(open, delay);
  };

  function open(): void {
    if (closed || isDemoMode()) return;
    // Access token yangilanganda `setTokens` faqat localStorage'ga yozadi;
    // eski token bilan qayta ulanish doimiy 401 ga olib keladi. Har safar
    // ulanishda eng so'nggi tokenni olamiz.
    const currentToken = getTokens()?.accessToken ?? token;
    if (!currentToken) {
      scheduleReconnect();
      return;
    }
    try {
      socket = new WebSocket(websocketUrl(currentToken));
    } catch {
      scheduleReconnect();
      return;
    }

    socket.onopen = () => {
      attempt = 0;
      const commands = pending.splice(0);
      commands.forEach((command) => socket?.send(JSON.stringify(command)));
      // Ulanish uzilgan paytda yuborilgan xabarlarni qayta o'qish.
      onOpen?.();
    };

    socket.onmessage = (event: MessageEvent<string>) => {
      try {
        onEvent(JSON.parse(event.data) as RealtimeEvent);
      } catch {
        /* ignore malformed frames */
      }
    };

    socket.onerror = () => socket?.close();
    socket.onclose = () => {
      socket = null;
      scheduleReconnect();
    };
  }

  open();

  return {
    send(command: RealtimeCommand) {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(command));
      } else {
        pending.push(command);
      }
    },
    close() {
      closed = true;
      if (timer !== undefined) window.clearTimeout(timer);
      pending.length = 0;
      socket?.close();
      socket = null;
    },
  };
}
