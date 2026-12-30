import { beforeEach, describe, expect, it } from 'vitest';
import { fixturePoints, point, value } from '../test/utils';
import { usePointsStore } from './points-store';

const store = () => usePointsStore.getState();

beforeEach(() => {
  store().reset();
});

describe('points store', () => {
  it('starts empty and connecting', () => {
    expect(store()).toMatchObject({
      points: {},
      groups: [],
      connection: 'connecting',
      loaded: false,
    });
  });

  it('indexes points by id and groups them alphabetically, ungrouped last', () => {
    store().setPoints([
      point({ id: 'sim.b', name: 'B', group: 'heating' }),
      point({ id: 'sim.x', name: 'X' }),
      point({ id: 'sim.a', name: 'A', group: 'climate' }),
      point({ id: 'sim.c', name: 'C', group: 'heating' }),
    ]);
    expect(store().loaded).toBe(true);
    expect(store().groups).toEqual([
      { id: 'climate', pointIds: ['sim.a'] },
      { id: 'heating', pointIds: ['sim.b', 'sim.c'] },
      { id: undefined, pointIds: ['sim.x'] },
    ]);
    expect(store().points['sim.a']?.name).toBe('A');
  });

  it('applies new values to known points only', () => {
    store().setPoints(fixturePoints);
    store().applyValues([value('sim.room-temp', 25), value('sim.unknown', 1)]);
    expect(store().points['sim.room-temp']?.value?.value).toBe(25);
    expect(store().points['sim.unknown']).toBeUndefined();
  });

  it('replaces only the updated point, so other points keep their identity', () => {
    store().setPoints(fixturePoints);
    const before = store().points;
    store().applyValues([value('sim.room-temp', 25)]);
    const after = store().points;
    expect(after['sim.room-temp']).not.toBe(before['sim.room-temp']);
    expect(after['sim.supply-temp']).toBe(before['sim.supply-temp']);
    expect(after['sim.gate']).toBe(before['sim.gate']);
  });

  it('does not change state when nothing applies', () => {
    store().setPoints(fixturePoints);
    const before = store();
    store().applyValues([value('sim.unknown', 1)]);
    expect(store()).toBe(before);
  });

  it('tracks the connection and resets everything', () => {
    store().setPoints(fixturePoints);
    store().setConnection('online');
    expect(store().connection).toBe('online');
    store().reset();
    expect(store()).toMatchObject({ points: {}, groups: [], connection: 'connecting' });
  });
});
