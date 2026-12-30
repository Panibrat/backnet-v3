export type Listener<T> = (event: T) => void;

/**
 * Minimal synchronous pub/sub. A throwing listener never affects the publisher
 * or the other listeners; its error is passed to `onError`.
 */
export class EventBus<T> {
  private readonly listeners = new Set<Listener<T>>();
  private readonly onError: (error: unknown) => void;

  constructor(onError: (error: unknown) => void = () => undefined) {
    this.onError = onError;
  }

  subscribe(listener: Listener<T>): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(event: T): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (error) {
        this.onError(error);
      }
    }
  }
}
