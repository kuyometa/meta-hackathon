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

// --- room look (#136) ---
export interface RoomSize {
  width: number;
  length: number;
  height: number;
}
export interface ViewAngles {
  azimuthDeg: number;
  elevationDeg: number;
  margin: number;
}
export declare const START_VIEW: ViewAngles;
export declare function startView(
  room: RoomSize,
  fovDeg: number,
  aspect: number,
  view?: ViewAngles,
): { position: [number, number, number]; target: [number, number, number]; distance: number };
export declare function wallVisibility(
  cam: ArrayLike<number>,
  room: Pick<RoomSize, 'width' | 'length'>,
): { back: boolean; left: boolean; right: boolean };
export declare function gridSegments(width: number, length: number, cell?: number): [number, number, number, number][];
export interface RoomPalette {
  background: string;
  wall: string;
  floor: string;
  grid: string;
  gridOpacity: number;
  hemisphere: number;
  sun: number;
  environment: number;
}
export declare const ROOM_PALETTES: { light: RoomPalette; dark: RoomPalette };
/** A room's own wall and floor colours (hex), kept in both themes. */
export interface RoomShell {
  wall: string;
  floor: string;
}
export declare function roomPalette(colorScheme: string | undefined, shell?: RoomShell | null): RoomPalette;
/** Where a blocked route leaves the clear road: its last point shared with a clear route (0 if none). */
export declare function branchStart(points: [number, number][], clearPaths: [number, number][][]): number;
