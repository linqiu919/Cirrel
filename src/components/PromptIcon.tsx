import { Code2, FileText, Layers, PenLine, Zap } from 'lucide-react';
import type { PromptTemplate } from '../types';

interface PromptIconProps {
  template: Pick<PromptTemplate, 'id' | 'slashCommand' | 'isBuiltin'>;
  className?: string;
}

const BUILTIN_ICONS: Record<string, typeof FileText> = {
  'builtin-tldr': Zap,
  'builtin-deep': Layers,
  'builtin-tech': Code2,
};

export function PromptIcon({
  template,
  className = 'w-[18px] h-[18px] shrink-0',
}: PromptIconProps) {
  const Icon = template.isBuiltin ? (BUILTIN_ICONS[template.id] ?? FileText) : PenLine;
  return <Icon strokeWidth={1.6} className={className} />;
}
