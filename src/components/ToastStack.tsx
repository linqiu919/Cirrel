import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { AlertCircle, Check, Info, X } from 'lucide-react';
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
const TOAST_AUTO_DISMISS_MS = 3000;

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState(false);
  const [dragOffset, setDragOffset] = useState<{ id: string; y: number } | null>(null);
  const dragStartRef = useRef<{ id: string; startY: number; startTime: number } | null>(null);

  useEffect(() => {
    if (toasts.length === 0) {
      setHovered(false);
      setDragOffset(null);
      dragStartRef.current = null;
      return;
    }
    if (hovered) return;
    const timers = toasts.map((toast) => {
      const elapsed = Date.now() - toast.createdAt;
      const remaining = Math.max(400, TOAST_AUTO_DISMISS_MS - elapsed);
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
      className="fixed top-[60px] left-3 right-3 z-50 pointer-events-none flex flex-col items-center"
    >
      <div
        className="relative w-full max-w-[380px] pointer-events-auto"
        style={{
          height: hovered ? `${Math.max(48, visible.length * 62)}px` : `${48 + (visible.length - 1) * 8}px`,
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <AnimatePresence initial={false}>
          {visible.map((toast, idx) => {
            const depth = visible.length - 1 - idx; // 0 = front-most (newest)
            const baseOffsetY = hovered ? depth * 62 : depth * 8;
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
                className="absolute top-0 left-0 right-0 mx-auto w-max max-w-full flex items-center gap-2.5 pl-3.5 pr-2 py-2 rounded-[12px] text-[13px] leading-[1.45] cursor-grab active:cursor-grabbing touch-none"
                style={{
                  backgroundColor: toast.type === 'error' ? 'var(--danger)' : 'var(--text-primary)',
                  color: 'var(--bg-canvas)',
                  boxShadow: 'var(--shadow-popover)',
                }}
              >
                {toast.type === 'success' ? (
                  <Check strokeWidth={2.2} className="w-4 h-4 shrink-0" />
                ) : toast.type === 'error' ? (
                  <AlertCircle strokeWidth={1.8} className="w-4 h-4 shrink-0" />
                ) : (
                  <Info strokeWidth={1.8} className="w-4 h-4 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate" title={toast.title}>
                    {toast.title}
                  </div>
                  {toast.description && (
                    <div className="text-[12px] opacity-80 truncate" title={toast.description}>
                      {toast.description}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onDismiss(toast.id)}
                  className="flex items-center justify-center w-6 h-6 shrink-0 rounded-[7px] opacity-70 hover:opacity-100 cursor-pointer"
                  aria-label={t('关闭提示', 'Dismiss')}
                >
                  <X strokeWidth={1.8} className="w-3.5 h-3.5" />
                </button>
              </m.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
