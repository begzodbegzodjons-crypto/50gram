import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  AppNotification,
  AuthResponse,
  Chat,
  ChatType,
  Comment,
  ID,
  MediaItem,
  MediaKind,
  Message,
  MessageKind,
  Post,
  Reel,
  RealtimeEvent,
  Story,
  UploadResult,
  User,
} from '@50gram/shared';
import {
  api,
  clearTokens,
  decodeLegacyMessage,
  getTokens,
  isDemoMode,
  setTokens,
  type Tokens,
} from '@/lib/api';
import { resetDemoData, subscribeDemoChannel } from '@/lib/demo';
import { connectRealtime, type RealtimeConnection } from '@/lib/realtime';
import { engine, getIdentity } from '@/runtime';

export type Theme = 'dark' | 'light';
export type ToastTone = 'info' | 'success' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

interface AppState {
  user: User | null;
  users: Record<ID, User>;
  tokens: Tokens | null;
  chats: Chat[];
  messages: Record<ID, Message[]>;
  selectedChatId: ID | null;
  posts: Post[];
  stories: Story[];
  reels: Reel[];
  reelsCursor: string | null;
  notifications: AppNotification[];
  theme: Theme;
  searchQuery: string;
  loading: boolean;
  typing: Record<ID, ID[]>;
  toasts: ToastItem[];
}

const THEME_KEY = '50gram-theme';
const LAST_REEL_KEY = '50gram-last-reel';

function lastReelId(): string | null {
  try {
    return sessionStorage.getItem(LAST_REEL_KEY);
  } catch {
    return null;
  }
}

function rememberReel(reel: Reel | undefined): void {
  try {
    if (reel) sessionStorage.setItem(LAST_REEL_KEY, reel.id);
  } catch {
    /* ignore */
  }
}

const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function initialTheme(): Theme {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    /* ignore */
  }
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

const initialState: AppState = {
  user: null,
  users: {},
  tokens: getTokens(),
  chats: [],
  messages: {},
  selectedChatId: null,
  posts: [],
  stories: [],
  reels: [],
  reelsCursor: null,
  notifications: [],
  theme: initialTheme(),
  searchQuery: '',
  loading: false,
  typing: {},
  toasts: [],
};

function mergeUsers(existing: Record<ID, User>, users: Array<User | undefined>): Record<ID, User> {
  const next = { ...existing };
  users.forEach((user) => {
    if (user) next[user.id] = user;
  });
  return next;
}

interface AppContextValue extends AppState {
  isDemo: boolean;
  requestOtp(phone: string): Promise<{ expiresIn: number; demoCode?: string }>;
  login(phone: string, code: string): Promise<void>;
  logout(): void;
  loadAll(): Promise<void>;
  selectChat(id: ID | null): void;
  loadMessages(chatId: ID): Promise<void>;
  loadOlderMessages(chatId: ID, before: ID): Promise<number>;
  sendMessage(
    chatId: ID,
    input: { kind: MessageKind; body?: string; mediaUrl?: string; replyTo?: ID },
  ): Promise<void>;
  editMessage(id: ID, body: string): Promise<void>;
  deleteMessage(id: ID): Promise<void>;
  reactMessage(id: ID, emoji: string): Promise<void>;
  createChat(input: { type: ChatType; title?: string; memberIds: ID[] }): Promise<Chat>;
  markRead(chatId: ID, messageId?: ID): Promise<void>;
  sendTyping(chatId: ID, typing: boolean): void;
  togglePostLike(id: ID): Promise<void>;
  createPost(input: { caption: string; media: MediaItem[]; location?: string }): Promise<void>;
  deletePost(id: ID): Promise<void>;
  loadComments(postId: ID): Promise<Comment[]>;
  addComment(postId: ID, body: string): Promise<Comment>;
  createStory(input: { mediaUrl: string; kind: MediaKind; caption?: string }): Promise<void>;
  markStoryViewed(id: ID): Promise<void>;
  toggleReelLike(id: ID): Promise<void>;
  createReel(input: { videoUrl: string; caption: string; music?: string }): Promise<void>;
  /** Cheksiz aralash reels lenti: keyingi sahifani qo'shadi. */
  loadMoreReels(): Promise<boolean>;
  /** Yangi random tartib bilan lentani boshidan qayta yuklaydi. */
  refreshReels(): Promise<void>;
  loadReelComments(id: ID): Promise<Comment[]>;
  addReelComment(id: ID, body: string): Promise<Comment>;
  markNotificationsRead(ids?: ID[]): Promise<void>;
  updateProfile(patch: Partial<Pick<User, 'displayName' | 'username' | 'bio' | 'avatarUrl'>>): Promise<void>;
  isFollowing(id: ID): Promise<boolean>;
  setFollowing(id: ID, following: boolean): Promise<void>;
  replyToStory(story: Story, body: string): Promise<void>;
  upload(file: File): Promise<UploadResult>;
  /** Ichki xabar oqimidan kelgan xabarlarga qo'shadi (takrorlanishning oldini oladi). */
  receiveP2PMessage(chatId: ID, message: Message): void;
  setTheme(theme: Theme): void;
  setSearchQuery(query: string): void;
  toast(message: string, tone?: ToastTone): void;
  dismissToast(id: string): void;
  resetDemo(): Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(initialState);
  const selectedChatRef = useRef<ID | null>(state.selectedChatId);
  const chatsRef = useRef<Chat[]>(state.chats);
  const typingTimers = useRef<Record<string, number>>({});
  const legacyCheckRef = useRef(false);
  const reelsCursorRef = useRef<string | null>(null);
  const reelsLoadingRef = useRef(false);

  const patch = useCallback((partial: Partial<AppState>) => {
    setState((current) => ({ ...current, ...partial }));
  }, []);

  const toast = useCallback((message: string, tone: ToastTone = 'info') => {
    const item: ToastItem = { id: uid('toast'), message, tone };
    setState((current) => ({ ...current, toasts: [...current.toasts.slice(-3), item] }));
    window.setTimeout(() => {
      setState((current) => ({ ...current, toasts: current.toasts.filter((t) => t.id !== item.id) }));
    }, 3800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setState((current) => ({ ...current, toasts: current.toasts.filter((t) => t.id !== id) }));
  }, []);

  useEffect(() => {
    selectedChatRef.current = state.selectedChatId;
  }, [state.selectedChatId]);

  useEffect(() => {
    chatsRef.current = state.chats;
  }, [state.chats]);

  useEffect(() => {
    reelsCursorRef.current = state.reelsCursor;
  }, [state.reelsCursor]);

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme;
    try {
      localStorage.setItem(THEME_KEY, state.theme);
    } catch {
      /* ignore */
    }
  }, [state.theme]);

  /** Fetch missing user objects referenced by feed/realtime payloads. */
  const expandUsers = useCallback(
    async (users: Record<ID, User>, objects: Array<{ user?: User } | { actor?: User }>): Promise<Record<ID, User>> => {
      const ids = new Set<ID>();
      objects.forEach((object) => {
        if ('user' in object && object.user) ids.add(object.user.id);
        if ('actor' in object && object.actor) ids.add(object.actor.id);
      });
      const missing = [...ids].filter((id) => id && /^\d+$/.test(id) && !users[id]);
      if (!missing.length) return users;
      const loaded = await Promise.allSettled(missing.map((id) => api.users.get(id)));
      return mergeUsers(
        users,
        loaded.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])),
      );
    },
    [],
  );

  const loadMessages = useCallback(async (chatId: ID) => {
    const messages = await api.messages.list(chatId);
    setState((current) => ({
      ...current,
      messages: { ...current.messages, [chatId]: messages },
      users: mergeUsers(
        current.users,
        messages.map((message) => message.sender),
      ),
    }));
  }, []);

  /** Eski yozishmalarni varaqalab oldinga qo'shadi (duplikatlar qo'shilmaydi). */
  const loadOlderMessages = useCallback(async (chatId: ID, before: ID) => {
    const older = await api.messages.list(chatId, before, 50);
    setState((current) => {
      const existing = current.messages[chatId] ?? [];
      const known = new Set(existing.map((message) => String(message.id)));
      const fresh = older.filter((message) => !known.has(String(message.id)));
      return {
        ...current,
        messages: { ...current.messages, [chatId]: [...fresh, ...existing] },
        users: mergeUsers(current.users, older.map((message) => message.sender)),
      };
    });
    return older.length;
  }, []);

  /**
   * Real-time uzilgan paytda yuborilgan xabarlarni qayta oladi. WS qayta
   * ulanganda va yangi suhbatdan xabar kelganda chaqiriladi.
   */
  const refreshIncoming = useCallback(async () => {
    try {
      const chatId = selectedChatRef.current;
      const [chats, messages] = await Promise.all([
        api.chats.list(),
        chatId ? api.messages.list(chatId) : Promise.resolve(null),
      ]);
      setState((current) => {
        let users = mergeUsers(current.users, [
          ...chats.flatMap((chat) => [chat.peer, ...(chat.members ?? []), chat.lastMessage?.sender]),
          ...(messages ?? []).map((message) => message.sender),
        ]);
        let nextMessages = current.messages;
        if (chatId && messages) {
          const byId = new Map(
            (current.messages[chatId] ?? []).map((message) => [String(message.id), message]),
          );
          messages.forEach((message) => byId.set(String(message.id), message));
          nextMessages = {
            ...current.messages,
            [chatId]: [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
          };
        }
        users = mergeUsers(
          users,
          Object.values(nextMessages).flatMap((list) => list.map((message) => message.sender)),
        );
        return { ...current, chats, users, messages: nextMessages };
      });
    } catch {
      // Keyingi qayta ulanish yoki navbatdagi so'rovda yana urinamiz.
    }
  }, []);

  /** O'qilgan belgisini faqat foydalanuvchi ko'rgan suhbatda yangilaydi. */
  const markRead = useCallback(async (chatId: ID, messageId?: ID) => {
    await api.chats.read(chatId, messageId);
    setState((current) => {
      const chat = current.chats.find((item) => item.id === chatId);
      if (!chat || chat.unreadCount === 0) return current;
      return {
        ...current,
        chats: current.chats.map((item) =>
          item.id === chatId ? { ...item, unreadCount: 0 } : item,
        ),
      };
    });
  }, []);

  const loadAll = useCallback(async () => {
    patch({ loading: true });
    // Bitta bo'lim xatolik bersa ham profil va suhbatlar yuklanishi kerak —
    // aks holda kiruvchi xabarlar ko'rinmay qoladi.
    const results = await Promise.allSettled([
      api.users.me(),
      api.chats.list(),
      api.posts.list(undefined, 30),
      api.stories.list(),
      api.reels.discover(undefined, 8, lastReelId()),
      api.notifications.list(),
    ]);
    const failed: string[] = [];
    const take = <T,>(index: number, name: string): T | undefined => {
      const result = results[index];
      if (result?.status === 'fulfilled') return result.value as T;
      failed.push(name);
      return undefined;
    };
    const user = take<User>(0, 'Profil');
    const chats = take<Chat[]>(1, 'Suhbatlar');
    const posts = take<Awaited<ReturnType<typeof api.posts.list>>>(2, 'Postlar');
    const stories = take<Story[]>(3, 'Hikoyalar');
    const reelsPage = take<Awaited<ReturnType<typeof api.reels.discover>>>(4, 'Reels');
    const notifications = take<AppNotification[]>(5, 'Bildirishnomalar');

    let users: Record<ID, User> = user ? { [user.id]: user } : {};
    chats?.forEach((chat) => {
      users = mergeUsers(users, [
        chat.peer,
        ...(chat.members ?? []),
        chat.lastMessage?.sender,
      ]);
    });
    users = await expandUsers(users, [
      ...(posts?.items ?? []),
      ...(stories ?? []),
      ...(reelsPage?.items ?? []),
      ...(notifications ?? []),
    ]);

    const withUsers = <T extends { user?: User; userId: ID }>(item: T): T => {
      const found = users[item.userId];
      return found && !item.user ? { ...item, user: found } : item;
    };

    patch({
      ...(user ? { user } : {}),
      ...(chats ? { chats } : {}),
      users,
      ...(posts ? { posts: posts.items.map(withUsers) } : {}),
      ...(stories ? { stories: stories.map(withUsers) } : {}),
      ...(reelsPage ? { reels: reelsPage.items.map(withUsers), reelsCursor: reelsPage.nextCursor } : {}),
      ...(notifications
        ? {
            notifications: notifications.map((notification) => ({
              ...notification,
              actor: notification.actor ?? users[notification.actorId],
            })),
          }
        : {}),
      loading: false,
    });
    rememberReel(reelsPage?.items[0]);
    if (failed.length > 0) toast(`${failed.join(', ')} yuklanmadi`, 'error');
  }, [expandUsers, patch, toast]);

  // Eski cookie bor-yo'qligini faqat bir marta tekshiramiz: token yo'q bo'lsa,
  // foydalanuvchini chiqarib yuborishdan oldin yangi sessiya olishga harakat qilamiz.
  useEffect(() => {
    if (legacyCheckRef.current) return;
    legacyCheckRef.current = true;
    if (isDemoMode() || getTokens()) return;
    void api
      .legacySession()
      .then((response) => {
        if (!response) return;
        setTokens(response);
        patch({ tokens: getTokens(), user: response.user });
      })
      .catch(() => undefined);
  }, [patch]);

  useEffect(() => {
    if (state.tokens) void loadAll();
    // Only re-run when a session starts (token value changes on login/logout).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.tokens?.accessToken]);

  // Demo state changes from other tabs refresh the whole view.
  useEffect(() => {
    if (!isDemoMode()) return;
    return subscribeDemoChannel((message) => {
      if (message.kind === 'state' && state.tokens) void loadAll();
    });
  }, [loadAll, state.tokens]);

  // Realtime events -> state.
  useEffect(() => {
    if (!state.tokens) return;
    let connection: RealtimeConnection | null = null;
    try {
      const applyEvent = (event: RealtimeEvent): void => {
        switch (event.type) {
          case 'message.new': {
            const mine = event.message.senderId === state.user?.id;
            setState((current) => {
              const list = current.messages[event.chatId] ?? [];
              const withoutTemp = mine
                ? list.filter((m) => !m.id.startsWith('tmp-') || m.senderId !== event.message.senderId)
                : list;
              if (withoutTemp.some((m) => m.id === event.message.id)) return current;
              const users = event.message.sender
                ? mergeUsers(current.users, [event.message.sender])
                : current.users;
              const known = current.chats.some((chat) => chat.id === event.chatId);
              let chats = current.chats.map((chat) =>
                chat.id === event.chatId
                  ? {
                      ...chat,
                      lastMessage: event.message,
                      updatedAt: event.message.createdAt,
                      unreadCount:
                        mine || selectedChatRef.current === event.chatId
                          ? chat.unreadCount
                          : chat.unreadCount + 1,
                    }
                  : chat,
              );
              // Yangi suhbatdan birinchi xabar kelganda serverdan qayta yuklashni
              // kutmasdan ham uni ro'yxat tepasida ko'rsatamiz.
              if (!known && !mine && event.message.sender && event.message.sender.id !== state.user?.id) {
                const placeholder: Chat = {
                  id: event.chatId,
                  type: 'direct',
                  title: null,
                  avatarUrl: null,
                  ownerId: null,
                  memberCount: 2,
                  lastMessage: event.message,
                  unreadCount: 1,
                  pinned: false,
                  createdAt: event.message.createdAt,
                  updatedAt: event.message.createdAt,
                  peer: event.message.sender,
                };
                chats = [placeholder, ...current.chats];
              }
              return {
                ...current,
                messages: { ...current.messages, [event.chatId]: [...withoutTemp, event.message] },
                users,
                chats,
              };
            });
            // Suhbat ro'yxatida yo'q (yangi yoki yashirilgan) chatdan xabar
            // kelsa, uni ko'rsatish uchun ro'yxatni qayta yuklaymiz.
            if (!mine && !chatsRef.current.some((chat) => chat.id === event.chatId)) {
              void refreshIncoming();
            }
            if (!mine && selectedChatRef.current !== event.chatId) {
              toast('Yangi xabar keldi 💬');
            }
            break;
          }
          case 'message.updated':
            setState((current) => ({
              ...current,
              messages: {
                ...current.messages,
                [event.chatId]: (current.messages[event.chatId] ?? []).map((m) =>
                  m.id === event.message.id ? event.message : m,
                ),
              },
            }));
            break;
          case 'message.deleted':
            setState((current) => ({
              ...current,
              messages: {
                ...current.messages,
                [event.chatId]: (current.messages[event.chatId] ?? []).filter(
                  (m) => m.id !== event.messageId,
                ),
              },
            }));
            break;
          case 'reaction.updated':
            setState((current) => ({
              ...current,
              messages: {
                ...current.messages,
                [event.chatId]: (current.messages[event.chatId] ?? []).map((m) =>
                  m.id === event.message.id ? event.message : m,
                ),
              },
            }));
            break;
          case 'chat.updated':
            // Qarshi tomon bo'sh direct chat ochganda u bizning ro'yxatga
            // qo'shilib qolmasligi kerak (faqat xabardan keyin ko'rinadi).
            if (event.chat.type === 'direct' && !event.chat.lastMessage) break;
            setState((current) => ({
              ...current,
              chats: current.chats.some((c) => c.id === event.chat.id)
                ? current.chats.map((c) => (c.id === event.chat.id ? event.chat : c))
                : [event.chat, ...current.chats],
            }));
            break;
          case 'presence':
            setState((current) => ({
              ...current,
              users: {
                ...current.users,
                [event.userId]: {
                  ...(current.users[event.userId] ?? ({
                    id: event.userId,
                    phone: '',
                    username: 'user',
                    displayName: 'Foydalanuvchi',
                    avatarUrl: null,
                    bio: null,
                    isVerified: false,
                    online: event.online,
                    lastSeen: event.lastSeen,
                    createdAt: new Date().toISOString(),
                  } as User)),
                  online: event.online,
                  lastSeen: event.lastSeen,
                },
              },
            }));
            break;
          case 'typing': {
            if (event.typing) {
              setState((current) => ({
                ...current,
                typing: {
                  ...current.typing,
                  [event.chatId]: [...new Set([...(current.typing[event.chatId] ?? []), event.userId])],
                },
              }));
              const key = `${event.chatId}:${event.userId}`;
              if (typingTimers.current[key]) window.clearTimeout(typingTimers.current[key]);
              typingTimers.current[key] = window.setTimeout(() => {
                setState((current) => ({
                  ...current,
                  typing: {
                    ...current.typing,
                    [event.chatId]: (current.typing[event.chatId] ?? []).filter(
                      (id) => id !== event.userId,
                    ),
                  },
                }));
              }, 3200);
            } else {
              setState((current) => ({
                ...current,
                typing: {
                  ...current.typing,
                  [event.chatId]: (current.typing[event.chatId] ?? []).filter(
                    (id) => id !== event.userId,
                  ),
                },
              }));
            }
            break;
          }
          case 'notification.new':
            setState((current) => ({
              ...current,
              notifications: [event.notification, ...current.notifications],
              users: event.notification.actor
                ? mergeUsers(current.users, [event.notification.actor])
                : current.users,
            }));
            toast(event.notification.body);
            break;
          case 'ping':
            break;
        }
      };
      connection = connectRealtime(
        state.tokens.accessToken,
        (raw: RealtimeEvent) => {
          // Eski xabarlar realtime orqali ham ciphertext keladi — darhol ochamiz.
          if ('message' in raw && raw.message) {
            void decodeLegacyMessage(raw.message).then((message) => applyEvent({ ...raw, message }));
            return;
          }
          applyEvent(raw);
        },
        () => void refreshIncoming(),
      );
    } catch {
      connection = null;
    }
    return () => connection?.close();
  }, [refreshIncoming, state.tokens, state.user?.id, toast]);

  // WS o'chib qolgan/publish xatolik bergan hollarda ham xabarlar yetib boradi.
  useEffect(() => {
    if (!state.tokens) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshIncoming();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [refreshIncoming, state.tokens?.accessToken]);

  const value = useMemo<AppContextValue>(
    () => ({
      ...state,
      isDemo: isDemoMode(),

      async requestOtp(phone) {
        return api.auth.requestOtp(phone);
      },

      async login(phone, code) {
        const response: AuthResponse = await api.auth.verifyOtp(phone, code);
        patch({ tokens: getTokens(), user: response.user });
        await loadAll();
      },

      logout() {
        clearTokens();
        setState((current) => ({
          ...current,
          tokens: null,
          user: null,
          users: {},
          chats: [],
          messages: {},
          selectedChatId: null,
          posts: [],
          stories: [],
          reels: [],
          reelsCursor: null,
          notifications: [],
        }));
      },

      loadAll,

      selectChat(id) {
        patch({ selectedChatId: id });
        if (id) void api.chats.read(id).catch(() => undefined);
      },

      loadMessages,
      loadOlderMessages,

      async sendMessage(chatId, input) {
        const me = state.user;
        if (!me) return;
        const tempId = uid('tmp');
        const optimistic: Message = {
          id: tempId,
          chatId,
          senderId: me.id,
          kind: input.kind,
          body: input.body ?? '',
          mediaUrl: input.mediaUrl ?? null,
          replyTo: input.replyTo ?? null,
          createdAt: new Date().toISOString(),
          editedAt: null,
          reactions: [],
          sender: me,
        };
        setState((current) => ({
          ...current,
          messages: {
            ...current.messages,
            [chatId]: [...(current.messages[chatId] ?? []), optimistic],
          },
          chats: current.chats.map((chat) =>
            chat.id === chatId
              ? { ...chat, lastMessage: optimistic, updatedAt: optimistic.createdAt }
              : chat,
          ),
        }));
        try {
          const saved = await api.messages.send(chatId, input);
          // Yangi kontent shifrlangan qurilma omboriga ham yoziladi va tengdoshlarga tarqatiladi.
          if (getIdentity()) {
            void engine
              .putRecord({
                type: 'message',
                scope: chatId,
                payload: {
                  text: input.body ?? '',
                  kind: input.kind,
                  replyTo: input.replyTo ?? null,
                },
              })
              .catch(() => undefined);
          }
          setState((current) => ({
            ...current,
            messages: {
              ...current.messages,
              [chatId]: (current.messages[chatId] ?? []).map((m) => (m.id === tempId ? saved : m)),
            },
            chats: current.chats.map((chat) =>
              chat.id === chatId ? { ...chat, lastMessage: saved, updatedAt: saved.createdAt } : chat,
            ),
          }));
        } catch (error) {
          setState((current) => ({
            ...current,
            messages: {
              ...current.messages,
              [chatId]: (current.messages[chatId] ?? []).filter((m) => m.id !== tempId),
            },
          }));
          toast(error instanceof Error ? error.message : 'Xabar yuborilmadi', 'error');
        }
      },

      async editMessage(id, body) {
        const found = Object.entries(state.messages)
          .flatMap(([chatId, list]) => list.map((message) => ({ chatId, message })))
          .find((entry) => entry.message.id === id);
        if (!found) return;
        setState((current) => ({
          ...current,
          messages: {
            ...current.messages,
            [found.chatId]: (current.messages[found.chatId] ?? []).map((m) =>
              m.id === id ? { ...m, body, editedAt: new Date().toISOString() } : m,
            ),
          },
        }));
        try {
          const saved = await api.messages.update(
            id,
            body,
            found.chatId,
            Boolean(found.message.legacyIv || found.message.legacyEncrypted),
          );
          setState((current) => ({
            ...current,
            messages: {
              ...current.messages,
              [found.chatId]: (current.messages[found.chatId] ?? []).map((m) =>
                m.id === id ? saved : m,
              ),
            },
          }));
        } catch (error) {
          toast(error instanceof Error ? error.message : 'Tahrir saqlanmadi', 'error');
        }
      },

      async deleteMessage(id) {
        const chatId = Object.entries(state.messages).find(([, list]) =>
          list.some((m) => m.id === id),
        )?.[0];
        if (!chatId) return;
        setState((current) => ({
          ...current,
          messages: {
            ...current.messages,
            [chatId]: (current.messages[chatId] ?? []).filter((m) => m.id !== id),
          },
        }));
        try {
          await api.messages.remove(id);
        } catch (error) {
          toast(error instanceof Error ? error.message : 'Xabar o\'chirilmadi', 'error');
          await loadMessages(chatId);
        }
      },

      async reactMessage(id, emoji) {
        const found = Object.entries(state.messages)
          .flatMap(([chatId, list]) => list.map((message) => ({ chatId, message })))
          .find((entry) => entry.message.id === id);
        if (!found || !state.user) return;
        const me = state.user;
        try {
          const saved = await api.messages.react(id, emoji);
          setState((current) => ({
            ...current,
            messages: {
              ...current.messages,
              [found.chatId]: (current.messages[found.chatId] ?? []).map((m) =>
                m.id === id ? saved : m,
              ),
            },
          }));
        } catch {
          // optimistic local reaction so the UI never feels broken
          setState((current) => ({
            ...current,
            messages: {
              ...current.messages,
              [found.chatId]: (current.messages[found.chatId] ?? []).map((m) => {
                if (m.id !== id) return m;
                const others = m.reactions.filter((r) => r.userId !== me.id);
                const already = m.reactions.some((r) => r.userId === me.id && r.emoji === emoji);
                return { ...m, reactions: already ? others : [...others, { userId: me.id, emoji }] };
              }),
            },
          }));
        }
      },

      async createChat(input) {
        const chat = await api.chats.create(input);
        patch({ chats: [chat, ...state.chats.filter((c) => c.id !== chat.id)] });
        return chat;
      },

      markRead,

      sendTyping(chatId, typing) {
        void api.chats.typing(chatId, typing).catch(() => undefined);
      },

      async togglePostLike(id) {
        const current = state.posts.find((post) => post.id === id);
        if (!current) return;
        const liked = !current.likedByMe;
        setState((before) => ({
          ...before,
          posts: before.posts.map((post) =>
            post.id === id
              ? {
                  ...post,
                  likedByMe: liked,
                  likesCount: Math.max(0, post.likesCount + (liked ? 1 : -1)),
                }
              : post,
          ),
        }));
        try {
          const result = await api.posts.like(id);
          setState((before) => ({
            ...before,
            posts: before.posts.map((post) =>
              post.id === id
                ? { ...post, likedByMe: result.liked, likesCount: result.likesCount }
                : post,
            ),
          }));
        } catch (error) {
          toast(error instanceof Error ? error.message : 'Yoqtirish saqlanmadi', 'error');
        }
      },

      async createPost(input) {
        const post = await api.posts.create(input);
        patch({ posts: [post, ...state.posts] });
        toast('Post nashr qilindi ✨', 'success');
      },

      async deletePost(id) {
        patch({ posts: state.posts.filter((post) => post.id !== id) });
        try {
          await api.posts.remove(id);
          toast('Post o\'chirildi');
        } catch (error) {
          toast(error instanceof Error ? error.message : 'Post o\'chirilmadi', 'error');
          await loadAll();
        }
      },

      async loadComments(postId) {
        const comments = await api.posts.comments(postId);
        const users = await expandUsers(state.users, comments);
        patch({ users });
        return comments;
      },

      async addComment(postId, body) {
        const comment = await api.posts.comment(postId, body);
        setState((current) => ({
          ...current,
          posts: current.posts.map((post) =>
            post.id === postId ? { ...post, commentsCount: post.commentsCount + 1 } : post,
          ),
        }));
        return comment;
      },

      async createStory(input) {
        const story = await api.stories.create(input);
        patch({ stories: [story, ...state.stories] });
        toast('Hikoya qo\'shildi ✨', 'success');
      },

      async markStoryViewed(id) {
        setState((current) => {
          const story = current.stories.find((item) => item.id === id);
          if (!story || story.viewedByMe) return current;
          return {
            ...current,
            stories: current.stories.map((item) =>
              item.id === id ? { ...item, viewedByMe: true } : item,
            ),
          };
        });
        try {
          await api.stories.view(id);
        } catch {
          // Ko'rish holati keyingi qayta yuklashda serverdan tiklanadi.
        }
      },

      async toggleReelLike(id) {
        const current = state.reels.find((reel) => reel.id === id);
        if (!current) return;
        const liked = !current.likedByMe;
        setState((before) => ({
          ...before,
          reels: before.reels.map((reel) =>
            reel.id === id
              ? { ...reel, likedByMe: liked, likesCount: Math.max(0, reel.likesCount + (liked ? 1 : -1)) }
              : reel,
          ),
        }));
        try {
          const result = await api.reels.like(id);
          setState((before) => ({
            ...before,
            reels: before.reels.map((reel) =>
              reel.id === id ? { ...reel, ...result } : reel,
            ),
          }));
        } catch (error) {
          toast(error instanceof Error ? error.message : 'Yoqtirish saqlanmadi', 'error');
        }
      },

      async createReel(input) {
        const reel = await api.reels.create(input);
        patch({ reels: [reel, ...state.reels] });
        toast('Reel nashr qilindi 🎬', 'success');
      },

      async loadMoreReels() {
        if (reelsLoadingRef.current) return false;
        reelsLoadingRef.current = true;
        try {
          const page = await api.reels.discover(reelsCursorRef.current, 6);
          if (!page.items.length && !page.nextCursor) return false;
          setState((current) => ({
            ...current,
            reels: [...current.reels, ...page.items],
            reelsCursor: page.nextCursor,
          }));
          return page.items.length > 0;
        } catch (error) {
          toast(error instanceof Error ? error.message : 'Reels yuklab bo\'lmadi', 'error');
          return false;
        } finally {
          reelsLoadingRef.current = false;
        }
      },

      async refreshReels() {
        if (reelsLoadingRef.current) return;
        reelsLoadingRef.current = true;
        try {
          const page = await api.reels.discover(undefined, 8, lastReelId());
          reelsCursorRef.current = page.nextCursor;
          patch({ reels: page.items, reelsCursor: page.nextCursor });
          rememberReel(page.items[0]);
        } catch (error) {
          toast(error instanceof Error ? error.message : 'Reels yangilanmadi', 'error');
        } finally {
          reelsLoadingRef.current = false;
        }
      },

      async loadReelComments(id) {
        const comments = await api.reels.comments(id);
        const users = await expandUsers(state.users, comments);
        patch({ users });
        return comments;
      },

      async addReelComment(id, body) {
        const comment = await api.reels.comment(id, body);
        setState((current) => ({
          ...current,
          reels: current.reels.map((reel) =>
            reel.id === id ? { ...reel, commentsCount: reel.commentsCount + 1 } : reel,
          ),
        }));
        return comment;
      },

      async markNotificationsRead(ids) {
        setState((current) => ({
          ...current,
          notifications: current.notifications.map((n) =>
            !ids || ids.includes(n.id) ? { ...n, isRead: true } : n,
          ),
        }));
        try {
          await api.notifications.read(ids);
        } catch {
          /* read state is already reflected locally */
        }
      },

      async updateProfile(profilePatch) {
        const updated = await api.users.updateMe(profilePatch);
        patch({ user: updated, users: { ...state.users, [updated.id]: updated } });
        toast('Profil yangilandi', 'success');
      },

      async isFollowing(id) {
        return api.users.isFollowing(id);
      },

      async setFollowing(id, following) {
        try {
          await api.users.follow(id, following);
          toast(following ? 'Obuna bo\'ldingiz' : 'Obunadan chiqdingiz', 'success');
        } catch (error) {
          toast(error instanceof Error ? error.message : 'Amal bajarilmadi', 'error');
        }
      },

      async replyToStory(story, body) {
        const existing = state.chats.find(
          (chat) => chat.type === 'direct' && chat.peer?.id === story.userId,
        );
        let chatId = existing?.id;
        if (!chatId) {
          const created = await api.chats.create({ type: 'direct', memberIds: [story.userId] });
          chatId = created.id;
          patch({ chats: [created, ...state.chats] });
        }
        await api.messages.send(chatId, { kind: 'text', body });
        toast('Javob yuborildi 💬', 'success');
      },

      upload(file) {
        return api.uploads.upload(file);
      },

      receiveP2PMessage(chatId, message) {
        setState((current) => {
          const existing = current.messages[chatId] ?? [];
          const sentAt = new Date(message.createdAt).getTime();
          const duplicate = existing.some((item) => {
            if (item.id === message.id) return true;
            const at = new Date(item.createdAt).getTime();
            return (
              item.senderId === message.senderId &&
              item.body === message.body &&
              Number.isFinite(at) &&
              Number.isFinite(sentAt) &&
              Math.abs(at - sentAt) < 5_000
            );
          });
          if (duplicate) return current;
          return {
            ...current,
            messages: { ...current.messages, [chatId]: [...existing, message] },
            chats: current.chats.map((chat) =>
              chat.id === chatId
                ? { ...chat, lastMessage: message, updatedAt: message.createdAt }
                : chat,
            ),
          };
        });
      },

      setTheme(theme) {
        patch({ theme });
      },

      setSearchQuery(query) {
        patch({ searchQuery: query });
      },

      toast,
      dismissToast,
      async resetDemo() {
        resetDemoData();
        await loadAll();
        toast('Demo ma\'lumotlari qayta tiklandi', 'success');
      },
    }),
    [state, patch, toast, dismissToast, loadAll, loadMessages, loadOlderMessages, markRead, expandUsers],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp faqat AppProvider ichida ishlatilishi mumkin');
  return context;
}
