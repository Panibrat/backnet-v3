import {
  apiError,
  historyResponse,
  okResponse,
  pointListResponse,
  sessionResponse,
  type HistoryResponse,
  type PointDto,
  type PublicUser,
} from '@backnet/shared';
import type { z } from 'zod';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly reason?: string,
    readonly retryAfterSec?: number,
  ) {
    super(message);
  }
}

async function request<T>(url: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    headers.set('content-type', 'application/json');
    response = await fetch(url, { credentials: 'same-origin', ...init, headers });
  } catch {
    throw new ApiError(0, 'network error', 'network');
  }

  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = apiError.safeParse(body);
    throw error.success
      ? new ApiError(response.status, error.data.error, error.data.reason, error.data.retryAfterSec)
      : new ApiError(response.status, response.statusText);
  }
  return schema.parse(body);
}

const post = (body?: unknown): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body ?? {}),
});

export const api = {
  async me(): Promise<PublicUser> {
    return (await request('/api/auth/me', sessionResponse)).user;
  },
  async login(username: string, password: string): Promise<PublicUser> {
    return (await request('/api/auth/login', sessionResponse, post({ username, password }))).user;
  },
  async logout(): Promise<void> {
    await request('/api/auth/logout', okResponse, post());
  },
  points(): Promise<PointDto[]> {
    return request('/api/points', pointListResponse);
  },
  history(pointId: string, from: number, to: number): Promise<HistoryResponse> {
    const query = new URLSearchParams({ from: String(from), to: String(to) });
    return request(
      `/api/points/${encodeURIComponent(pointId)}/history?${query.toString()}`,
      historyResponse,
    );
  },
  async write(pointId: string, value: number | boolean | string): Promise<void> {
    await request(`/api/points/${encodeURIComponent(pointId)}/write`, okResponse, post({ value }));
  },
};
