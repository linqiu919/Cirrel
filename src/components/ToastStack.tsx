import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import type { ToastItem } from '../types';
import { useI18n } from '../lib/i18n';
import { EASE_FUNCTIONAL, SPRING_SNAPPY } from '../lib/motion';

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

/**
 * Stacked Toast inspired by wxad.design/abc Functional Motion & Sonner:
 * - Multiple toasts fold into a compact stack.
 * - Hovering expands all toasts and explicitly pauses auto-dismiss timers.
 * - Dragging upward dismisses a toast with spatial consistency.
 */
export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (hovered || toasts.length === 0) return;
    const timers = toasts.map((toast) => {
      const elapsed = Date.now() - toast.createdAt;
      const remaining = Math.max(800, 3200 - elapsed);
      return window.setTimeout(() => onDismiss(toast.id), remaining);
    });
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [toasts, hovered, onDismiss]);

  if (toasts.length === 0) return null;

  const visible = toasts.slice(-3);

  return (
    <div
      className="fixed top-2.5 left-3 right-3 z-50 pointer-events-none flex flex-col items-center"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative w-full max-w-[380px] pointer-events-auto">
        <AnimatePresence initial={false}>
          {visible.map((toast, idx) => {
            const depth = visible.length - 1 - idx; // 0 = front-most (newest)
            const offsetY = hovered ? depth * 64 : depth * 8;
            const scale = hovered ? 1 : 1 - depth * 0.04;
            const opacity = hovered ? 1 : 1 - depth * 0.18;

            return (
              <motion.div
                key={toast.id}
                drag="y"
                dragConstraints={{ top: -80, bottom: 0 }}
                dragElastic={0.2}
                onDragEnd={(_, info) => {
                  if (info.offset.y < -28 || info.velocity.y < -260) {
                    onDismiss(toast.id);
                  }
                }}
                initial={{ opacity: 0, y: -18, scale: 0.94 }}
                animate={{
                  opacity,
                  y: offsetY,
                  scale,
                  zIndex: 10 + idx,
                  transition: SPRING_SNAPPY,
                }}
                exit={{
                  opacity: 0,
                  y: -16,
                  scale: 0.94,
                  transition: { duration: 0.16, ease: EASE_FUNCTIONAL },
                }}
                className="absolute top-0 left-0 right-0 flex items-center gap-2 px-3 py-2 rounded-[10px] border cursor-grab active:cursor-grabbing"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                  boxShadow: 'var(--shadow-toast)',
                }}
              >
                {toast.type === 'success' ? (
                  <CheckCircle2
                    strokeWidth={1.85}
                    className="w-[18px] h-[18px] shrink-0"
                    style={{ color: 'var(--success)' }}
                  />
                ) : toast.type === 'error' ? (
                  <AlertCircle
                    strokeWidth={1.85}
                    className="w-[18px] h-[18px] shrink-0"
                    style={{ color: 'var(--danger)' }}
                  />
                ) : (
                  <Info
                    strokeWidth={1.85}
                    className="w-[18px] h-[18px] shrink-0"
                    style={{ color: 'var(--text-primary)' }}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div
                    className="text-[12.5px] font-medium truncate"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {toast.title}
                  </div>
                  {toast.description && (
                    <div
                      className="text-[11.5px] truncate"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {toast.description}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onDismiss(toast.id)}
                  className="p-1 rounded-[6px] hover:bg-[var(--bg-subtle)] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                  aria-label={t('关闭提示', 'Dismiss notification')}
                >
                  <X strokeWidth={1.85} className="w-4 h-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
