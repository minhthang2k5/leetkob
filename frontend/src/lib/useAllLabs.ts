import { useQueries } from '@tanstack/react-query';
import { api } from '../api';
import type { ClassSummary, LabSummary } from '../api';
import { useMe } from '../auth/AuthContext';

export interface LabWithClass extends LabSummary {
  cls: ClassSummary;
}

/**
 * Every lab in every class the user belongs to, newest first. The sidebar badge,
 * the Labs home and the review overview all read this one cache entry per class.
 */
export function useAllLabs() {
  const me = useMe();
  const results = useQueries({
    queries: me.classes.map((cls) => ({
      queryKey: ['labs', cls.id],
      queryFn: () => api.listLabs(cls.id)
    }))
  });

  const labs: LabWithClass[] = results
    .flatMap((r, i) => (r.data ?? []).map((lab) => ({ ...lab, cls: me.classes[i] })))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    labs,
    isPending: results.some((r) => r.isPending),
    error: results.find((r) => r.error)?.error ?? null
  };
}
