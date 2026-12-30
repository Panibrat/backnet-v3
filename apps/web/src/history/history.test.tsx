import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as realtime from '../realtime/socket';
import { usePointsStore } from '../store/points-store';
import { fakeServer, fixturePoints, point, renderApp, value, writer } from '../test/utils';

vi.mock('../realtime/socket', () => ({ startRealtime: vi.fn(() => vi.fn()) }));
// jsdom has no canvas: the chart itself is drawn by Chart.js and is not testable here.
vi.mock('react-chartjs-2', () => ({
  Line: (props: { 'aria-label'?: string }) => <div role="img" aria-label={props['aria-label']} />,
}));

const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;

const trended = point({
  id: 'sim.room-temp',
  name: 'Room temperature',
  unit: '°C',
  precision: 1,
  group: 'climate',
  trended: true,
  value: value('sim.room-temp', 22.6),
});
const points = [trended, ...fixturePoints.filter((item) => item.id !== trended.id)];

const historyUrl = (hours: number) =>
  `GET /api/points/sim.room-temp/history?from=${String(NOW - hours * HOUR)}&to=${String(NOW)}`;

const body = (buckets: unknown[]) => ({
  pointId: 'sim.room-temp',
  from: NOW - 24 * HOUR,
  to: NOW,
  bucketMs: 60_000,
  buckets,
});

const session = {
  'GET /api/auth/me': { body: { user: writer } },
  'GET /api/points': { body: points },
};

beforeEach(() => {
  usePointsStore.getState().reset();
  vi.mocked(realtime.startRealtime).mockClear();
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('history link', () => {
  it('is shown only on trended points', async () => {
    fakeServer(session);
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Історія: Room temperature' })).toHaveAttribute(
      'href',
      '/points/sim.room-temp/history',
    );
    expect(screen.getAllByRole('link', { name: /Історія/ })).toHaveLength(1);
  });
});

describe('history page', () => {
  it('shows the chart and the summary for the default period', async () => {
    const { calls } = fakeServer({
      ...session,
      [historyUrl(24)]: {
        body: body([
          { ts: NOW - 2 * 60_000, avg: 20, min: 19, max: 21, count: 2 },
          { ts: NOW - 60_000, avg: 24, min: 23, max: 25, count: 2 },
        ]),
      },
    });
    renderApp('/points/sim.room-temp/history');

    expect(await screen.findByRole('heading', { name: 'Room temperature' })).toBeInTheDocument();
    expect(
      await screen.findByRole('img', { name: 'Графік: Room temperature' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('За період: мін 19.0 °C, середнє 22.0 °C, макс 25.0 °C'),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/history?'))).toBe(true);
  });

  it('loads data again when the period changes', async () => {
    const bucket = [{ ts: NOW - 60_000, avg: 21, min: 21, max: 21, count: 1 }];
    const { calls } = fakeServer({
      ...session,
      [historyUrl(24)]: { body: body(bucket) },
      [historyUrl(6)]: { body: body(bucket) },
    });
    renderApp('/points/sim.room-temp/history');
    await screen.findByRole('img', { name: /Графік/ });

    await userEvent.setup().click(screen.getByRole('button', { name: '6 год' }));

    await waitFor(() => {
      expect(calls.map((call) => call.url)).toContain(historyUrl(6).replace('GET ', ''));
    });
    expect(screen.getByRole('button', { name: '6 год' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('says so when there is no data in the period', async () => {
    fakeServer({ ...session, [historyUrl(24)]: { body: body([]) } });
    renderApp('/points/sim.room-temp/history');
    expect(await screen.findByText('За цей період немає даних')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('offers a retry after a failed load', async () => {
    let fail = true;
    fakeServer({
      ...session,
      [historyUrl(24)]: () =>
        fail
          ? { status: 500, body: { error: 'boom' } }
          : { body: body([{ ts: NOW - 60_000, avg: 21, min: 21, max: 21, count: 1 }]) },
    });
    renderApp('/points/sim.room-temp/history');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Не вдалося завантажити історію')).toBeInTheDocument();

    fail = false;
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Спробувати ще раз' }));
    expect(await screen.findByRole('img', { name: /Графік/ })).toBeInTheDocument();
  });

  it('explains that a point without trend has no history', async () => {
    fakeServer(session);
    renderApp('/points/sim.supply-temp/history');
    expect(await screen.findByText('Для цієї точки історія не ведеться')).toBeInTheDocument();
  });

  it('reports an unknown point', async () => {
    fakeServer(session);
    renderApp('/points/nope/history');
    expect(
      await screen.findByText('Точку не знайдено або у вас немає до неї доступу'),
    ).toBeInTheDocument();
  });

  it('returns to the login form when the session has expired', async () => {
    fakeServer({
      ...session,
      [historyUrl(24)]: { status: 401, body: { error: 'unauthorized' } },
    });
    renderApp('/points/sim.room-temp/history');
    expect(await screen.findByLabelText(/Ім'я користувача/)).toBeInTheDocument();
  });
});
