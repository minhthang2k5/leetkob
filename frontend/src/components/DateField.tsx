import { useRef } from 'react';
import { Icon } from './ui';
import { parseDay, toIsoDay } from '../lib/deadline';

/**
 * A date typed and shown as day/month/year on every machine. A native date input follows the
 * browser's language (12/10 or 10/12), so it only serves here as the calendar behind the button.
 */
export function DateField({
  label,
  value,
  onChange
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <div className="field">
      <label htmlFor="due-day">{label}</label>
      <div className="date-field">
        <input
          id="due-day"
          type="text"
          autoComplete="off"
          placeholder="ngày/tháng/năm"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          aria-label="Chọn ngày trên lịch"
          onClick={() => picker.current?.showPicker()}
        >
          <Icon name="calendar" />
        </button>
        <input
          ref={picker}
          className="date-picker"
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={toIsoDay(value) ?? ''}
          onChange={(e) => {
            const [y, m, d] = e.target.value.split('-');
            if (parseDay(`${d}/${m}/${y}`)) onChange(`${d}/${m}/${y}`);
          }}
        />
      </div>
    </div>
  );
}
