export type EventHandler<T> = (event: T) => void;

/**
 * Minimal typed event bus. Each controller owns its own bus (no global state);
 * several ships may share a bus to allow a single subscription point.
 */
export class EventBus<TMap extends { [K in keyof TMap]: { type: K } }> {
  private readonly handlers = new Map<keyof TMap, Set<EventHandler<never>>>();
  private readonly anyHandlers = new Set<EventHandler<TMap[keyof TMap]>>();

  on<K extends keyof TMap>(type: K, handler: EventHandler<TMap[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as EventHandler<never>);
    return () => this.off(type, handler);
  }

  once<K extends keyof TMap>(type: K, handler: EventHandler<TMap[K]>): () => void {
    const off = this.on(type, (e) => {
      off();
      handler(e);
    });
    return off;
  }

  off<K extends keyof TMap>(type: K, handler: EventHandler<TMap[K]>): void {
    this.handlers.get(type)?.delete(handler as EventHandler<never>);
  }

  onAny(handler: EventHandler<TMap[keyof TMap]>): () => void {
    this.anyHandlers.add(handler);
    return () => this.anyHandlers.delete(handler);
  }

  emit<K extends keyof TMap>(event: TMap[K]): void {
    const set = this.handlers.get(event.type as keyof TMap);
    if (set) for (const h of [...set]) (h as EventHandler<TMap[K]>)(event);
    for (const h of [...this.anyHandlers]) h(event);
  }

  clear(): void {
    this.handlers.clear();
    this.anyHandlers.clear();
  }
}
