import { useQueries } from '@tanstack/react-query';
import { api } from '../api';
import { useMe } from '../auth/AuthContext';
import { useAllLabs } from './useAllLabs';

/**
 * Staff: appeals still waiting, per published lab. Reads the same cache entry
 * (['appeals', labId]) as the appeals page, so a decision there updates the counts.
 */
export function useAppealCounts() {
  const me = useMe();
  const staff = me.user.role !== 'STUDENT';
  const { labs } = useAllLabs();
  const published = staff ? labs.filter((l) => l.status === 'PUBLISHED') : [];
  const results = useQueries({
    queries: published.map((lab) => ({
      queryKey: ['appeals', lab.id],
      queryFn: () => api.listAppeals(lab.id),
      staleTime: 30_000
    }))
  });

  const pendingByLab = new Map<string, number>();
  published.forEach((lab, i) => {
    const list = results[i]?.data ?? [];
    pendingByLab.set(lab.id, list.filter((a) => a.status === 'PENDING').length);
  });
  const total = [...pendingByLab.values()].reduce((sum, n) => sum + n, 0);

  return {
    labs: published,
    pendingByLab,
    total,
    isPending: results.some((r) => r.isPending),
    error: results.find((r) => r.error)?.error ?? null
  };
}
