import { groundDisplacement, tipAngle, tipDurationSec, type GroundShake } from '../motion';

const shake: GroundShake = {
  axis: [1, 0, 0],
  amplitudeM: 0.025,
  frequencyHz: 1.5,
  phaseRad: 0,
  rampSec: 0,
  durationSec: 5,
};

describe('groundDisplacement', () => {
  it('is zero before the start and after the end', () => {
    expect(groundDisplacement(shake, 0)).toEqual([0, 0, 0]);
    expect(groundDisplacement(shake, 5)).toEqual([0, 0, 0]);
    expect(groundDisplacement(shake, 7)).toEqual([0, 0, 0]);
  });

  it('peaks at the amplitude along the axis', () => {
    const quarterPeriod = 1 / (4 * shake.frequencyHz);
    const [x, y, z] = groundDisplacement(shake, quarterPeriod);
    expect(x).toBeCloseTo(0.025, 6);
    expect(y).toBe(0);
    expect(z).toBe(0);
  });

  it('applies the linear ramp and the phase (scene.v1 formula)', () => {
    const ramped = { ...shake, rampSec: 3, phaseRad: 4.017637 };
    const t = 1.2;
    const expected = (t / 3) * 0.025 * Math.sin(2 * Math.PI * 1.5 * t + 4.017637);
    expect(groundDisplacement(ramped, t)[0]).toBeCloseTo(expected, 9);
  });
});

describe('tipAngle', () => {
  const onset = 2.1;
  const duration = tipDurationSec(1.9);

  it('stays upright until the onset', () => {
    expect(tipAngle(0, onset, duration)).toBe(0);
    expect(tipAngle(onset, onset, duration)).toBe(0);
  });

  it('eases in and ends lying flat (π/2), then holds', () => {
    const mid = tipAngle(onset + duration / 2, onset, duration);
    expect(mid).toBeCloseTo(Math.PI / 8, 9);
    expect(tipAngle(onset + duration, onset, duration)).toBeCloseTo(Math.PI / 2, 9);
    expect(tipAngle(onset + 10, onset, duration)).toBeCloseTo(Math.PI / 2, 9);
  });

  it('tips a 1.9 m bookshelf in about 0.44 s', () => {
    expect(duration).toBeCloseTo(0.44, 2);
  });
});
