import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeHandlers } from './realtime/socket';
import * as realtime from './realtime/socket';
import { usePointsStore } from './store/points-store';
import {
  fakeServer,
  fixturePoints,
  renderApp,
  value,
  viewer,
  writer,
  type FakeRoute,
} from './test/utils';

vi.mock('./realtime/socket', () => ({ startRealtime: vi.fn(() => vi.fn()) }));

const handlers = (): RealtimeHandlers => {
  const call = vi.mocked(realtime.startRealtime).mock.calls.at(-1);
  if (call === undefined) throw new Error('realtime was not started');
  return call[0];
};

const signedIn = (user = writer, extra: Record<string, FakeRoute> = {}) =>
  fakeServer({
    'GET /api/auth/me': { body: { user } },
    'GET /api/points': { body: fixturePoints },
    ...extra,
  });

beforeEach(() => {
  usePointsStore.getState().reset();
  vi.mocked(realtime.startRealtime).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('login', () => {
  it('redirects an anonymous visitor to the login form', async () => {
    fakeServer({ 'GET /api/auth/me': { status: 401, body: { error: 'unauthorized' } } });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'BackNet' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Ім'я користувача/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Пароль/)).toBeInTheDocument();
  });

  it('signs in and shows the points', async () => {
    fakeServer({
      'GET /api/auth/me': { status: 401, body: { error: 'unauthorized' } },
      'POST /api/auth/login': { body: { user: writer } },
      'GET /api/points': { body: fixturePoints },
    });
    renderApp('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Ім'я користувача/), 'oleksandr');
    await user.type(screen.getByLabelText(/Пароль/), 'a-long-enough-password');
    await user.click(screen.getByRole('button', { name: 'Увійти' }));

    expect(await screen.findByRole('heading', { name: 'Клімат' })).toBeInTheDocument();
    expect(screen.getByText('oleksandr')).toBeInTheDocument();
  });

  it('shows an error and clears the password after a failed login', async () => {
    fakeServer({
      'GET /api/auth/me': { status: 401, body: { error: 'unauthorized' } },
      'POST /api/auth/login': { status: 401, body: { error: 'invalid username or password' } },
    });
    renderApp('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Ім'я користувача/), 'oleksandr');
    await user.type(screen.getByLabelText(/Пароль/), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Увійти' }));

    expect(await screen.findByText("Невірне ім'я користувача або пароль")).toBeInTheDocument();
    expect(screen.getByLabelText(/Пароль/)).toHaveValue('');
  });

  it('tells the user how long to wait when throttled', async () => {
    fakeServer({
      'GET /api/auth/me': { status: 401, body: { error: 'unauthorized' } },
      'POST /api/auth/login': {
        status: 429,
        body: { error: 'too many attempts', retryAfterSec: 120 },
      },
    });
    renderApp('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Ім'я користувача/), 'oleksandr');
    await user.type(screen.getByLabelText(/Пароль/), 'x');
    await user.click(screen.getByRole('button', { name: 'Увійти' }));
    expect(await screen.findByText(/Спробуйте через 120 с/)).toBeInTheDocument();
  });
});

describe('points page', () => {
  it('groups points under translated headings and formats values', async () => {
    signedIn();
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Клімат' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Опалення' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ворота' })).toBeInTheDocument();

    const temp = screen.getByRole('article', { name: 'Room temperature' });
    expect(within(temp).getByText('22.6')).toBeInTheDocument();
    expect(within(temp).getByText('Вітальня')).toBeInTheDocument();
    const pump = screen.getByRole('article', { name: 'Pump running' });
    expect(within(pump).getByText('Вимкнено')).toBeInTheDocument();
  });

  it('starts the live connection only after the list has loaded', async () => {
    signedIn();
    renderApp('/');
    await screen.findByRole('heading', { name: 'Клімат' });
    expect(realtime.startRealtime).toHaveBeenCalledTimes(1);
  });

  it('updates a value when the server pushes it', async () => {
    signedIn();
    renderApp('/');
    await screen.findByRole('heading', { name: 'Клімат' });

    act(() => {
      handlers().onValues([value('sim.room-temp', 25.1)]);
    });
    const temp = screen.getByRole('article', { name: 'Room temperature' });
    expect(within(temp).getByText('25.1')).toBeInTheDocument();
  });

  it('marks a stale value so it is not mistaken for a current one', async () => {
    signedIn();
    renderApp('/');
    await screen.findByRole('heading', { name: 'Клімат' });
    const temp = screen.getByRole('article', { name: 'Room temperature' });
    expect(within(temp).queryByText('Застаріле')).not.toBeInTheDocument();

    act(() => {
      handlers().onValues([value('sim.room-temp', 22.6, 'stale')]);
    });
    expect(within(temp).getByText('Застаріле')).toBeInTheDocument();
  });

  it('shows the connection state', async () => {
    signedIn();
    renderApp('/');
    await screen.findByRole('heading', { name: 'Клімат' });
    expect(screen.getByText('Підключення…')).toBeInTheDocument();
    act(() => {
      handlers().onConnection('online');
    });
    expect(screen.getByText('Наживо')).toBeInTheDocument();
    act(() => {
      handlers().onConnection('offline');
    });
    expect(screen.getByText("Немає зв'язку")).toBeInTheDocument();
  });

  it('shows a helpful message when the user has no points', async () => {
    fakeServer({ 'GET /api/auth/me': { body: { user: viewer } }, 'GET /api/points': { body: [] } });
    renderApp('/');
    expect(await screen.findByText(/Немає доступних точок/)).toBeInTheDocument();
  });

  it('offers a retry when the list cannot be loaded', async () => {
    let attempts = 0;
    fakeServer({
      'GET /api/auth/me': { body: { user: writer } },
      'GET /api/points': () => {
        attempts += 1;
        return attempts === 1 ? { status: 500, body: { error: 'boom' } } : { body: fixturePoints };
      },
    });
    renderApp('/');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Спробувати ще раз' }));
    expect(await screen.findByRole('heading', { name: 'Клімат' })).toBeInTheDocument();
  });

  it('returns to the login page when the live connection reports an expired session', async () => {
    signedIn();
    renderApp('/');
    await screen.findByRole('heading', { name: 'Клімат' });
    act(() => {
      handlers().onUnauthorized();
    });
    expect(await screen.findByLabelText(/Ім'я користувача/)).toBeInTheDocument();
  });

  it('signs out', async () => {
    signedIn(writer, { 'POST /api/auth/logout': { body: { ok: true } } });
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Клімат' });
    await user.click(screen.getByRole('button', { name: 'Вийти' }));
    expect(await screen.findByLabelText(/Ім'я користувача/)).toBeInTheDocument();
  });

  it('closes the live connection when leaving the page', async () => {
    signedIn(writer, { 'POST /api/auth/logout': { body: { ok: true } } });
    const stop = vi.fn();
    vi.mocked(realtime.startRealtime).mockReturnValueOnce(stop);
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Клімат' });
    await user.click(screen.getByRole('button', { name: 'Вийти' }));
    await waitFor(() => {
      expect(stop).toHaveBeenCalled();
    });
  });
});

describe('writing', () => {
  it('shows no controls to a user without the write permission', async () => {
    signedIn(viewer);
    renderApp('/');
    await screen.findByRole('heading', { name: 'Клімат' });
    expect(screen.queryByRole('button', { name: 'Застосувати' })).not.toBeInTheDocument();
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Змінити стан/)).not.toBeInTheDocument();
  });

  it('shows controls only for writable points', async () => {
    signedIn();
    renderApp('/');
    await screen.findByRole('heading', { name: 'Клімат' });
    const setpoint = screen.getByRole('article', { name: 'Room setpoint' });
    expect(within(setpoint).getByRole('slider')).toBeInTheDocument();
    const temp = screen.getByRole('article', { name: 'Room temperature' });
    expect(within(temp).queryByRole('slider')).not.toBeInTheDocument();
  });

  it('sends the new setpoint and confirms it', async () => {
    const { calls } = signedIn(writer, {
      'POST /api/points/sim.room-setpoint/write': { body: { ok: true } },
    });
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Клімат' });
    const card = screen.getByRole('article', { name: 'Room setpoint' });

    const apply = within(card).getByRole('button', { name: 'Застосувати' });
    expect(apply).toBeDisabled();
    await user.click(within(card).getByRole('button', { name: 'Збільшити' }));
    expect(apply).toBeEnabled();
    await user.click(apply);

    expect(await screen.findByText('Збережено')).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith('/write'))?.body).toEqual({ value: 22 });
  });

  it('does not go beyond the allowed range', async () => {
    signedIn(writer, { 'POST /api/points/sim.room-setpoint/write': { body: { ok: true } } });
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Клімат' });
    act(() => {
      handlers().onValues([value('sim.room-setpoint', 26)]);
    });
    const card = screen.getByRole('article', { name: 'Room setpoint' });
    expect(within(card).getByRole('button', { name: 'Збільшити' })).toBeDisabled();
    await user.click(within(card).getByRole('button', { name: 'Зменшити' }));
    expect(within(card).getByRole('button', { name: 'Застосувати' })).toBeEnabled();
  });

  it.each([
    [
      'the server is read-only',
      { status: 403, body: { error: 'x', reason: 'read-only-mode' } },
      /режимі «лише перегляд»/,
    ],
    [
      'the value is out of range',
      { status: 422, body: { error: 'x', reason: 'out-of-range' } },
      /поза допустимим діапазоном/,
    ],
    [
      'the device does not answer',
      { status: 502, body: { error: 'x', reason: 'driver-error' } },
      /Пристрій не відповів/,
    ],
    [
      'the user writes too often',
      { status: 429, body: { error: 'x', retryAfterSec: 40 } },
      /Спробуйте через 40 с/,
    ],
  ])('explains in words why a write failed when %s', async (_name, response, message) => {
    signedIn(writer, { 'POST /api/points/sim.room-setpoint/write': response });
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Клімат' });
    const card = screen.getByRole('article', { name: 'Room setpoint' });
    await user.click(within(card).getByRole('button', { name: 'Збільшити' }));
    await user.click(within(card).getByRole('button', { name: 'Застосувати' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('keeps the chosen value after a failed write so the user can retry', async () => {
    signedIn(writer, {
      'POST /api/points/sim.room-setpoint/write': {
        status: 502,
        body: { error: 'x', reason: 'driver-error' },
      },
    });
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Клімат' });
    const card = screen.getByRole('article', { name: 'Room setpoint' });
    await user.click(within(card).getByRole('button', { name: 'Збільшити' }));
    await user.click(within(card).getByRole('button', { name: 'Застосувати' }));
    await screen.findByText(/Пристрій не відповів/);
    expect(within(card).getByRole('button', { name: 'Застосувати' })).toBeEnabled();
  });

  it('toggles a switch by sending a boolean', async () => {
    const { calls } = signedIn(writer, {
      'POST /api/points/sim.gate/write': { body: { ok: true } },
    });
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Ворота' });
    await user.click(screen.getByLabelText(/Gate: Змінити стан/));
    expect(await screen.findByText('Збережено')).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith('/write'))?.body).toEqual({ value: true });
  });

  it('goes to the login page when a write finds the session expired', async () => {
    signedIn(writer, {
      'POST /api/points/sim.room-setpoint/write': {
        status: 401,
        body: { error: 'unauthorized' },
      },
    });
    renderApp('/');
    const user = userEvent.setup();
    await screen.findByRole('heading', { name: 'Клімат' });
    const card = screen.getByRole('article', { name: 'Room setpoint' });
    await user.click(within(card).getByRole('button', { name: 'Збільшити' }));
    await user.click(within(card).getByRole('button', { name: 'Застосувати' }));
    expect(await screen.findByLabelText(/Ім'я користувача/)).toBeInTheDocument();
  });
});
