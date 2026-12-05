// Types for viewer/src/playback.js (plain JS so the page needs no build step).
import type { GroundShake } from '../../src/viewer/messages';

export declare function groundDisplacement(
  shake: GroundShake | null | undefined,
  t: number,
): [number, number, number];
export declare function sampleVec3(
  values: ArrayLike<number>,
  fps: number,
  t: number,
  out: number[],
): number[] | null;
export declare function sampleQuat(
  values: ArrayLike<number>,
  fps: number,
  t: number,
  out: number[],
  o?: number,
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

// --- demo moments (#129) ---
export declare const PULSE_SEC: number;
export declare function pulseScale(t: number, eventT: number | null, reduceMotion: boolean): number;
export declare const DOOR_COLOR: { clear: string; blocked: string };
export declare function doorState(
  markers: { event?: string; targetId?: string; timeSec: number }[] | null | undefined,
  doorId: string,
  t: number,
): 'clear' | 'blocked';
export declare const CAMERA_FOLLOW: number;
export declare function cameraShake(floor: ArrayLike<number>, reduceMotion: boolean, out: number[]): number[];
