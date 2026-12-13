/**
 * 50gram real-vaqt hodisa magistrali (client-side).
 * SyncProvider uzun-poll orqali yangilanishlarni oladi va window CustomEvent
 * sifatida tarqatadi. Har qanday komponent obuna bo'lishi mumkin.
 */
export type SyncMessageEvent = import("@/lib/data").MessageView[];
export type SyncChatsEvent = { chats: import("@/lib/data").ChatSummary[]; unread: number };
export type SyncCallEvent = { call: Record<string, unknown> | null };
export type SyncSignalsEvent = {
  scope: "qongiroq" | "jonli";
  id: number;
  signals: Array<{ id: number; kind: string; from: number; payload: unknown }>;
  since: number;
};
export type SyncRoomEvent = {
  callId: number;
  status: string;
  duration: number;
  participants: Array<{ userId: number; status: string }>;
};
export type SyncLiveStatusEvent = { streamId: number; status: string };

export function g50Emit(name: string, detail: unknown): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

/** Obuna — cleanup funksiyasini qaytaradi. */
export function g50On<T>(name: string, handler: (detail: T) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const listener = (event: Event) => handler((event as CustomEvent<T>).detail);
  window.addEventListener(name, listener);
  return () => window.removeEventListener(name, listener);
}
