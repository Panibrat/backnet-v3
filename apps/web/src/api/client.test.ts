import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeServer, fixturePoints, viewer } from '../test/utils';
import { api, ApiError } from './client';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api client', () => {
  it('parses the current user', async () => {
    fakeServer({ 'GET /api/auth/me': { body: { user: viewer } } });
    expect(await api.me()).toEqual(viewer);
  });

  it('sends credentials as JSON when logging in', async () => {
    const { calls } = fakeServer({ 'POST /api/auth/login': { body: { user: viewer } } });
    await api.login('mama', 'secret-password');
    expect(calls[0]).toEqual({
      method: 'POST',
      url: '/api/auth/login',
      body: { username: 'mama', password: 'secret-password' },
    });
  });

  it('parses the point list', async () => {
    fakeServer({ 'GET /api/points': { body: fixturePoints } });
    expect((await api.points()).map((p) => p.id)).toContain('sim.room-temp');
  });

  it('sends a value to the write endpoint with an encoded point id', async () => {
    const { calls } = fakeServer({
      'POST /api/points/sim.room-setpoint/write': { body: { ok: true } },
    });
    await api.write('sim.room-setpoint', 22);
    expect(calls[0]?.body).toEqual({ value: 22 });
  });

  it('turns an error response into an ApiError with status, reason and retry time', async () => {
    fakeServer({
      'POST /api/auth/login': {
        status: 429,
        body: { error: 'too many attempts', retryAfterSec: 30 },
      },
    });
    await expect(api.login('a', 'b')).rejects.toMatchObject({
      status: 429,
      message: 'too many attempts',
      retryAfterSec: 30,
    });
  });

  it('keeps the reason of a refused write', async () => {
    fakeServer({
      'POST /api/points/sim.x/write': {
        status: 422,
        body: { error: 'value must be between 15 and 26', reason: 'out-of-range' },
      },
    });
    await expect(api.write('sim.x', 99)).rejects.toMatchObject({
      status: 422,
      reason: 'out-of-range',
    });
  });

  it('reports a network failure as status 0', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('failed to fetch')));
    await expect(api.points()).rejects.toMatchObject({ status: 0, reason: 'network' });
  });

  it('rejects a response that does not match the expected shape', async () => {
    fakeServer({ 'GET /api/points': { body: [{ id: 5 }] } });
    await expect(api.points()).rejects.toThrow();
  });

  it('is an Error subclass', async () => {
    fakeServer({ 'GET /api/auth/me': { status: 401, body: { error: 'unauthorized' } } });
    await expect(api.me()).rejects.toBeInstanceOf(ApiError);
  });
});
