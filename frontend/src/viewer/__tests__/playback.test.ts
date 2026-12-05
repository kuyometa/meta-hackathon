import {
  createClock,
  groundDisplacement,
  sampleQuat,
  sampleVec3,
} from '../../../viewer/src/playback';
import { spikeGround } from '../syntheticPoses';

const S = Math.SQRT1_2;

describe('viewer playback maths', () => {
  it('matches the scene.v1 ground shake and is zero outside the window', () => {
    expect(groundDisplacement(spikeGround, 0)).toEqual([0, 0, 0]);
    expect(groundDisplacement(spikeGround, 9)).toEqual([0, 0, 0]);
    expect(groundDisplacement(null, 1)).toEqual([0, 0, 0]);
    // t = 1/6 s: sin(2π · 1.5 / 6) = 1, ramp = (1/6) / 2
    const [x, y, z] = groundDisplacement(spikeGround, 1 / 6);
    expect(x).toBeCloseTo(0.025 / 12, 9);
    expect(y).toBe(0);
    expect(z).toBe(0);
  });

  it('lerps position and slerps rotation between frames (poses.v2 layout)', () => {
    // Two frames at 2 fps: origin/identity → (1, 0, 0) rotated 90° about y.
    const positions = [0, 0, 0, 1, 0, 0];
    const quaternions = [0, 0, 0, 1, 0, S, 0, S];
    const p = sampleVec3(positions, 2, 0.25, [0, 0, 0]);
    expect(p?.[0]).toBeCloseTo(0.5);
    const q = sampleQuat(quaternions, 2, 0.25, [0, 0, 0, 1]);
    // Halfway = 45° about y.
    expect(q?.[1]).toBeCloseTo(Math.sin(Math.PI / 8));
    expect(q?.[3]).toBeCloseTo(Math.cos(Math.PI / 8));
  });

  it('holds frame 0 before the start and the last frame after the end', () => {
    const positions = [0, 0, 0, 2, 0, 0];
    expect(sampleVec3(positions, 10, -1, [0, 0, 0])?.[0]).toBe(0);
    expect(sampleVec3(positions, 10, 5, [0, 0, 0])?.[0]).toBe(2);
    expect(sampleVec3([], 10, 0, [0, 0, 0])).toBeNull();
    expect(sampleQuat([], 10, 0, [0, 0, 0, 1])).toBeNull();
  });

  it('takes the short way round for opposite-sign quaternions', () => {
    // q and −q are the same rotation; the midpoint must stay that rotation.
    const q = sampleQuat([0, 0, 0, 1, 0, 0, 0, -1], 1, 0.5, [0, 0, 0, 1]);
    expect(Math.abs(q?.[3] ?? 0)).toBeCloseTo(1);
  });

  it('writes at an offset', () => {
    const out = [9, 9, 9, 0, 0, 0, 0];
    sampleQuat([0, 0, 0, 1], 60, 0, out, 3);
    expect(out).toEqual([9, 9, 9, 0, 0, 0, 1]);
  });

  it('clock plays, clamps frame gaps, ends and replays', () => {
    const clock = createClock(1, 0.1);
    expect(clock.tick(0)).toBe(false);
    clock.play();
    clock.tick(1000);
    clock.tick(1050);
    expect(clock.t).toBeCloseTo(0.05);
    clock.tick(5000); // a 4 s stall advances at most 0.1 s
    expect(clock.t).toBeCloseTo(0.15);
    clock.pause();
    clock.tick(6000);
    expect(clock.t).toBeCloseTo(0.15);
    clock.seek(0.95);
    clock.play();
    clock.tick(7000);
    expect(clock.tick(7100)).toBe(true);
    expect(clock.t).toBe(1);
    expect(clock.playing).toBe(false);
    clock.play(); // replay from the start after the end
    expect(clock.t).toBe(0);
  });
});
