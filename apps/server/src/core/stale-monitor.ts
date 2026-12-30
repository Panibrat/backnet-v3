import type { PointRegistry } from './point-registry';

/** Periodically marks silent points as stale. Returns a function that stops the monitor. */
export function startStaleMonitor(registry: PointRegistry, intervalMs = 5000): () => void {
  const timer = setInterval(() => {
    registry.checkStale();
  }, intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
