import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';

const FEATHER_STROKES = [
  'M2.5 10.2Q12.5 9 19.5 2.2 14 12.6 3.4 12.4 2 11.6 2.5 10.2Z',
  'M4.6 15.9Q14.5 14.4 21.3 7.8 15.8 18 5.6 18 4.2 17.3 4.6 15.9Z',
  'M8.6 20.7Q16.5 19.6 21.8 14.2 17.6 22.5 9.6 22.7 8.3 22.1 8.6 20.7Z',
];

/** The three-stroke feather from the extension icon; `live` lights the strokes up in turn. */
export function FeatherMark({
  live = false,
  className = 'w-[18px] h-[18px]',
}: {
  live?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`shrink-0 ${live ? 'zephyr-feather-live' : ''} ${className}`}
      style={{ fill: 'var(--ac)' }}
    >
      {FEATHER_STROKES.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function ReadingLoader({ label, startedAt }: { label?: string; startedAt: number }) {
  const { t } = useI18n();
  const [elapsedSec, setElapsedSec] = useState(() =>
    Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 500);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  return (
    <span className="inline-flex items-center gap-2 min-w-0 text-[13px] select-none">
      <FeatherMark live />
      <span className="truncate font-medium">{label ?? t('正在生成', 'Generating')}</span>
      <span className="font-mono-tabular shrink-0" style={{ color: 'var(--text-muted)' }}>
        {t(`${elapsedSec} 秒`, `${elapsedSec}s`)}
      </span>
    </span>
  );
}
