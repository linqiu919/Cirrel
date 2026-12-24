import type { ReactNode } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { useI18n } from '../../lib/i18n';

/* ---------- Switch ---------- */

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
}

export function Switch({ checked, onChange, label, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="fm-switch"
    >
      <span className="fm-switch-thumb" />
    </button>
  );
}

/* ---------- Segmented option group ---------- */

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: ReactNode;
}

interface SegmentedProps<T extends string | number> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T | undefined;
  onChange: (value: T) => void;
  label?: string;
  disabled?: boolean;
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  disabled,
}: SegmentedProps<T>) {
  return (
    <div className="ui-seg" role="group" aria-label={label}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          disabled={disabled}
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
        >
          {typeof opt.label === 'string' ? <span className="truncate">{opt.label}</span> : opt.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- Secret (API key) input with show/hide toggle ---------- */

interface SecretInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  revealed: boolean;
  onToggleReveal: () => void;
}

export function SecretInput({
  value,
  onChange,
  placeholder,
  revealed,
  onToggleReveal,
}: SecretInputProps) {
  const { t } = useI18n();
  const label = revealed ? t('隐藏', 'Hide') : t('显示', 'Show');
  return (
    <div className="relative min-w-0 flex-1">
      <input
        type={revealed ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="ui-input pr-11"
      />
      <button
        type="button"
        onClick={onToggleReveal}
        title={label}
        aria-label={label}
        className="ui-ib ui-ib-sm absolute right-1.5 top-[5px]"
      >
        {revealed ? (
          <EyeOff strokeWidth={1.6} className="w-[17px] h-[17px]" />
        ) : (
          <Eye strokeWidth={1.6} className="w-[17px] h-[17px]" />
        )}
      </button>
    </div>
  );
}

/* ---------- Grouped settings section & rows ---------- */

interface SettingsGroupProps {
  title: string;
  badge?: ReactNode;
  children: ReactNode;
}

export function SettingsGroup({ title, badge, children }: SettingsGroupProps) {
  return (
    <section>
      <div className="ui-cap">
        <span>{title}</span>
        {badge}
      </div>
      <div className="ui-group">{children}</div>
    </section>
  );
}

/** Title with an optional explanation line, used on the left of every settings row. */
export function RowText({ title, description }: { title: ReactNode; description?: ReactNode }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="font-medium leading-[1.45]">{title}</div>
      {description && <div className="ui-sub">{description}</div>}
    </div>
  );
}

interface SettingsToggleRowProps {
  title: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

export function SettingsToggleRow({
  title,
  description,
  checked,
  onChange,
}: SettingsToggleRowProps) {
  return (
    <div className="ui-row">
      <RowText title={title} description={description} />
      <Switch checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

/** Row that opens the controls rendered under it. */
export function DisclosureRow({
  title,
  description,
  status,
  open,
  onToggle,
}: {
  title: string;
  description?: string;
  status?: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="ui-row w-full text-left cursor-pointer"
    >
      <RowText title={title} description={description} />
      {status && <span className="ui-sub shrink-0">{status}</span>}
      <ChevronRight
        strokeWidth={1.6}
        className={`w-4 h-4 shrink-0 transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
        style={{ color: 'var(--text-muted)' }}
      />
    </button>
  );
}

/** One choice out of several: the current value on the right opens the native menu. */
export function SelectRow<T extends string | number>({
  title,
  description,
  value,
  options,
  onChange,
}: {
  title: string;
  description?: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  // Imported settings may hold a value that is not one of the presets
  const all = options.some((o) => o.value === value)
    ? options
    : [{ value, label: String(value) }, ...options];
  return (
    <div className="ui-row relative rounded-[6px] has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-[var(--focus-ring)]">
      <RowText title={title} description={description} />
      <span className="shrink-0 max-w-[55%] truncate" style={{ color: 'var(--text-muted)' }}>
        {all.find((o) => o.value === value)?.label}
      </span>
      <ChevronDown
        strokeWidth={1.6}
        className="w-4 h-4 shrink-0"
        style={{ color: 'var(--text-muted)' }}
      />
      {/* Covers the whole row, so a click anywhere opens the menu */}
      <select
        aria-label={title}
        value={value}
        onChange={(e) => {
          const next = all.find((o) => String(o.value) === e.target.value);
          if (next) onChange(next.value);
        }}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      >
        {all.map((o) => (
          <option
            key={o.value}
            value={o.value}
            style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
          >
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
