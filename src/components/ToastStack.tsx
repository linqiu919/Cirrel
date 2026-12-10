import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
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
 * - Swiping upward dismisses a toast with spatial consistency (lightweight pointer gesture).
 */
export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);
  const [dragOffset, setDragOffset] = useState<{ id: string; y: number } | null>(null);
  const dragStartRef = useRef<{ id: string; startY: number; startTime: number } | null>(null);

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
      role="status"
      aria-live="polite"
      className="fixed top-2.5 left-3 right-3 z-50 pointer-events-none flex flex-col items-center"
    >
      <div
        className="relative w-full max-w-[380px] pointer-events-auto"
        style={{
          height: hovered ? `${Math.max(52, visible.length * 64)}px` : `${52 + (visible.length - 1) * 8}px`,
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <AnimatePresence initial={false}>
          {visible.map((toast, idx) => {
            const depth = visible.length - 1 - idx; // 0 = front-most (newest)
            const baseOffsetY = hovered ? depth * 64 : depth * 8;
            const activeDragY = dragOffset?.id === toast.id ? dragOffset.y : 0;
            const offsetY = baseOffsetY + activeDragY;
            const scale = hovered ? 1 : 1 - depth * 0.04;
            const opacity = hovered ? 1 : 1 - depth * 0.18;

            return (
              <m.div
                key={toast.id}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  dragStartRef.current = {
                    id: toast.id,
                    startY: e.clientY,
                    startTime: performance.now(),
                  };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const start = dragStartRef.current;
                  if (!start || start.id !== toast.id) return;
                  const deltaY = Math.min(0, Math.max(-80, e.clientY - start.startY));
                  setDragOffset({ id: toast.id, y: deltaY });
                }}
                onPointerUp={(e) => {
                  const start = dragStartRef.current;
                  if (!start || start.id !== toast.id) return;
                  const deltaY = e.clientY - start.startY;
                  const elapsed = Math.max(1, performance.now() - start.startTime);
                  const velocityY = (deltaY / elapsed) * 1000;
                  dragStartRef.current = null;
                  setDragOffset(null);
                  if (deltaY < -28 || velocityY < -260) {
                    onDismiss(toast.id);
                  }
                }}
                onPointerCancel={() => {
                  dragStartRef.current = null;
                  setDragOffset(null);
                }}
                initial={{ opacity: 0, y: -18, scale: 0.94 }}
                animate={{
                  opacity,
                  y: offsetY,
                  scale,
                  zIndex: 10 + idx,
                  transition: activeDragY !== 0 ? { duration: 0 } : SPRING_SNAPPY,
                }}
                exit={{
                  opacity: 0,
                  y: -16,
                  scale: 0.94,
                  transition: { duration: 0.16, ease: EASE_FUNCTIONAL },
                }}
                className="absolute top-0 left-0 right-0 flex items-center gap-2 px-3 py-2 rounded-[10px] border cursor-grab active:cursor-grabbing touch-none"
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
                    title={toast.title}
                  >
                    {toast.title}
                  </div>
                  {toast.description && (
                    <div
                      className="text-[11.5px] truncate"
                      style={{ color: 'var(--text-secondary)' }}
                      title={toast.description}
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
              </m.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
