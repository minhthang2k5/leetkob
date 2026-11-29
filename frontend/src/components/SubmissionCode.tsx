import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { CodeListing } from './CodeListing';
import type { Mark } from './CodeListing';
import { ErrorNote, Loading } from './Feedback';

/**
 * One submission's code, fetched only when someone opens it (contract B.5: the list
 * never carries code). Cached per submission, so reopening is instant.
 */
export function SubmissionCode({
  submissionId,
  marks,
  caption = 'Code đúng như đã nộp'
}: {
  submissionId: string;
  marks?: Mark[];
  caption?: string;
}) {
  const detail = useQuery({
    queryKey: ['submission', submissionId],
    queryFn: () => api.getSubmission(submissionId),
    // The code of a submission never changes.
    staleTime: Infinity
  });

  if (detail.isPending) return <Loading what="code" />;
  if (detail.error) return <ErrorNote error={detail.error} />;
  return <CodeListing code={detail.data.code} marks={marks} caption={caption} />;
}
