import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../../../src/types';

/**
 * Manages the chat scroll container:
 * - Keeps Turn 1 summaries anchored at the top so reading starts from the overview.
 * - Auto-scrolls on multi-turn follow-ups when a new turn starts or user is near bottom.
 * - Tracks scroll position to power the centered jump-to-bottom / jump-to-top button.
 */
export function useScrollNav(messages: ChatMessage[]) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollNavDirection, setScrollNavDirection] = useState<'none' | 'bottom' | 'top'>('none');
  const prevMsgCountRef = useRef(0);

  const syncScrollNavDirection = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) {
      setScrollNavDirection('none');
      return;
    }
    const overflow = el.scrollHeight - el.clientHeight;
    if (overflow <= 120) {
      setScrollNavDirection((prev) => (prev === 'none' ? prev : 'none'));
      return;
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const next: 'none' | 'bottom' | 'top' =
      distanceFromBottom > 64 ? 'bottom' : el.scrollTop > 80 ? 'top' : 'none';
    setScrollNavDirection((prev) => (prev === next ? prev : next));
  }, []);

  const handleScrollNavClick = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (scrollNavDirection === 'bottom') {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else if (scrollNavDirection === 'top') {
      el.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [scrollNavDirection]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const prevCount = prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;

    const visibleMessages = messages.filter((m) => !m.hidden);
    if (visibleMessages.length <= 1) {
      if (prevCount === 0 && messages.length > 0) {
        el.scrollTop = 0;
      }
      syncScrollNavDirection();
      return;
    }

    const isNewTurn = messages.length > prevCount;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (isNewTurn || distanceFromBottom < 48) {
      el.scrollTop = el.scrollHeight;
    }
    syncScrollNavDirection();
  }, [messages, syncScrollNavDirection]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onScroll = () => syncScrollNavDirection();
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(() => syncScrollNavDirection());
    ro.observe(el);
    syncScrollNavDirection();
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, [syncScrollNavDirection]);

  return {
    scrollContainerRef,
    scrollNavDirection,
    handleScrollNavClick,
  };
}
