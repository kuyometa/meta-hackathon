// Scan reveal timings (#129): boxes fade in one by one, hold, then cross-fade into the
// 3D room. Always ≤ 3 s; with Reduce Motion everything shows at once, no fades.

export const MAX_REVEAL_MS = 3000;

export interface RevealTimings {
  /** Delay between two boxes. */
  stepMs: number;
  fadeInMs: number;
  holdMs: number;
  fadeOutMs: number;
  totalMs: number;
}

export function revealTimings(boxCount: number, reduceMotion: boolean): RevealTimings {
  if (reduceMotion) return { stepMs: 0, fadeInMs: 0, holdMs: 1200, fadeOutMs: 0, totalMs: 1200 };
  const fadeInMs = 200;
  const holdMs = 600;
  const fadeOutMs = 300;
  const budget = MAX_REVEAL_MS - fadeInMs - holdMs - fadeOutMs;
  const n = Math.max(1, boxCount);
  const stepMs = Math.min(150, Math.floor(budget / n));
  const totalMs = (n - 1) * stepMs + fadeInMs + holdMs + fadeOutMs;
  return { stepMs, fadeInMs, holdMs, fadeOutMs, totalMs };
}
