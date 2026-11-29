import type { ID, RealtimeCommand, RealtimeEvent } from '@50gram/shared';
import { db, execute } from './db';
import type { Env } from './types';

interface SocketAttachment {
  userId: ID;
  chatIds: ID[];
}

export interface PublishOptions {
  userIds?: ID[];
  chatId?: ID;
  excludeUserId?: ID;
}

function internalSecret(env: Env): string {
  return env.INTERNAL_SECRET || env.JWT_SECRET;
}

function attachmentOf(ws: WebSocket): SocketAttachment | null {
  try {
    const value = ws.deserializeAttachment() as Partial<SocketAttachment> | null;
    if (value && typeof value.userId === 'string' && Array.isArray(value.chatIds)) {
      return { userId: value.userId, chatIds: value.chatIds.filter((id): id is ID => typeof id === 'string') };
    }
  } catch {
    // eski ulanishlarda attachment bo'lmasligi mumkin
  }
  return null;
}

function isCommand(value: unknown): value is RealtimeCommand {
  if (typeof value !== 'object' || value === null) return false;
  const command = value as Partial<RealtimeCommand>;
  if (typeof command.chatId !== 'string') return false;
  if (command.type === 'typing') return typeof command.typing === 'boolean';
  return command.type === 'subscribe' || command.type === 'unsubscribe';
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/**
 * Barcha realtime ulanishlari bitta Durable Object da. Hibernation API tufayli
 * xotira faqat xabar kelganda tiklanadi.
 */
export class RealtimeRoom {
  private readonly state: DurableObjectState;
  private readonly env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/connect') {
      if (request.method !== 'GET') return jsonResponse({ error: 'Method not allowed' }, 405);
      const userId = url.searchParams.get('userId');
      if (!userId) return jsonResponse({ error: 'userId required' }, 400);
      const chatIds = (url.searchParams.get('chatIds') || '')
        .split(',')
        .map((id) => id.trim())
        .filter((id) => id.length > 0)
        .slice(0, 500);

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      // Hibernatable WebSocket da eng ko'pi 10 ta tag bo'ladi. Faqat bir nechta
      // mashhur chat taglarini qo'yamiz; qolganlar attachment orqali filtrlanadi.
      const tags: string[] = [userId, ...chatIds.slice(0, 8).map((id) => `chat:${id}`)];
      this.state.acceptWebSocket(server, tags);
      server.serializeAttachment({ userId, chatIds } satisfies SocketAttachment);

      // Eski sxemada faqat `is_online` bor (`online`/`last_seen` yo'q).
      // Xatolik WebSocket ochilishini buzmasligi kerak.
      try {
        await execute(db(this.env), 'UPDATE nuri.users SET is_online = 1 WHERE id = ?', [String(userId)]);
      } catch {
        // Presence — qo'shimcha ma'lumot, ulanishdan muhim emas.
      }
      this.broadcast({ type: 'presence', userId, online: true, lastSeen: null }, { excludeUserId: userId });
      await this.state.storage.setAlarm(Date.now() + 5 * 60 * 1000);

      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/publish') {
      if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);
      if (request.headers.get('x-internal-secret') !== internalSecret(this.env)) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      try {
        const payload = (await request.json()) as {
          event?: RealtimeEvent;
          userIds?: ID[];
          chatId?: ID;
          excludeUserId?: ID;
        };
        if (!payload.event || typeof payload.event.type !== 'string') {
          return jsonResponse({ error: 'event required' }, 400);
        }
        this.broadcast(payload.event, {
          userIds: Array.isArray(payload.userIds) ? payload.userIds : undefined,
          chatId: typeof payload.chatId === 'string' ? payload.chatId : undefined,
          excludeUserId: typeof payload.excludeUserId === 'string' ? payload.excludeUserId : undefined,
        });
        return jsonResponse({ ok: true });
      } catch (error) {
        return jsonResponse({ error: error instanceof Error ? error.message : 'Invalid body' }, 400);
      }
    }

    return jsonResponse({ error: 'Not found' }, 404);
  }

  private broadcast(event: RealtimeEvent, options: PublishOptions = {}): void {
    const sockets = new Set<WebSocket>();
    if (options.userIds && options.userIds.length > 0) {
      for (const userId of options.userIds) {
        for (const ws of this.state.getWebSockets(userId)) sockets.add(ws);
      }
    }
    if (options.chatId) {
      for (const ws of this.state.getWebSockets(`chat:${options.chatId}`)) sockets.add(ws);
      // 10 tag cheklovi tufayli barcha chatlar tagda bo'lmaydi.
      for (const ws of this.state.getWebSockets()) {
        const attachment = attachmentOf(ws);
        if (attachment?.chatIds.includes(options.chatId)) sockets.add(ws);
      }
    }
    if (!options.userIds?.length && !options.chatId) {
      for (const ws of this.state.getWebSockets()) sockets.add(ws);
    }

    const message = JSON.stringify(event);
    for (const ws of sockets) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const attachment = attachmentOf(ws);
      if (options.excludeUserId && attachment?.userId === options.excludeUserId) continue;
      try {
        ws.send(message);
      } catch {
        // yopilayotgan ulanishlar xatolik bermasligi kerak
      }
    }
  }

  async webSocketMessage(ws: WebSocket, data: ArrayBuffer | string): Promise<void> {
    if (typeof data !== 'string') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }
    if (!isCommand(parsed)) return;
    const attachment = attachmentOf(ws);
    if (!attachment) return;

    if (parsed.type === 'typing') {
      if (!attachment.chatIds.includes(parsed.chatId)) return;
      this.broadcast(
        { type: 'typing', chatId: parsed.chatId, userId: attachment.userId, typing: parsed.typing },
        { chatId: parsed.chatId, excludeUserId: attachment.userId },
      );
      return;
    }

    // Yangi chatga yozishda obunani attachmentda yangilaymiz: xabarlarning
    // yetib kelishi taglarga emas, shu ro'yxatga qarab ham tekshiriladi.
    if (parsed.type === 'subscribe' && !attachment.chatIds.includes(parsed.chatId)) {
      if (attachment.chatIds.length >= 500) return;
      attachment.chatIds.push(parsed.chatId);
    } else if (parsed.type === 'unsubscribe') {
      attachment.chatIds = attachment.chatIds.filter((id) => id !== parsed.chatId);
    }
    try {
      ws.serializeAttachment(attachment satisfies SocketAttachment);
      ws.send(JSON.stringify({ type: 'ping' } satisfies RealtimeEvent));
    } catch {
      // ulanish yopilgan
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean): Promise<void> {
    const attachment = attachmentOf(ws);
    try {
      ws.serializeAttachment(null);
    } catch {
      // yopilgan socketda attachment o'chirib bo'lmasligi mumkin
    }
    if (!attachment) return;
    try {
      await execute(db(this.env), 'UPDATE nuri.users SET is_online = 0 WHERE id = ?', [
        String(attachment.userId),
      ]);
    } catch (error) {
      console.error('Failed to update presence', error);
    }
    this.broadcast(
      { type: 'presence', userId: attachment.userId, online: false, lastSeen: new Date().toISOString() },
      { excludeUserId: attachment.userId },
    );
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    console.error('WebSocket error', error);
    try {
      ws.close(1011, 'Internal error');
    } catch {
      // allaqachon yopilgan
    }
  }

  async alarm(): Promise<void> {
    for (const ws of this.state.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) {
        try {
          ws.serializeAttachment(null);
          ws.close(1000, 'stale connection');
        } catch {
          // ignore
        }
      }
    }
    if (this.state.getWebSockets().length > 0) {
      await this.state.storage.setAlarm(Date.now() + 5 * 60 * 1000);
    }
  }
}

/** REST handlerlar realtime hodisalarni shu yordamchi orqali nashr qiladi. */
export async function publish(env: Env, event: RealtimeEvent, options: PublishOptions = {}): Promise<void> {
  try {
    const namespace = env.REALTIME;
    const stub = namespace.get(namespace.idFromName('global'));
    const response = await stub.fetch('https://realtime/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': internalSecret(env),
      },
      body: JSON.stringify({ event, ...options }),
    });
    if (!response.ok) console.error('Realtime publish failed', response.status);
  } catch (error) {
    // realtime xatoligi asosiy so'rovni buzmasligi kerak
    console.error('Realtime publish error', error);
  }
}
