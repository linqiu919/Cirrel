import type { ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/* ---------- Switch ---------- */

const SWITCH_SIZES = {
  md: {
    track: 'fm-switch relative w-9 h-5 rounded-full shrink-0 cursor-pointer',
    thumb: 'fm-switch-thumb block w-4 h-4 rounded-full shadow',
    onX: 'translateX(18px)',
  },
  sm: {
    track: 'fm-switch fm-switch-sm relative w-8 h-[18px] rounded-full cursor-pointer',
    thumb: 'fm-switch-thumb block w-3.5 h-3.5 rounded-full shadow',
    onX: 'translateX(16px)',
  },
} as const;

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  size?: keyof typeof SWITCH_SIZES;
  label?: string;
  disabled?: boolean;
}

export function Switch({ checked, onChange, size = 'md', label, disabled }: SwitchProps) {
  const s = SWITCH_SIZES[size];
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={s.track}
      style={{ backgroundColor: checked ? 'var(--switch-on-bg)' : 'var(--switch-off-bg)' }}
    >
      <span
        className={s.thumb}
        style={{
          backgroundColor: checked ? 'var(--switch-on-thumb)' : 'var(--switch-off-thumb)',
          transform: checked ? s.onX : 'translateX(2px)',
        }}
      />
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
  /** Container layout classes (grid / flex-wrap) */
  className: string;
  /** Per-button classes (padding, radius, typography) */
  buttonClassName: string;
  /** Inactive look: `subtle` = filled chip, `surface` = outlined card button */
  tone?: 'subtle' | 'surface';
  inactiveWeight?: 400 | 500;
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  className,
  buttonClassName,
  tone = 'subtle',
  inactiveWeight = 500,
}: SegmentedProps<T>) {
  const inactiveBg = tone === 'subtle' ? 'var(--bg-subtle)' : 'var(--bg-surface)';
  const inactiveBorder = tone === 'subtle' ? 'transparent' : 'var(--border-subtle)';
  return (
    <div className={className}>
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={buttonClassName}
            style={{
              backgroundColor: active ? 'var(--accent-soft)' : inactiveBg,
              borderColor: active ? 'var(--accent-border)' : inactiveBorder,
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontWeight: active ? 600 : inactiveWeight,
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Secret (API key) input with show/hide toggle ---------- */

const SECRET_VARIANTS = {
  /** Inline next to a sibling action button (General tab search keys) */
  compact: {
    wrapper: 'relative min-w-0 flex-1',
    input:
      'w-full rounded-[8px] border pl-2.5 pr-8 py-1.5 text-[12px] font-mono-tabular outline-none focus:border-[var(--accent-border)]',
    bg: 'var(--bg-canvas)',
    toggle: 'absolute right-1.5 top-1/2 -translate-y-1/2 p-1 cursor-pointer',
    icon: 'w-3.5 h-3.5',
  },
  /** Full-width field (provider profile editor) */
  default: {
    wrapper: 'relative',
    input:
      'w-full rounded-[8px] border pl-2.5 pr-9 py-1.5 text-[12px] font-mono-tabular outline-none focus:border-[var(--accent-border)]',
    bg: 'var(--bg-surface)',
    toggle: 'absolute right-2 top-1/2 -translate-y-1/2 p-1 cursor-pointer',
    icon: 'w-4 h-4',
  },
} as const;

interface SecretInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  revealed: boolean;
  onToggleReveal: () => void;
  variant?: keyof typeof SECRET_VARIANTS;
}

export function SecretInput({
  value,
  onChange,
  placeholder,
  revealed,
  onToggleReveal,
  variant = 'default',
}: SecretInputProps) {
  const v = SECRET_VARIANTS[variant];
  return (
    <div className={v.wrapper}>
      <input
        type={revealed ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={v.input}
        style={{ backgroundColor: v.bg, borderColor: 'var(--border-subtle)' }}
      />
      <button
        type="button"
        onClick={onToggleReveal}
        className={v.toggle}
        style={{ color: 'var(--text-muted)' }}
      >
        {revealed ? (
          <EyeOff strokeWidth={1.85} className={v.icon} />
        ) : (
          <Eye strokeWidth={1.85} className={v.icon} />
        )}
      </button>
    </div>
  );
}

/* ---------- Grouped settings section & row ---------- */

interface SettingsGroupProps {
  title: string;
  icon?: ReactNode;
  badge?: ReactNode;
  children: ReactNode;
}

export function SettingsGroup({ title, icon, badge, children }: SettingsGroupProps) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <div
          className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold tracking-wide"
          style={{ color: 'var(--text-secondary)' }}
        >
          {icon}
          <span>{title}</span>
        </div>
        {badge}
      </div>
      <div
        className="rounded-[11px] border overflow-hidden divide-y divide-[var(--border-subtle)]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {children}
      </div>
    </section>
  );
}

interface SettingsToggleRowProps {
  title: string;
  description: string;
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
    <div className="px-3 py-2.5 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
          {title}
        </div>
        <div className="text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
          {description}
        </div>
      </div>
      <Switch checked={checked} onChange={onChange} />
    </div>
  );
}
