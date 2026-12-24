import { useState } from 'react';
import { Globe } from 'lucide-react';
import { useResolvedFavicon } from '../lib/favicon';

interface FaviconProps {
  url: string;
  favIconUrl?: string;
  className?: string;
}

/** CSP-safe site icon with a globe fallback. */
export function Favicon({ url, favIconUrl, className = 'w-[18px] h-[18px]' }: FaviconProps) {
  const src = useResolvedFavicon(url, favIconUrl);
  const [failedSrc, setFailedSrc] = useState('');

  if (!src || src === failedSrc) {
    return (
      <Globe
        strokeWidth={1.6}
        className={`shrink-0 ${className}`}
        style={{ color: 'var(--text-muted)' }}
      />
    );
  }
  return (
    <img
      src={src}
      alt=""
      className={`shrink-0 object-contain rounded-[4px] ${className}`}
      onError={() => setFailedSrc(src)}
    />
  );
}
