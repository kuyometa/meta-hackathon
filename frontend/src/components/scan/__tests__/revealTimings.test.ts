import { MAX_REVEAL_MS, revealTimings } from '../revealTimings';

describe('scan reveal timings (#129)', () => {
  it('fades boxes in ~150 ms apart and stays within 3 s', () => {
    const t = revealTimings(10, false);
    expect(t.stepMs).toBe(150);
    expect(t.totalMs).toBeLessThanOrEqual(MAX_REVEAL_MS);
  });

  it('squeezes the step for many boxes, never over 3 s', () => {
    for (const n of [0, 1, 25, 80]) expect(revealTimings(n, false).totalMs).toBeLessThanOrEqual(MAX_REVEAL_MS);
    expect(revealTimings(80, false).stepMs).toBeLessThan(150);
  });

  it('Reduce Motion: no fades, everything at once, a short hold', () => {
    expect(revealTimings(10, true)).toMatchObject({ stepMs: 0, fadeInMs: 0, fadeOutMs: 0 });
  });
});
