/**
 * Typed REST client. Every endpoint from docs/API.md is implemented here.
 * Uses VITE_API_URL when configured and transparently falls back to the
 * localStorage demo adapter (also when the network is unavailable).
 */
import {
  API_ROUTES,
  type AppNotification,
  type AuthResponse,
  type Chat,
  type ChatType,
  type Comment,
  type ID,
  type LiveStreamDto,
  type MediaItem,
  type MediaKind,
  type Message,
  type MessageKind,
  type Page,
  type Post,
  type Reel,
  type Story,
  type UploadResult,
  type User,
} from '@50gram/shared';
import { createDemoAdapter } from './demo';
import {
  decryptLegacyMessageWithFallback,
  encryptLegacyMessage,
} from './legacy-crypto';

const rawUrl = (import.meta.env.VITE_API_URL ?? '').trim();
export const API_URL = rawUrl.replace(/\/+$/, '');

/**
 * Production SPA ochiladigan domen bilan bir Worker'dan keladi, shuning uchun
 * VITE_API_URL bo'sh bo'lsa ham barcha so'rovlar same-origin `/api/*` ga boradi.
 * Faqat mahalliy Vite dev serverida (DEV va bo'sh URL) eski demo rejimi ishlaydi.
 */
const demoOnlyInDev = import.meta.env.DEV && API_URL.length === 0;

function apiPath(path: string): string {
  return API_URL ? `${API_URL}${path}` : path;
}

const TOKEN_KEY = '50gram-access-token';
const REFRESH_KEY = '50gram-refresh-token';
const FOLLOW_KEY = '50gram-following';

/** Eski maydonlar bilan ishlashda shared tipining kengaytirilgan ko'rinishi. */
type LegacyMessage = Message & {
  legacyIv?: string;
  legacyEncrypted?: boolean;
  legacyKey?: string;
  replyMessage?: LegacyMessage;
};
type ChatWithKey = Chat & { encryptionKey?: string };

/** chats.list/create orqali olingan suhbat kalitlari (faqat xotirada, hech qayerga yozilmaydi). */
const chatKeys = new Map<ID, string>();

function rememberChatKey(chat: Chat): void {
  const key = (chat as ChatWithKey).encryptionKey;
  if (key) chatKeys.set(String(chat.id), key);
}

/** Eski shifrlangan xabarni ochadi; qolgan maydonlarni o'zgarishsiz saqlaydi. */
export async function decodeLegacyMessage(message: Message, depth = 0): Promise<Message> {
  const legacy = message as LegacyMessage;
  const decoded: LegacyMessage = { ...legacy };

  if (legacy.legacyEncrypted && legacy.legacyIv && message.body) {
    const chatId = String(message.chatId || '');
    // Xabardagi kalit yo'q bo'lsa, suhbat kalitini ishlatamiz; ikkisi ham mos
    // kelmasa eski qurilma kaliti sinab ko'riladi (eski ilova bilan bir xil tartib).
    const keyMaterial = legacy.legacyKey || chatKeys.get(chatId) || null;
    decoded.body = await decryptLegacyMessageWithFallback(
      message.body,
      legacy.legacyIv,
      chatId,
      keyMaterial,
    );
    // Ikki marta ochilmasligi uchun eski belgini o'chiramiz.
    decoded.legacyEncrypted = false;
  }

  // Javob qilingan xabar ham shifrlangan bo'lishi mumkin; uni ham ochamiz.
  if (legacy.replyMessage && depth < 2) {
    decoded.replyMessage = (await decodeLegacyMessage(legacy.replyMessage, depth + 1)) as LegacyMessage;
  }

  return decoded as Message;
}

let forceDemo = demoOnlyInDev;
const demo = createDemoAdapter();

export function isDemoMode(): boolean {
  return forceDemo;
}

export function websocketUrl(token: string): string {
  const pageOrigin =
    typeof location !== 'undefined' ? `${location.protocol}//${location.host}` : '';
  const base = API_URL || pageOrigin;
  return `${base.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(token)}`;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export function getTokens(): Tokens | null {
  try {
    const accessToken = localStorage.getItem(TOKEN_KEY);
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    return accessToken && refreshToken ? { accessToken, refreshToken } : null;
  } catch {
    return null;
  }
}

export function setTokens(response: Pick<AuthResponse, 'accessToken' | 'refreshToken'>): void {
  try {
    localStorage.setItem(TOKEN_KEY, response.accessToken);
    localStorage.setItem(REFRESH_KEY, response.refreshToken);
  } catch {
    /* ignore */
  }
}

export function clearTokens(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Eski `nuri_session` cookie'sini yangi JWT'ga almashtiradi (qayta login shart emas).
 * 401 — cookie yo'q yoki muddati tugagan: xatolik tashlamay, oddiygina null qaytaradi.
 */
export async function legacySession(): Promise<AuthResponse | null> {
  if (forceDemo) return null;
  try {
    const response = await fetch(apiPath('/api/auth/legacy-session'), {
      method: 'POST',
      credentials: 'include',
    });
    if (!response.ok) return null;
    const data = (await response.json()) as AuthResponse | null;
    if (!data || typeof data.accessToken !== 'string' || typeof data.refreshToken !== 'string') {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function readFollowing(): ID[] {
  try {
    const raw = localStorage.getItem(FOLLOW_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is ID => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeFollowing(ids: ID[]): void {
  try {
    localStorage.setItem(FOLLOW_KEY, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function parseError(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as { error?: { code?: string; message?: string } };
    return new ApiError(
      body.error?.code ?? 'UNKNOWN',
      response.status,
      body.error?.message ?? 'So\'rov bajarilmadi. Iltimos, qayta urining.',
    );
  } catch {
    return new ApiError('UNKNOWN', response.status, 'So\'rov bajarilmadi. Iltimos, qayta urining.');
  }
}

async function refreshRequest(refreshToken: string): Promise<AuthResponse> {
  let response: Response;
  try {
    response = await fetch(apiPath(API_ROUTES.refresh), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
  } catch {
    throw new ApiError('NETWORK', 0, 'Tarmoq bilan bog\'lanib bo\'lmadi');
  }
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as AuthResponse;
}

async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const tokens = getTokens();
  if (tokens?.accessToken) headers.set('Authorization', `Bearer ${tokens.accessToken}`);

  let response: Response;
  try {
    response = await fetch(apiPath(path), { ...init, headers });
  } catch {
    throw new ApiError('NETWORK', 0, 'Tarmoq bilan bog\'lanib bo\'lmadi');
  }

  if (response.status === 401 && retry && tokens?.refreshToken) {
    try {
      const fresh = await refreshRequest(tokens.refreshToken);
      setTokens(fresh);
      return await request<T>(path, init, false);
    } catch {
      clearTokens();
    }
  }

  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/**
 * Faqat mahalliy dev serverda demo rejimiga o'tamiz. Production'da bitta
 * vaqtinchalik 500 ham butun ilovani demo ma'lumotlarga o'tkazib yubormasligi
 * kerak — aks holda haqiqiy xabarlar/xatlar yo'q bo'lib ko'rinadi.
 */
async function call<T>(
  remote: () => Promise<unknown>,
  fallback: () => Promise<T>,
  fallbackOn404 = false,
): Promise<T> {
  if (forceDemo) return fallback();
  if (!demoOnlyInDev) return (await remote()) as T;
  try {
    return (await remote()) as T;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 0 || error.status >= 500)) {
      forceDemo = true;
      return fallback();
    }
    if (fallbackOn404 && error instanceof ApiError && error.status === 404) {
      return fallback();
    }
    throw error;
  }
}

const postJson = (body: unknown): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body),
});

const patchJson = (body: unknown): RequestInit => ({
  method: 'PATCH',
  body: JSON.stringify(body),
});

export interface ChatSettings {
  muted: boolean;
  pinned: boolean;
  archived: boolean;
}

export interface ApiClient {
  health(): Promise<{ status: string; version: string; time: string }>;
  /** Eski `nuri_session` cookie'sidan yangi sessiya olish. */
  legacySession(): Promise<AuthResponse | null>;
  auth: {
    requestOtp(phone: string): Promise<{ expiresIn: number; demoCode?: string }>;
    verifyOtp(phone: string, code: string): Promise<AuthResponse>;
    refresh(refreshToken: string): Promise<AuthResponse>;
  };
  users: {
    me(): Promise<User>;
    updateMe(patch: Partial<Pick<User, 'displayName' | 'username' | 'bio' | 'avatarUrl'>>): Promise<User>;
    search(q: string): Promise<User[]>;
    directory(cursor?: string | null, limit?: number): Promise<Page<User>>;
    get(id: ID): Promise<User>;
    saveContact(id: ID): Promise<{ saved: true }>;
    removeContact(id: ID): Promise<{ saved: false }>;
    follow(id: ID, following: boolean): Promise<{ following: boolean }>;
    isFollowing(id: ID): Promise<boolean>;
    /** Profil statistikasi — faqat serverdagi haqiqiy obunalar. */
    stats(id: ID): Promise<{ followers: number; following: number }>;
  };
  blocks: {
    list(): Promise<{ ids: ID[] }>;
    get(id: ID): Promise<{ blocked: boolean }>;
    set(id: ID, blocked: boolean): Promise<{ blocked: boolean }>;
  };
  chats: {
    list(): Promise<Chat[]>;
    create(input: { type: ChatType; title?: string; memberIds: ID[] }): Promise<Chat>;
    read(chatId: ID, messageId?: ID): Promise<{ ok: true }>;
    typing(chatId: ID, typing: boolean): Promise<{ ok: true }>;
    settings(chatId: ID): Promise<ChatSettings>;
    updateSettings(chatId: ID, patch: Partial<ChatSettings>): Promise<ChatSettings>;
    update(
      chatId: ID,
      patch: { title?: string; avatarUrl?: string | null; isPublic?: boolean; category?: string; handle?: string },
    ): Promise<Chat>;
    addMembers(chatId: ID, memberIds: ID[]): Promise<Chat>;
    hide(chatId: ID): Promise<{ ok: true }>;
  };
  messages: {
    list(chatId: ID, before?: ID, limit?: number): Promise<Message[]>;
    send(
      chatId: ID,
      input: { kind: MessageKind; body?: string; mediaUrl?: string; replyTo?: ID },
    ): Promise<Message>;
    update(id: ID, body: string, chatId?: ID, wasEncrypted?: boolean): Promise<Message>;
    remove(id: ID): Promise<{ ok: true }>;
    react(id: ID, emoji: string): Promise<Message>;
  };
  posts: {
    list(cursor?: string | null, limit?: number): Promise<Page<Post>>;
    create(input: { caption: string; media: MediaItem[]; location?: string }): Promise<Post>;
    remove(id: ID): Promise<{ ok: true }>;
    like(id: ID): Promise<{ liked: boolean; likesCount: number }>;
    comments(id: ID): Promise<Comment[]>;
    comment(id: ID, body: string): Promise<Comment>;
  };
  stories: {
    list(): Promise<Story[]>;
    create(input: { mediaUrl: string; kind: MediaKind; caption?: string }): Promise<Story>;
    view(id: ID): Promise<{ ok: true }>;
  };
  reels: {
    list(cursor?: string | null, limit?: number): Promise<Page<Reel>>;
    /** Ochiq platformalar + lokal yuklashlar aralash, har safar boshqacha tartib. */
    discover(cursor?: string | null, limit?: number, avoid?: string | null): Promise<Page<Reel>>;
    create(input: { videoUrl: string; caption: string; music?: string }): Promise<Reel>;
    like(id: ID): Promise<{ liked: boolean; likesCount: number }>;
    comments(id: ID): Promise<Comment[]>;
    comment(id: ID, body: string): Promise<Comment>;
  };
  notifications: {
    list(): Promise<AppNotification[]>;
    read(ids?: ID[]): Promise<{ ok: true }>;
  };
  push: {
    publicKey(): Promise<{ publicKey: string | null }>;
    subscribe(input: {
      endpoint: string;
      keys: { p256dh: string; auth: string };
      deviceId?: string;
    }): Promise<{ ok: true }>;
    unsubscribe(endpoint: string): Promise<{ ok: true }>;
  };
  uploads: {
    upload(file: File): Promise<UploadResult>;
  };
  live: {
    list(includeEnded?: boolean): Promise<{ streams: LiveStreamDto[] }>;
    create(input: {
      title: string;
      category?: string;
      conversationId?: string;
      coverUrl?: string;
    }): Promise<{ ok: true; stream: { id: string } }>;
    action(
      streamId: string,
      action:
        | 'like'
        | 'join_viewer'
        | 'leave_viewer'
        | 'comment'
        | 'gift'
        | 'add_guest'
        | 'remove_guest'
        | 'toggle_guest_mute'
        | 'delete_comment'
        | 'block_user'
        | 'unblock_user'
        | 'end',
      extra?: {
        content?: string;
        guestUserId?: string;
        commentId?: string;
        blockUserId?: string;
      },
    ): Promise<{ ok: true }>;
  };
}

export const api: ApiClient = {
  health: () => call(() => request(API_ROUTES.health), demo.health),
  legacySession,

  auth: {
    requestOtp: (phone) =>
      call(
        () => request(API_ROUTES.requestOtp, postJson({ phone })),
        () => demo.auth.requestOtp(phone),
      ),

    verifyOtp: async (phone, code) => {
      const response = await call(
        () => request(API_ROUTES.verifyOtp, postJson({ phone, code })),
        () => demo.auth.verifyOtp(phone, code),
      );
      setTokens(response);
      return response;
    },

    refresh: async (refreshToken) => {
      const response = await call(
        () => refreshRequest(refreshToken),
        () => demo.auth.refresh(refreshToken),
      );
      setTokens(response);
      return response;
    },
  },

  users: {
    me: () => call(() => request(API_ROUTES.me), demo.users.me),

    updateMe: (patch) =>
      call(
        () => request(API_ROUTES.me, { method: 'PATCH', body: JSON.stringify(patch) }),
        () => demo.users.updateMe(patch),
      ),

    search: (q) => {
      // Barcha qidiruv oynalari `@username` shaklini ham qabul qilishi kerak.
      const normalized = q.trim().replace(/^@+/, '');
      return call(
        () => request(`${API_ROUTES.users}/search?q=${encodeURIComponent(normalized)}`),
        () => demo.users.search(normalized),
      );
    },

    directory: async (cursor, limit = 30) => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (cursor) params.set('cursor', cursor);
      return call(
        () => request(`${API_ROUTES.users}/directory?${params}`),
        async () => ({ items: [] as User[], nextCursor: null }),
      );
    },

    get: (id) =>
      call(
        () => request(`${API_ROUTES.users}/${encodeURIComponent(id)}`),
        () => demo.users.get(id),
      ),

    saveContact: (id) =>
      call(
        () =>
          request(`${API_ROUTES.users}/${encodeURIComponent(id)}/contact`, {
            method: 'POST',
          }),
        async () => ({ saved: true as const }),
      ),

    removeContact: (id) =>
      call(
        () =>
          request(`${API_ROUTES.users}/${encodeURIComponent(id)}/contact`, {
            method: 'DELETE',
          }),
        async () => ({ saved: false as const }),
      ),

    follow: async (id, following) => {
      const response = await call(
        () =>
          request(`${API_ROUTES.users}/${encodeURIComponent(id)}/follow`, {
            method: following ? 'POST' : 'DELETE',
          }),
        () => demo.users.follow(id, following),
      );
      const current = readFollowing();
      writeFollowing(following ? [...new Set([...current, id])] : current.filter((x) => x !== id));
      return response;
    },

    isFollowing: async (id) => {
      const state = await call<{ following: boolean }>(
        () => request(`/api/users/${encodeURIComponent(id)}/follow`),
        () => Promise.resolve({ following: readFollowing().includes(id) }),
      );
      const following = state.following;
      const current = readFollowing();
      writeFollowing(
        following ? [...new Set([...current, id])] : current.filter((item) => item !== id),
      );
      return following;
    },

    stats: (id) =>
      call(
        () => request(`/api/users/${encodeURIComponent(id)}/stats`),
        () => Promise.resolve({ followers: 0, following: 0 }),
      ),
  },

  blocks: {
    list: () =>
      call(
        () => request('/api/blocks'),
        async () => ({ ids: [] as ID[] }),
      ),

    get: (id) =>
      call(
        () => request(`/api/blocks/${encodeURIComponent(id)}`),
        async () => ({ blocked: false }),
      ),

    set: (id, blocked) =>
      call(
        () =>
          request(`/api/blocks/${encodeURIComponent(id)}`, {
            method: blocked ? 'POST' : 'DELETE',
          }),
        async () => ({ blocked }),
      ),
  },

  chats: {
    list: async () => {
      const chats = await call<Chat[]>(() => request(API_ROUTES.chats), demo.chats.list);
      chats.forEach(rememberChatKey);
      // Suhbatlar ro'yxatidagi oxirgi xabar ham eski sxemada shifrlangan bo'lishi mumkin.
      return Promise.all(
        chats.map(async (chat) =>
          chat.lastMessage ? { ...chat, lastMessage: await decodeLegacyMessage(chat.lastMessage) } : chat,
        ),
      );
    },

    create: async (input) => {
      const chat = await call<Chat>(
        () => request(API_ROUTES.chats, postJson(input)),
        () => demo.chats.create(input),
      );
      rememberChatKey(chat);
      return chat;
    },

    read: (chatId, messageId) =>
      call(
        () => request(`${API_ROUTES.chats}/${encodeURIComponent(chatId)}/read`, postJson({ messageId })),
        () => demo.chats.read(chatId, messageId),
      ),

    typing: (chatId, typing) =>
      call(
        () =>
          request(`${API_ROUTES.chats}/${encodeURIComponent(chatId)}/typing`, postJson({ typing })),
        () => demo.chats.typing(chatId, typing),
      ),

    settings: (chatId) =>
      call(
        () => request(`${API_ROUTES.chats}/${encodeURIComponent(chatId)}/settings`),
        async () => ({ muted: false, pinned: false, archived: false }),
      ),

    updateSettings: (chatId, patch) =>
      call(
        () =>
          request(`${API_ROUTES.chats}/${encodeURIComponent(chatId)}/settings`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          }),
        async () => ({ muted: false, pinned: false, archived: false, ...patch }),
      ),

    update: async (chatId, patch) => {
      const chat = await call<Chat>(
        () =>
          request(`${API_ROUTES.chats}/${encodeURIComponent(chatId)}`, {
            method: 'PATCH',
            body: JSON.stringify(patch),
          }),
        async () => {
          const found = (await demo.chats.list()).find((item) => item.id === chatId);
          if (!found) throw new Error('Suhbat topilmadi');
          return { ...found, ...patch } as Chat;
        },
      );
      rememberChatKey(chat);
      return chat;
    },

    addMembers: async (chatId, memberIds) => {
      const chat = await call<Chat>(
        () =>
          request(`${API_ROUTES.chats}/${encodeURIComponent(chatId)}/members`, postJson({ memberIds })),
        async () => {
          const found = (await demo.chats.list()).find((item) => item.id === chatId);
          if (!found) throw new Error('Suhbat topilmadi');
          return found;
        },
      );
      rememberChatKey(chat);
      return chat;
    },

    hide: (chatId) =>
      call(
        () => request(`${API_ROUTES.chats}/${encodeURIComponent(chatId)}`, { method: 'DELETE' }),
        async () => ({ ok: true as const }),
      ),
  },

  messages: {
    list: async (chatId, before, limit = 50) => {
      const params = new URLSearchParams();
      if (before) params.set('before', before);
      params.set('limit', String(limit));
      const messages = await call<Message[]>(
        () => request(`${API_ROUTES.messages(chatId)}?${params.toString()}`),
        () => demo.messages.list(chatId, before, limit),
      );
      return Promise.all(messages.map((message) => decodeLegacyMessage(message)));
    },

    send: async (chatId, input) => {
      let payload: Record<string, unknown> = { ...input };
      let sentEncrypted = false;
      if (input.kind === 'text' && input.body) {
        const key = chatKeys.get(String(chatId));
        if (key) {
          try {
            const encrypted = await encryptLegacyMessage(input.body, key, String(chatId));
            payload = {
              ...input,
              body: encrypted.ciphertext,
              iv: encrypted.iv,
              isEncrypted: true,
            };
            sentEncrypted = true;
          } catch {
            // Web Crypto mavjud bo'lmasa, eski xatti-harakat saqlanadi.
          }
        }
      }
      const saved = await call<Message>(
        () => request(API_ROUTES.messages(chatId), postJson(payload)),
        () => demo.messages.send(chatId, input),
      );
      // Server ciphertext qaytarsa ham, foydalanuvchi o'z xabarini ochiq ko'radi.
      if (sentEncrypted && input.body) {
        return { ...saved, body: input.body, legacyEncrypted: false } as Message;
      }
      return saved;
    },

    update: async (id, body, chatId?, wasEncrypted = false) => {
      let payload: Record<string, unknown> = { body };
      if (wasEncrypted && chatId) {
        const key = chatKeys.get(String(chatId));
        if (key) {
          try {
            const encrypted = await encryptLegacyMessage(body, key, String(chatId));
            payload = { body: encrypted.ciphertext, iv: encrypted.iv, isEncrypted: true };
          } catch {
            // Web Crypto mavjud bo'lmasa, eski xatti-harakat saqlanadi.
          }
        }
      }
      const saved = await call<Message>(
        () => request(API_ROUTES.message(id), { method: 'PATCH', body: JSON.stringify(payload) }),
        () => demo.messages.update(id, body),
      );
      return decodeLegacyMessage(saved);
    },

    remove: (id) =>
      call(
        () => request(API_ROUTES.message(id), { method: 'DELETE' }),
        () => demo.messages.remove(id),
      ),

    react: async (id, emoji) => {
      const saved = await call<Message>(
        () => request(API_ROUTES.reactions(id), postJson({ emoji })),
        () => demo.messages.react(id, emoji),
      );
      return decodeLegacyMessage(saved);
    },
  },

  posts: {
    list: (cursor, limit = 10) => {
      const params = new URLSearchParams();
      if (cursor) params.set('cursor', cursor);
      params.set('limit', String(limit));
      return call(
        () => request(`/api/feed/posts?${params.toString()}`),
        () => demo.posts.list(cursor, limit),
      );
    },

    create: (input) =>
      call(
        () => request(API_ROUTES.posts, postJson(input)),
        () => demo.posts.create(input),
      ),

    remove: (id) =>
      call(
        () => request(API_ROUTES.post(id), { method: 'DELETE' }),
        () => demo.posts.remove(id),
      ),

    like: (id) =>
      call(
        () => request(`${API_ROUTES.post(id)}/like`, postJson({})),
        () => demo.posts.like(id),
      ),

    comments: (id) =>
      call(
        () => request(API_ROUTES.comments(id)),
        () => demo.posts.comments(id),
      ),

    comment: (id, body) =>
      call(
        () => request(API_ROUTES.comments(id), postJson({ body })),
        () => demo.posts.comment(id, body),
      ),
  },

  stories: {
    list: () => call(() => request(API_ROUTES.stories), demo.stories.list),

    create: (input) =>
      call(
        () => request(API_ROUTES.stories, postJson(input)),
        () => demo.stories.create(input),
      ),

    view: (id) =>
      call(
        () => request(`${API_ROUTES.stories}/${encodeURIComponent(id)}/view`, postJson({})),
        () => Promise.resolve({ ok: true as const }),
      ),
  },

  reels: {
    list: (cursor, limit = 10) => {
      const params = new URLSearchParams();
      if (cursor) params.set('cursor', cursor);
      params.set('limit', String(limit));
      return call(
        () => request(`${API_ROUTES.reels}?${params.toString()}`),
        () => demo.reels.list(cursor, limit),
      );
    },

    discover: (cursor, limit = 8, avoid) => {
      const params = new URLSearchParams();
      if (cursor) params.set('cursor', cursor);
      if (avoid) params.set('avoid', avoid);
      params.set('limit', String(limit));
      return call(
        () => request(`${API_ROUTES.reelsDiscover}?${params.toString()}`),
        () => demo.reels.list(cursor, limit),
      );
    },

    create: (input) =>
      call(
        () => request(API_ROUTES.reels, postJson(input)),
        () => demo.reels.create(input),
      ),

    like: (id) =>
      call(
        () => request(`${API_ROUTES.reel(id)}/like`, postJson({})),
        () => demo.reels.like(id),
      ),

    // Reel comments mirror the post-comment contract; demo mode supports them natively.
    comments: (id) =>
      call(
        () => request(`${API_ROUTES.reel(id)}/comments`),
        () => demo.reels.comments(id),
        true,
      ),

    comment: (id, body) =>
      call(
        () => request(`${API_ROUTES.reel(id)}/comments`, postJson({ body })),
        () => demo.reels.comment(id, body),
        true,
      ),
  },

  notifications: {
    list: () => call(() => request(API_ROUTES.notifications), demo.notifications.list),

    read: (ids) =>
      call(
        () => request(`${API_ROUTES.notifications}/read`, postJson({ ids })),
        () => demo.notifications.read(ids),
      ),
  },

  push: {
    publicKey: () =>
      call(
        () => request('/api/push/public-key'),
        async () => ({ publicKey: null }),
      ),

    subscribe: (input) =>
      call(
        () => request('/api/push/subscribe', postJson(input)),
        async () => ({ ok: true as const }),
      ),

    unsubscribe: (endpoint) =>
      call(
        () => request('/api/push/unsubscribe', postJson({ endpoint })),
        async () => ({ ok: true as const }),
      ),
  },

  uploads: {
    upload: (file) => {
      const form = new FormData();
      form.append('file', file);
      return call(
        () => request(API_ROUTES.uploads, { method: 'POST', body: form }),
        () => demo.uploads.upload(file),
      );
    },
  },

  live: {
    list: (includeEnded = false) =>
      call<{ streams: LiveStreamDto[] }>(
        () => request(`${API_ROUTES.live}${includeEnded ? '?includeEnded=1' : ''}`),
        () => Promise.resolve({ streams: [] }),
      ),

    create: (input) =>
      call(
        () => request(API_ROUTES.live, postJson(input)),
        () => Promise.resolve({ ok: true as const, stream: { id: '' } }),
      ),

    action: (streamId, action, extra = {}) =>
      call(
        () => request(API_ROUTES.live, patchJson({ streamId, action, ...extra })),
        () => Promise.resolve({ ok: true as const }),
      ),
  },
};
