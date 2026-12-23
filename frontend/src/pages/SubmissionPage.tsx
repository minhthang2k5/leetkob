import { useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useMe } from '../auth/AuthContext';
import { SubmissionState } from '../components/Badges';
import { CodeListing } from '../components/CodeListing';
import type { Mark } from '../components/CodeListing';
import { ErrorNote, Loading } from '../components/Feedback';
import { Icon, PageHead } from '../components/ui';
import { formatTime } from '../lib/format';
import { isInFlight, pollWhileInFlight } from '../lib/polling';
import { testOutcomes } from '../lib/testOutcomes';
import { Breakdown } from './ResultsPage';

/**
 * One submission on its own page: the code at full width and size, exactly as
 * submitted (contract B.5), and, once marks exist, why each constraint passed or not.
 */
export function SubmissionPage() {
  const { submissionId = '' } = useParams();
  const me = useMe();
  const staff = me.user.role !== 'STUDENT';

  const queryClient = useQueryClient();
  const sub = useQuery({
    queryKey: ['submission', submissionId],
    queryFn: () => api.getSubmission(submissionId),
    // The worker judges it later: ask again until it leaves the queue and the sandbox.
    refetchInterval: (q) => pollWhileInFlight(q.state.data)
  });
  const labId = sub.data?.labId ?? '';
  const lab = useQuery({
    queryKey: ['lab', labId],
    queryFn: () => api.getLab(labId),
    enabled: !!labId
  });
  // Staff may read results any time (a preview); a student only after publish (B.7).
  const published = lab.data?.status === 'PUBLISHED';
  const results = useQuery({
    queryKey: ['results', labId],
    queryFn: () => api.getResults(labId),
    enabled: !!labId && (staff || published)
  });

  // When judging finishes, the lab's list and the marks change too.
  const wasInFlight = useRef(false);
  const inFlightNow = isInFlight(sub.data);
  useEffect(() => {
    if (wasInFlight.current && !inFlightNow && labId) {
      queryClient.invalidateQueries({ queryKey: ['submissions', labId] });
      queryClient.invalidateQueries({ queryKey: ['results', labId] });
    }
    wasInFlight.current = inFlightNow;
  }, [inFlightNow, labId, queryClient]);

  if (sub.isPending) return <Loading what="bài nộp" />;
  if (sub.error) return <ErrorNote error={sub.error} title="Không mở được bài nộp" />;

  const s = sub.data;
  const result = results.data?.items.find((i) => i.submissionId === s.id);
  const marks: Mark[] = (result?.constraints ?? []).flatMap((c) =>
    c.evidence.map((e) => ({
      line: e.line,
      label: c.code,
      tone: 'VIOLATION',
      matches: true
    }))
  );
  const tests = testOutcomes(s);
  const lines = s.code.replace(/\n$/, '').split('\n').length;

  return (
    <>
      <PageHead
        back={
          <Link to={`/labs/${s.labId}`}>
            <Icon name="back" size={16} />
            {lab.data?.title ?? 'Lab'}
          </Link>
        }
        title={staff ? `Bài của ${s.studentName ?? 'sinh viên'}` : 'Bài bạn đã nộp'}
        sub={
          <span className="sub-row">
            <span>Nộp lúc {formatTime(s.createdAt)}</span>
            <span aria-live="polite">
              <SubmissionState s={s} />
            </span>
            {result && <span className="counted-tag">Bài tính điểm</span>}
            <span>{lines} dòng</span>
          </span>
        }
      />

      <div className="two-col submission-layout">
        <div className="col-main">
          {s.compileOutput && (
            <section className="panel" aria-labelledby="compile-h">
              <h2 id="compile-h">Lỗi biên dịch</h2>
              <pre className="compile-out">{s.compileOutput}</pre>
            </section>
          )}
          {tests.length > 0 && (
            <section className="panel" aria-labelledby="tests-h">
              <h2 id="tests-h">Kết quả từng test</h2>
              <ol className="test-list">
                {tests.map((t) => (
                  <li key={t.number} className={`test-${t.state.toLowerCase()}`}>
                    <span className="num">Test {t.number}</span>
                    <strong>{t.label}</strong>
                  </li>
                ))}
              </ol>
              {tests.some((t) => t.state === 'NOT_RUN') && (
                <p className="hint">
                  Máy chấm dừng ở test đầu tiên không đạt, nên các test sau chưa chạy.
                </p>
              )}
            </section>
          )}
          <section className="panel" aria-label="Mã nguồn">
            <CodeListing
              code={s.code}
              marks={marks}
              size="full"
              caption={
                marks.length > 0
                  ? 'Code đúng như đã nộp. Dòng tô đỏ là dòng vi phạm, mã ràng buộc ở lề phải.'
                  : 'Code đúng như đã nộp.'
              }
            />
          </section>
        </div>

        <aside className="col-side">
          <section className="panel" aria-labelledby="side-h">
            <h2 id="side-h">Ràng buộc</h2>
            {result ? (
              <>
                <p className="hint">
                  {published
                    ? `Bài này được tính điểm: ${result.score} / 10.${
                        result.status === 'SCORED' ? '' : ' Bài chưa qua hết test.'
                      }`
                    : 'Bản xem trước, sinh viên chưa thấy cho tới khi công bố.'}
                </p>
                <Breakdown constraints={result.constraints} />
              </>
            ) : (
              <>
                <ol className="constraint-list">
                  {lab.data?.constraints.map((c) => (
                    <li key={c.id}>
                      <span className="code-chip">{c.code}</span>
                      <div>
                        <p>{c.text}</p>
                        <p className="constraint-meta">
                          Trừ <strong className="num">{c.deduction}</strong> điểm nếu vi
                          phạm
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
                <p className="hint">
                  {s.result !== 'ACCEPTED'
                    ? 'Bài chưa qua hết test nên không được kiểm tra ràng buộc.'
                    : published || staff
                      ? 'Đây không phải bài được tính điểm: điểm lấy bài nộp cuối cùng.'
                      : 'Kết quả ràng buộc hiện ở đây khi trợ giảng công bố điểm.'}
                </p>
              </>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
