import { Code2, FileText, Layers, Wand2, Zap } from 'lucide-react';
import type { PromptTemplate } from '../types';

interface PromptIconProps {
  template: Pick<PromptTemplate, 'id' | 'slashCommand' | 'isBuiltin'>;
  className?: string;
}

export function PromptIcon({
  template,
  className = 'w-[18px] h-[18px] shrink-0',
}: PromptIconProps) {
  if (!template.isBuiltin) {
    return (
      <Wand2
        strokeWidth={1.85}
        className={className}
        style={{ color: 'var(--icon-custom)' }}
      />
    );
  }

  switch (template.id) {
    case 'builtin-summary':
      return (
        <FileText
          strokeWidth={1.85}
          className={className}
          style={{ color: 'var(--text-primary)' }}
        />
      );
    case 'builtin-tldr':
      return (
        <Zap
          strokeWidth={1.85}
          className={className}
          style={{ color: 'var(--icon-tldr)' }}
        />
      );
    case 'builtin-deep':
      return (
        <Layers
          strokeWidth={1.85}
          className={className}
          style={{ color: 'var(--icon-deep)' }}
        />
      );
    case 'builtin-tech':
      return (
        <Code2
          strokeWidth={1.85}
          className={className}
          style={{ color: 'var(--icon-tech)' }}
        />
      );
    default:
      return (
        <FileText
          strokeWidth={1.85}
          className={className}
          style={{ color: 'var(--text-secondary)' }}
        />
      );
  }
}
