import {
  createClock,
  groundDisplacement,
  samplePose,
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

  it('lerps position and slerps rotation between frames', () => {
    // Two frames at 2 fps: origin/identity → (1, 0, 0) rotated 90° about y.
    const poses = [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, S, 0, S];
    const out = new Array(7);
    samplePose(poses, 2, 0.25, out);
    expect(out[0]).toBeCloseTo(0.5);
    // Halfway = 45° about y.
    expect(out[4]).toBeCloseTo(Math.sin(Math.PI / 8));
    expect(out[6]).toBeCloseTo(Math.cos(Math.PI / 8));
  });

  it('clamps to the first and last frame', () => {
    const poses = [0, 0, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 0, 1];
    const out = new Array(7);
    expect(samplePose(poses, 10, -1, out)?.[0]).toBe(0);
    expect(samplePose(poses, 10, 5, out)?.[0]).toBe(2);
    expect(samplePose([], 10, 0, out)).toBeNull();
  });

  it('takes the short way round for opposite-sign quaternions', () => {
    // q and −q are the same rotation; the midpoint must stay that rotation.
    const poses = [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, -1];
    const out = new Array(7);
    samplePose(poses, 1, 0.5, out);
    expect(Math.abs(out[6])).toBeCloseTo(1);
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
