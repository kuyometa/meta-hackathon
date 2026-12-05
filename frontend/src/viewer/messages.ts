// Message schema of the WebView viewer bridge (#58). The page side is
// viewer/src/viewer.js. Frame and units: contracts/scene (y up, metres, seconds,
// radians, origin at the floor centre, local +z = front).

export type Vec3 = [number, number, number];
/** [x, y, z, w] */
export type Quat = [number, number, number, number];

export interface ViewerRoom {
  width: number;
  length: number;
  height: number;
}

export interface ViewerObject {
  id: string;
  label: string;
  /** Base-footprint centre in the room frame. */
  position: Vec3;
  quaternion: Quat;
  /** Box size; also the fallback when the mesh fails to load. */
  size: { width: number; height: number; depth: number };
  color?: string;
  /** glTF binary in the contract frame (metres, base-footprint origin, +z front). */
  mesh?: { uri: string };
}

export interface GroundShake {
  axis: Vec3;
  amplitudeM: number;
  frequencyHz: number;
  phaseRad: number;
  rampSec: number;
  durationSec: number;
}

/** Number of values per frame in `PoseTrack.poses`: px, py, pz, qx, qy, qz, qw. */
export const POSE_STRIDE = 7;

export interface PoseTrack {
  objectId: string;
  /** Flat array, POSE_STRIDE values per frame, frame i at t = i / fps. */
  poses: number[];
}

export interface PoseTrackSet {
  fps: number;
  durationSec: number;
  /** Displaces the whole room; tracks are relative to the shaking room (scene.v1). */
  ground?: GroundShake;
  tracks: PoseTrack[];
}

/** React Native → page. */
export type ViewerCommand =
  | { type: 'loadRoom'; room: ViewerRoom; objects: ViewerObject[] }
  | { type: 'play'; poses?: PoseTrackSet }
  | { type: 'pause' }
  | { type: 'seek'; t: number };

/** Page → React Native. */
export type ViewerEvent =
  | { type: 'ready'; threeRevision: string; bootMs: number; webgl2: boolean; gpu: string }
  | { type: 'loaded'; ms: number; objectCount: number; meshCount: number; meshErrors: string[] }
  | { type: 'fps'; fps: number; t: number; playing: boolean }
  | { type: 'ended'; t: number }
  | { type: 'error'; message: string; detail?: string };

const EVENT_TYPES = new Set(['ready', 'loaded', 'fps', 'ended', 'error']);

/** Parses a WebView message; anything that is not a known event becomes an `error`. */
export function parseViewerEvent(data: string): ViewerEvent {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return { type: 'error', message: 'invalid JSON from viewer', detail: data.slice(0, 200) };
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    EVENT_TYPES.has((value as { type?: unknown }).type as string)
  ) {
    return value as ViewerEvent;
  }
  return { type: 'error', message: 'unknown viewer event', detail: data.slice(0, 200) };
}

/** JavaScript to inject into the page to deliver one command. */
export function commandScript(command: ViewerCommand): string {
  return `window.__stViewer && window.__stViewer.receive(${JSON.stringify(command)}); true;`;
}
