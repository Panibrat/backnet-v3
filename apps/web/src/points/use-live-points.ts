import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/auth-context';
import { startRealtime } from '../realtime/socket';
import { usePointsStore } from '../store/points-store';

export type LoadState = 'loading' | 'ready' | 'error';

/**
 * Loads the point list and keeps values live while the signed-in shell is mounted, so
 * moving between pages does not reload anything.
 */
export function useLivePoints(): { load: LoadState; retry: () => void } {
  const { sessionExpired } = useAuth();
  const [load, setLoad] = useState<LoadState>('loading');
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setLoad('loading');
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let stopRealtime: (() => void) | undefined;
    const store = usePointsStore.getState();

    api.points().then(
      (points) => {
        if (cancelled) return;
        store.setPoints(points);
        setLoad('ready');
        // The live connection starts only after the list is loaded, so the first
        // snapshot always finds the points it refers to.
        stopRealtime = startRealtime({
          onValues: (values) => {
            usePointsStore.getState().applyValues(values);
          },
          onConnection: (state) => {
            usePointsStore.getState().setConnection(state);
          },
          onUnauthorized: sessionExpired,
        });
      },
      (error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) sessionExpired();
        else setLoad('error');
      },
    );

    return () => {
      cancelled = true;
      stopRealtime?.();
      usePointsStore.getState().reset();
    };
  }, [attempt, sessionExpired]);

  return { load, retry };
}
