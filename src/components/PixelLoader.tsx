import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';

interface PixelLoaderProps {
  label?: string;
  startedAt: number;
  compact?: boolean;
}

// Orbit wave delays across a 3x3 pixel grid (Beautiful UI inspired)
const GRID_DELAYS_MS = [0, 120, 240, 720, 360, 360, 600, 480, 480];

export function PixelLoader({
  label,
  startedAt,
  compact = false,
}: PixelLoaderProps) {
  const { t } = useI18n();
  const displayLabel = label ?? t('思考中', 'Thinking');
  const [elapsedSec, setElapsedSec] = useState(() =>
    Math.max(0, (Date.now() - startedAt) / 1000),
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(0, (Date.now() - startedAt) / 1000));
    }, 100);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  return (
    <div
      className={`inline-flex items-center gap-2 select-none ${
        compact ? 'text-[12px]' : 'text-[12.5px]'
      }`}
    >
      <span
        className="grid grid-cols-3 gap-[2px] w-[13px] h-[13px] shrink-0"
        aria-hidden="true"
      >
        {GRID_DELAYS_MS.map((delay, idx) => (
          <span
            key={idx}
            className="zephyr-pixel-dot block w-[3px] h-[3px] rounded-[1px]"
            style={{
              backgroundColor: 'var(--accent)',
              animationDelay: `${delay}ms`,
            }}
          />
        ))}
      </span>
      <span className="zephyr-shimmer-text font-medium">{displayLabel}</span>
      <span
        className="font-mono-tabular text-[11.5px]"
        style={{ color: 'var(--text-muted)' }}
      >
        {elapsedSec.toFixed(1)}s
      </span>
    </div>
  );
}
