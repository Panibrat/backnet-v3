import { describe, expect, it, vi } from 'vitest';
import { EventBus } from './event-bus';

describe('EventBus', () => {
  it('delivers events to all subscribers', () => {
    const bus = new EventBus<number>();
    const a = vi.fn();
    const b = vi.fn();
    bus.subscribe(a);
    bus.subscribe(b);
    bus.publish(1);
    expect(a).toHaveBeenCalledWith(1);
    expect(b).toHaveBeenCalledWith(1);
  });

  it('stops delivering after unsubscribe', () => {
    const bus = new EventBus<number>();
    const listener = vi.fn();
    const unsubscribe = bus.subscribe(listener);
    unsubscribe();
    bus.publish(1);
    expect(listener).not.toHaveBeenCalled();
  });

  it('isolates a throwing listener from the publisher and other listeners', () => {
    const onError = vi.fn();
    const bus = new EventBus<number>(onError);
    const boom = new Error('boom');
    bus.subscribe(() => {
      throw boom;
    });
    const healthy = vi.fn();
    bus.subscribe(healthy);

    expect(() => {
      bus.publish(1);
    }).not.toThrow();
    expect(healthy).toHaveBeenCalledWith(1);
    expect(onError).toHaveBeenCalledWith(boom);
  });
});
