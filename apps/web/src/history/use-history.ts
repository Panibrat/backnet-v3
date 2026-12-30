import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { rangeMs, type RangeId } from './ranges';

const REFRESH_MS = 60_000;

export function useHistory(pointId: string, range: RangeId) {
  return useQuery({
    queryKey: ['history', pointId, range],
    queryFn: () => {
      const to = Date.now();
      return api.history(pointId, to - rangeMs(range), to);
    },
    refetchInterval: REFRESH_MS,
  });
}

export function usePointList() {
  return useQuery({ queryKey: ['points'], queryFn: () => api.points() });
}
