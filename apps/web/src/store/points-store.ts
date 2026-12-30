import type { PointDto, PointValue } from '@backnet/shared';
import { create } from 'zustand';

export type ConnectionState = 'connecting' | 'online' | 'offline';

export interface PointGroup {
  /** Group id from the config, or undefined for points without a group. */
  id: string | undefined;
  pointIds: string[];
}

interface PointsState {
  points: Record<string, PointDto>;
  /** Groups are computed once when the point list loads: they depend on metadata only. */
  groups: PointGroup[];
  connection: ConnectionState;
  loaded: boolean;
  setPoints: (points: readonly PointDto[]) => void;
  applyValues: (values: readonly PointValue[]) => void;
  setConnection: (connection: ConnectionState) => void;
  reset: () => void;
}

function groupPoints(points: readonly PointDto[]): PointGroup[] {
  const byGroup = new Map<string | undefined, string[]>();
  for (const point of points) {
    byGroup.set(point.group, [...(byGroup.get(point.group) ?? []), point.id]);
  }
  const groups = [...byGroup].map(([id, pointIds]) => ({ id, pointIds }));
  // Named groups alphabetically, points without a group last.
  return groups.sort((a, b) => {
    if (a.id === undefined) return 1;
    if (b.id === undefined) return -1;
    return a.id.localeCompare(b.id);
  });
}

const initial = {
  points: {},
  groups: [],
  connection: 'connecting' as ConnectionState,
  loaded: false,
};

/**
 * Live point values. Every component subscribes to ONE point (`usePoint(id)`), so a
 * change of a single temperature re-renders a single card, not the whole page.
 */
export const usePointsStore = create<PointsState>()((set) => ({
  ...initial,
  setPoints: (list) => {
    set({
      points: Object.fromEntries(list.map((point) => [point.id, point])),
      groups: groupPoints(list),
      loaded: true,
    });
  },
  applyValues: (values) => {
    set((state) => {
      const points = { ...state.points };
      let changed = false;
      for (const value of values) {
        const point = points[value.pointId];
        if (point !== undefined) {
          points[value.pointId] = { ...point, value };
          changed = true;
        }
      }
      return changed ? { points } : state;
    });
  },
  setConnection: (connection) => {
    set({ connection });
  },
  reset: () => {
    set(initial);
  },
}));

export const usePoint = (id: string): PointDto | undefined =>
  usePointsStore((state) => state.points[id]);
