import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface LayerHeaderProps {
  title: string;
  onBack: () => void;
  children?: ReactNode;
}

/** Back arrow, title and optional actions on the right, shared by every full-height layer. */
export function LayerHeader({ title, onBack, children }: LayerHeaderProps) {
  const { t } = useI18n();
  const back = t('返回', 'Back');
  return (
    <header className="ui-top !pl-2.5">
      <button
        type="button"
        onClick={onBack}
        title={back}
        aria-label={back}
        className="ui-ib fm-pressable"
      >
        <ChevronLeft strokeWidth={1.6} className="w-5 h-5" />
      </button>
      <h2 className="flex-1 min-w-0 px-1.5 truncate font-semibold" title={title}>
        {title}
      </h2>
      {children}
    </header>
  );
}
