import type { Transition } from 'motion/react';

/**
 * Functional Motion primitives inspired by wxad.design/abc:
 * - Springs don't need to be springy all the time (crisp, critically-damped feel for everyday UI).
 * - Subtle bounce reserved only for intentional spatial/error emphasis.
 * - Staggered opacity vs. transform for list item entry/exit.
 */

export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 32,
  mass: 0.85,
};

export const SPRING_SURFACE: Transition = {
  type: 'spring',
  stiffness: 280,
  damping: 28,
  mass: 0.9,
};

export const EASE_FUNCTIONAL: [number, number, number, number] = [0.16, 1, 0.3, 1];

/**
 * Spross-style Popover reveal: starts from 0.92 (subtle, restrained scale)
 * instead of dramatic 0 -> 1 zoom.
 */
export const POPOVER_VARIANTS = {
  initial: { opacity: 0, scale: 0.92, y: 6 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: SPRING_SNAPPY,
  },
  exit: {
    opacity: 0,
    scale: 0.94,
    y: 4,
    transition: { duration: 0.14, ease: EASE_FUNCTIONAL },
  },
};

/**
 * Layered Drawer transition (spatial consistency: enters from right, exits back to right).
 */
export const OVERLAY_VARIANTS = {
  initial: {},
  animate: {},
  exit: {},
};

export const BACKDROP_VARIANTS = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: 0.22, ease: EASE_FUNCTIONAL },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.22, ease: [0.32, 0.72, 0, 1] as [number, number, number, number] },
  },
};

export const DRAWER_VARIANTS = {
  initial: { x: '100%' },
  animate: {
    x: 0,
    transition: SPRING_SURFACE,
  },
  exit: {
    x: '100%',
    transition: { duration: 0.22, ease: [0.32, 0.72, 0, 1] as [number, number, number, number] },
  },
};

/** Bottom sheet: enters from and leaves to the bottom edge. */
export const SHEET_VARIANTS = {
  initial: { y: '100%' },
  animate: { y: 0, transition: SPRING_SURFACE },
  exit: {
    y: '100%',
    transition: { duration: 0.2, ease: [0.32, 0.72, 0, 1] as [number, number, number, number] },
  },
};

/**
 * Staggered list item add/remove (wxad Functional Motion rule):
 * - Enter: layout/position first, opacity slightly delayed.
 * - Exit: opacity fades out first, height/position collapses after.
 */
export const LIST_ITEM_VARIANTS = {
  initial: { opacity: 0, y: 6 },
  animate: {
    opacity: 1,
    y: 0,
    transition: {
      y: { duration: 0.2, ease: EASE_FUNCTIONAL },
      opacity: { duration: 0.18, delay: 0.05 },
    },
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: {
      opacity: { duration: 0.12 },
      y: { duration: 0.18, delay: 0.06, ease: EASE_FUNCTIONAL },
    },
  },
};
