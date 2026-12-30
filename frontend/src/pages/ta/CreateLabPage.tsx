import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import type { NewLab } from '../../api';
import { useMe } from '../../auth/AuthContext';
import { ErrorNote } from '../../components/Feedback';
import { DateField } from '../../components/DateField';
import { Icon, PageHead } from '../../components/ui';
import {
  defaultDue,
  formatDue,
  fromInputs,
  timeLeft,
  toInputs
} from '../../lib/deadline';

interface DraftConstraint {
  text: string;
  deduction: string;
}

const BAN = /^do not (use|call)\b/i;

export function CreateLabPage() {
  const { classId: routeClass } = useParams();
  const [search] = useSearchParams();
  const me = useMe();
  const [classId, setClassId] = useState(
    routeClass ?? search.get('class') ?? me.classes[0]?.id ?? ''
  );
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [statement, setStatement] = useState('');
  const [tests, setTests] = useState([{ input: '', expectedOutput: '' }]);
  const [constraints, setConstraints] = useState<DraftConstraint[]>([
    { text: '', deduction: '' }
  ]);
  const [due, setDue] = useState(() => toInputs(defaultDue()));
  const dueAt = fromInputs(due.date, due.time);
  const dueIsPast = dueAt !== null && new Date(dueAt).getTime() <= Date.now();
  const [cpuSeconds, setCpuSeconds] = useState('1');
  const [memoryMb, setMemoryMb] = useState('256');
  const [costCapUsd, setCostCapUsd] = useState('');
  const [touched, setTouched] = useState(false);

  const create = useMutation({
    mutationFn: (lab: NewLab) => api.createLab(classId, lab),
    onSuccess: (lab) => {
      queryClient.invalidateQueries({ queryKey: ['labs'] });
      navigate(`/labs/${lab.id}`);
    }
  });

  const problems: string[] = [];
  if (!title.trim()) problems.push('Nhập tên lab.');
  if (!statement.trim()) problems.push('Nhập đề bài.');
  if (!dueAt) problems.push('Hạn nộp cần ngày dạng 30/12/2026 và giờ dạng 23:59.');
  else if (dueIsPast) problems.push('Hạn nộp phải ở sau thời điểm hiện tại.');
  if (!tests.some((t) => t.expectedOutput.trim()))
    problems.push('Cần ít nhất một test có output.');
  constraints.forEach((c, i) => {
    if (!c.text.trim()) problems.push(`Ràng buộc C${i + 1} chưa có nội dung.`);
    // Same limit as the server (contract B.4): a whole number from 0 to 100.
    const d = Number(c.deduction);
    if (c.deduction === '' || !Number.isInteger(d) || d < 0 || d > 100) {
      problems.push(`Ràng buộc C${i + 1} cần mức trừ là số nguyên từ 0 đến 100.`);
    }
  });

  const cpuVal = Number(cpuSeconds);
  const memVal = Number(memoryMb);
  const capTrimmed = costCapUsd.trim();
  const capVal = capTrimmed === '' ? null : Number(capTrimmed);
  if (cpuSeconds.trim() === '' || !Number.isInteger(cpuVal) || cpuVal < 1 || cpuVal > 5) {
    problems.push('Giới hạn CPU cần là số nguyên từ 1 đến 5 giây.');
  }
  if (
    memoryMb.trim() === '' ||
    !Number.isInteger(memVal) ||
    memVal < 64 ||
    memVal > 512
  ) {
    problems.push('Giới hạn bộ nhớ cần là số nguyên từ 64 đến 512 MB.');
  }
  if (capVal !== null && (!Number.isFinite(capVal) || capVal < 0 || capVal > 3)) {
    problems.push('Trần chi phí AI cần là số từ 0 đến 3 USD, hoặc để trống.');
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (problems.length) return;
    create.mutate({
      title: title.trim(),
      statement: statement.trim(),
      tests: tests.filter((t) => t.input || t.expectedOutput),
      constraints: constraints.map((c, i) => ({
        code: `C${i + 1}`,
        text: c.text.trim(),
        deduction: Number(c.deduction)
      })),
      dueAt,
      limits: { cpuSeconds: cpuVal, memoryMb: memVal },
      costCapUsd: capVal
    });
  }

  return (
    <form className="form-page" onSubmit={onSubmit} noValidate>
      <PageHead
        back={
          <Link to="/">
            <Icon name="back" size={16} />
            Labs
          </Link>
        }
        title="Tạo lab"
        sub="Lab mở cho sinh viên nộp ngay sau khi tạo, tới hạn nộp."
      />

      <fieldset className="panel">
        <legend>Đề bài</legend>
        {me.classes.length > 1 && (
          <label className="field">
            <span>Lớp</span>
            <select value={classId} onChange={(e) => setClassId(e.target.value)}>
              {me.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}: {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Tên lab</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Sắp xếp: merge sort"
          />
        </label>
        <label className="field">
          <span>Đề bài</span>
          <textarea
            rows={7}
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
            placeholder="Đọc n rồi n số nguyên, in ra dãy đã sắp xếp tăng dần…"
          />
        </label>
      </fieldset>

      <fieldset className="panel">
        <legend>Hạn nộp</legend>
        <div className="due-fields">
          <DateField
            label="Ngày"
            value={due.date}
            onChange={(date) => setDue({ ...due, date })}
          />
          <label className="field">
            <span>Giờ (24 giờ)</span>
            <input
              type="text"
              autoComplete="off"
              placeholder="23:59"
              value={due.time}
              onChange={(e) => setDue({ ...due, time: e.target.value })}
            />
          </label>
          <p
            className={!dueAt || dueIsPast ? 'publish-warn' : undefined}
            aria-live="polite"
          >
            {!dueAt
              ? 'Ngày hoặc giờ chưa đúng'
              : dueIsPast
                ? 'Thời điểm này đã qua'
                : `${formatDue(dueAt)}, còn ${timeLeft(dueAt)}`}
          </p>
        </div>
        <p className="hint">
          Hết hạn thì lab ngừng nhận bài và bạn mới công bố điểm được. Bài nộp cuối cùng
          trước hạn là bài tính điểm. Hạn không sửa được sau khi tạo, nhưng bạn có thể
          đóng sớm.
        </p>
      </fieldset>

      <fieldset className="panel">
        <legend>Giới hạn chạy bài và chi phí AI</legend>
        <div className="due-fields">
          <label className="field narrow">
            <span>CPU (1–5 giây)</span>
            <input
              inputMode="numeric"
              value={cpuSeconds}
              onChange={(e) => setCpuSeconds(e.target.value)}
            />
          </label>
          <label className="field narrow">
            <span>RAM (64–512 MB)</span>
            <input
              inputMode="numeric"
              value={memoryMb}
              onChange={(e) => setMemoryMb(e.target.value)}
            />
          </label>
          <label className="field narrow">
            <span>Trần chi phí AI (USD, tối đa 3)</span>
            <input
              inputMode="decimal"
              placeholder="Mặc định hệ thống"
              value={costCapUsd}
              onChange={(e) => setCostCapUsd(e.target.value)}
            />
          </label>
        </div>
        <p className="hint">
          Mỗi test có thời gian chờ tối đa gấp 3 lần CPU (
          {Number.isInteger(cpuVal) && cpuVal >= 1 && cpuVal <= 5 ? cpuVal * 3 : '—'}{' '}
          giây), 16 tiến trình và 1 MB output. Biên dịch luôn giữ 10s CPU / 256 MB.
        </p>
      </fieldset>

      <fieldset className="panel">
        <legend>Test</legend>
        <p className="hint">
          Sinh viên không thấy test. Bài nộp phải qua hết test mới được kiểm tra ràng
          buộc.
        </p>
        {tests.map((t, i) => (
          <div className="pair" key={i}>
            <label className="field mono">
              <span>Input {i + 1}</span>
              <textarea
                rows={3}
                value={t.input}
                onChange={(e) =>
                  setTests(
                    tests.map((x, k) => (k === i ? { ...x, input: e.target.value } : x))
                  )
                }
              />
            </label>
            <label className="field mono">
              <span>Output mong đợi {i + 1}</span>
              <textarea
                rows={3}
                value={t.expectedOutput}
                onChange={(e) =>
                  setTests(
                    tests.map((x, k) =>
                      k === i ? { ...x, expectedOutput: e.target.value } : x
                    )
                  )
                }
              />
            </label>
            {tests.length > 1 && (
              <button
                type="button"
                className="btn-link"
                onClick={() => setTests(tests.filter((_, k) => k !== i))}
              >
                Xoá test {i + 1}
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setTests([...tests, { input: '', expectedOutput: '' }])}
        >
          Thêm test
        </button>
      </fieldset>

      <fieldset className="panel">
        <legend>Ràng buộc</legend>
        <p className="hint">
          Ràng buộc bắt đầu bằng “Do not use” hoặc “Do not call”, với tên bị cấm đặt trong
          dấu backtick (ví dụ <code>`std::sort`</code>), được luật cứng kiểm tra. Các ràng
          buộc còn lại do model đánh giá, và bạn review kết quả trước khi công bố. Model
          không bao giờ chọn mức trừ.
        </p>
        {constraints.map((c, i) => (
          <div className="constraint-edit" key={i}>
            <span className="code-chip">C{i + 1}</span>
            <label className="field grow">
              <span>Nội dung</span>
              <input
                value={c.text}
                onChange={(e) =>
                  setConstraints(
                    constraints.map((x, k) =>
                      k === i ? { ...x, text: e.target.value } : x
                    )
                  )
                }
                placeholder={
                  i === 0
                    ? 'Do not use `std::sort` or `std::stable_sort`.'
                    : 'The sort must be a recursive merge sort.'
                }
              />
              <small className="kind">
                {c.text.trim()
                  ? BAN.test(c.text.trim())
                    ? 'Luật cứng kiểm tra'
                    : 'Model đánh giá'
                  : ' '}
              </small>
            </label>
            <label className="field narrow">
              <span>Trừ (điểm)</span>
              <input
                inputMode="decimal"
                value={c.deduction}
                onChange={(e) =>
                  setConstraints(
                    constraints.map((x, k) =>
                      k === i ? { ...x, deduction: e.target.value } : x
                    )
                  )
                }
              />
            </label>
            {constraints.length > 1 && (
              <button
                type="button"
                className="btn-link"
                onClick={() => setConstraints(constraints.filter((_, k) => k !== i))}
              >
                Xoá C{i + 1}
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setConstraints([...constraints, { text: '', deduction: '' }])}
        >
          Thêm ràng buộc
        </button>
      </fieldset>

      {touched && problems.length > 0 && (
        <div className="note note-error" role="alert">
          <strong>Chưa tạo được lab</strong>
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      <ErrorNote error={create.error} title="Máy chủ từ chối" />

      <div className="actions">
        <button className="btn btn-primary" type="submit" disabled={create.isPending}>
          {create.isPending ? 'Đang tạo…' : 'Tạo lab'}
        </button>
        <button type="button" className="btn-link" onClick={() => navigate(-1)}>
          Huỷ
        </button>
      </div>
    </form>
  );
}
