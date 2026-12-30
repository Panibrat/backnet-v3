import { deviceConfig, type PointValue } from '@backnet/shared';
import { describe, expect, it } from 'vitest';
import { EventBus, PointRegistry, type RegisteredPoint } from '../core';
import { canSeePoint, canWritePoint, permissionKey, roomsFor, roomsForPoint } from './permissions';
import type { User } from './user-store';

const device = deviceConfig.parse({
  id: 'sim',
  name: 'Simulator',
  protocol: 'virtual',
  points: [
    {
      id: 'a',
      name: 'A',
      kind: 'sensor',
      group: 'heating',
      source: { generator: 'constant', value: 1 },
    },
    {
      id: 'b',
      name: 'B',
      kind: 'sensor',
      group: 'Gate',
      source: { generator: 'constant', value: 1 },
    },
    { id: 'c', name: 'C', kind: 'sensor', source: { generator: 'constant', value: 1 } },
  ],
});
const registry = new PointRegistry([device], { bus: new EventBus<PointValue>() });
const point = (id: string): RegisteredPoint => {
  const found = registry.get(id);
  if (!found) throw new Error(`fixture point ${id} missing`);
  return found;
};

const user = (overrides: Partial<User> = {}): User => ({
  id: 7,
  username: 'u',
  isAdmin: false,
  canWrite: false,
  routes: [],
  disabled: false,
  createdAt: 0,
  ...overrides,
});

describe('canSeePoint', () => {
  it('lets admins see everything including ungrouped points', () => {
    const admin = user({ isAdmin: true });
    expect(['sim.a', 'sim.b', 'sim.c'].map((id) => canSeePoint(admin, point(id)))).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('shows only points of the user routes', () => {
    const viewer = user({ routes: ['heating'] });
    expect(canSeePoint(viewer, point('sim.a'))).toBe(true);
    expect(canSeePoint(viewer, point('sim.b'))).toBe(false);
  });

  it('hides ungrouped points from non-admins', () => {
    expect(canSeePoint(user({ routes: ['heating', 'gate'] }), point('sim.c'))).toBe(false);
  });

  it('compares groups case-insensitively', () => {
    expect(canSeePoint(user({ routes: ['gate'] }), point('sim.b'))).toBe(true);
  });

  it('shows nothing to a user without routes', () => {
    expect(canSeePoint(user(), point('sim.a'))).toBe(false);
  });
});

describe('canWritePoint', () => {
  it('needs the write permission and visibility', () => {
    const writer = user({ canWrite: true, routes: ['heating'] });
    expect(canWritePoint(writer, point('sim.a'))).toBe(true);
    expect(canWritePoint(writer, point('sim.b'))).toBe(false);
    expect(canWritePoint(user({ routes: ['heating'] }), point('sim.a'))).toBe(false);
  });

  it('does not give admins write access for free', () => {
    expect(canWritePoint(user({ isAdmin: true }), point('sim.a'))).toBe(false);
    expect(canWritePoint(user({ isAdmin: true, canWrite: true }), point('sim.a'))).toBe(true);
  });
});

describe('rooms', () => {
  it('puts admins in the "all" room and others in their group rooms', () => {
    expect(roomsFor(user({ isAdmin: true }))).toEqual(['user:7', 'all']);
    expect(roomsFor(user({ routes: ['heating', 'gate'] }))).toEqual([
      'user:7',
      'group:heating',
      'group:gate',
    ]);
  });

  it('routes a point event to "all" and its group room', () => {
    expect(roomsForPoint(point('sim.b'))).toEqual(['all', 'group:gate']);
    expect(roomsForPoint(point('sim.c'))).toEqual(['all']);
  });

  it('changes the permission key when permissions change', () => {
    expect(permissionKey(user({ routes: ['a', 'b'] }))).toBe(
      permissionKey(user({ routes: ['b', 'a'] })),
    );
    expect(permissionKey(user({ canWrite: true }))).not.toBe(permissionKey(user()));
  });
});
