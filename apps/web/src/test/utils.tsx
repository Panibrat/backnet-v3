import type { PointDto, PublicUser } from '@backnet/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { App } from '../App';
import { AuthProvider } from '../auth/auth-context';
import '../i18n';

export const writer: PublicUser = {
  id: 1,
  username: 'oleksandr',
  isAdmin: true,
  canWrite: true,
  routes: [],
};
export const viewer: PublicUser = { ...writer, id: 2, username: 'mama', canWrite: false };

export function point(overrides: Partial<PointDto> & Pick<PointDto, 'id' | 'name'>): PointDto {
  return {
    deviceId: 'sim',
    kind: 'sensor',
    access: 'r',
    trended: false,
    value: null,
    ...overrides,
  };
}

export const value = (
  pointId: string,
  v: number | boolean | string,
  quality: 'good' | 'stale' | 'bad' | 'offline' = 'good',
) => ({ pointId, value: v, ts: 1_700_000_000_000, quality });

export const fixturePoints: PointDto[] = [
  point({
    id: 'sim.room-temp',
    name: 'Room temperature',
    unit: '°C',
    precision: 1,
    group: 'climate',
    zone: 'living',
    value: value('sim.room-temp', 22.6),
  }),
  point({
    id: 'sim.room-setpoint',
    name: 'Room setpoint',
    kind: 'number',
    access: 'rw',
    unit: '°C',
    min: 15,
    max: 26,
    group: 'climate',
    value: value('sim.room-setpoint', 21),
  }),
  point({
    id: 'sim.supply-temp',
    name: 'Supply temperature',
    unit: '°C',
    precision: 1,
    group: 'heating',
    value: value('sim.supply-temp', 44),
  }),
  point({
    id: 'sim.pump',
    name: 'Pump running',
    kind: 'binary_sensor',
    group: 'heating',
    value: value('sim.pump', false),
  }),
  point({
    id: 'sim.gate',
    name: 'Gate',
    kind: 'switch',
    access: 'rw',
    group: 'gate',
    value: value('sim.gate', false),
  }),
];

export interface FakeResponse {
  status?: number;
  body?: unknown;
}
export type FakeRoute = FakeResponse | ((body: unknown) => FakeResponse);

export interface RecordedCall {
  method: string;
  url: string;
  body: unknown;
}

/** Replaces fetch with a fake server. Keys look like "GET /api/points". */
export function fakeServer(routes: Record<string, FakeRoute>) {
  const calls: RecordedCall[] = [];
  const handler = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? 'GET';
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });

    const route = routes[`${method} ${url}`];
    if (route === undefined) throw new Error(`unexpected request: ${method} ${url}`);
    const { status = 200, body: responseBody } = typeof route === 'function' ? route(body) : route;
    return Promise.resolve(
      new Response(responseBody === undefined ? null : JSON.stringify(responseBody), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  };
  vi.stubGlobal('fetch', vi.fn(handler));
  return { calls };
}

export const renderApp = (route = '/') => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};
