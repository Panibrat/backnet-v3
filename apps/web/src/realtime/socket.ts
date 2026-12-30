import { pointValue, type PointValue } from '@backnet/shared';
import { io } from 'socket.io-client';
import { z } from 'zod';
import type { ConnectionState } from '../store/points-store';

export interface RealtimeHandlers {
  onValues: (values: PointValue[]) => void;
  onConnection: (state: ConnectionState) => void;
  /** The server rejected the session (expired, revoked, user disabled). */
  onUnauthorized: () => void;
}

const snapshotSchema = z.array(pointValue);

/** Opens the live connection. Returns a function that closes it. */
export function startRealtime(handlers: RealtimeHandlers): () => void {
  const socket = io({ transports: ['websocket'] });

  socket.on('connect', () => {
    handlers.onConnection('online');
  });
  socket.on('disconnect', () => {
    handlers.onConnection('offline');
  });
  socket.io.on('reconnect_attempt', () => {
    handlers.onConnection('connecting');
  });
  socket.on('connect_error', (error) => {
    if (error.message === 'unauthorized') handlers.onUnauthorized();
    else handlers.onConnection('offline');
  });

  socket.on('snapshot', (data: unknown) => {
    const parsed = snapshotSchema.safeParse(data);
    if (parsed.success) handlers.onValues(parsed.data);
  });
  socket.on('value', (data: unknown) => {
    const parsed = pointValue.safeParse(data);
    if (parsed.success) handlers.onValues([parsed.data]);
  });

  return () => {
    socket.removeAllListeners();
    socket.disconnect();
  };
}
