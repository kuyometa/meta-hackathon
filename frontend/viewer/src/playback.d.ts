// Types for viewer/src/playback.js (plain JS so the page needs no build step).
import type { GroundShake } from '../../src/viewer/messages';

export declare const POSE_STRIDE: 7;
export declare function groundDisplacement(
  shake: GroundShake | null | undefined,
  t: number,
): [number, number, number];
export declare function frameCount(poses: ArrayLike<number>): number;
export declare function samplePose(
  poses: ArrayLike<number>,
  fps: number,
  t: number,
  out: number[],
): number[] | null;
export declare function slerpInto(
  qa: ArrayLike<number>,
  oa: number,
  qb: ArrayLike<number>,
  ob: number,
  u: number,
  out: number[],
  oo: number,
): number[];
export interface PlaybackClock {
  readonly t: number;
  readonly playing: boolean;
  readonly duration: number;
  setDuration(d: number): void;
  play(): void;
  pause(): void;
  seek(t: number): void;
  tick(nowMs: number): boolean;
}
export declare function createClock(durationSec: number, maxStepSec?: number): PlaybackClock;
