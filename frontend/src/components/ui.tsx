import type { ReactNode } from 'react';
import type { LabState } from '../lib/labState';
import { ratio, stateLabel } from '../lib/labState';

export function StateBadge({ state }: { state: LabState }) {
  return (
    <span className={`badge badge-${state.toLowerCase()}`}>{stateLabel[state]}</span>
  );
}

/**
 * The one recurring signature of the app: how far a lab is through its job
 * (reviews done, students submitted). Text carries the numbers; the bar only echoes them.
 */
export function Progress({
  label,
  done,
  total,
  tone = 'primary'
}: {
  label: string;
  done: number;
  total: number;
  tone?: 'primary' | 'review' | 'published';
}) {
  const pct = Math.round(ratio(done, total) * 100);
  return (
    <div className="progress">
      <div className="progress-label">
        <span>{label}</span>
        <span className="num">
          {done} / {total}
        </span>
      </div>
      <div
        className={`progress-track tone-${tone}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function PageHead({
  title,
  sub,
  back,
  actions
}: {
  title: ReactNode;
  sub?: ReactNode;
  back?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        {back && <p className="back">{back}</p>}
        <h1>{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Empty({
  title,
  children,
  action
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="empty">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </section>
  );
}

const PATHS: Record<string, string> = {
  labs: 'M4 5h7v6H4zM13 5h7v4h-7zM13 11h7v8h-7zM4 13h7v6H4z',
  review: 'M4 6h16M4 12h10M4 18h7M17 15l2 2 4-4',
  marks: 'M5 19V9M10 19V5M15 19v-7M20 19v-11',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3',
  plus: 'M12 5v14M5 12h14',
  out: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10',
  back: 'M15 6l-6 6 6 6',
  appeal: 'M5 5h14v10H9l-4 4zM9 9h6M9 12h4',
  calendar: 'M5 6h14v13H5zM5 10h14M9 4v3M15 4v3',
  publish: 'M12 15V4M8 8l4-4 4 4M5 14v5h14v-5',
  users:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75'
};

/** Simple stroke icons; decorative, so hidden from assistive tech. */
export function Icon({ name, size = 18 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
