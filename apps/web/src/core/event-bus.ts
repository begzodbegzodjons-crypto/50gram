/**
 * Featurelar o'rtasidagi yagona ochiq xabar kanali.
 * Modullar bir-birining ichki fayllarini import qilmaydi, faqat bus orqali xabar almashadi.
 */
import type { FeatureEventMap, Unsubscribe } from '@50gram/shared';

type Handler<K extends keyof FeatureEventMap> = (payload: FeatureEventMap[K]) => void;

class TypedEventBus {
  private readonly handlers = new Map<keyof FeatureEventMap, Set<(payload: never) => void>>();

  on<K extends keyof FeatureEventMap>(event: K, handler: Handler<K>): Unsubscribe {
    const bucket = this.handlers.get(event) ?? new Set<(payload: never) => void>();
    bucket.add(handler as (payload: never) => void);
    this.handlers.set(event, bucket);
    return () => {
      bucket.delete(handler as (payload: never) => void);
      if (bucket.size === 0) this.handlers.delete(event);
    };
  }

  emit<K extends keyof FeatureEventMap>(event: K, payload: FeatureEventMap[K]): void {
    const bucket = this.handlers.get(event);
    if (!bucket) return;
    for (const handler of [...bucket]) {
      try {
        (handler as Handler<K>)(payload);
      } catch (error) {
        console.error(`[feature-bus] ${String(event)} handler failed`, error);
      }
    }
  }
}

export const featureBus = new TypedEventBus();
