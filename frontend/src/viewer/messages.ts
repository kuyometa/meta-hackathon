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
  /** Doors, drawn as outlines that turn red when blocked (#129). */
  openings?: ViewerOpening[];
  /** The room's own wall and floor colours, kept in both themes (the demo room, #155). */
  shell?: { wall: string; floor: string };
}

export interface ViewerOpening {
  id: string;
  /** Centre of the opening's bottom edge, room frame. */
  position: Vec3;
  widthM: number;
  heightM?: number;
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

/** One object's motion, poses.v2 layout (#66): 3 / 4 numbers per frame, t = i / fps. */
export interface PoseTrack {
  objectId: string;
  positions: number[];
  /** [x, y, z, w] per frame. */
  quaternions: number[];
}

/** What the viewer plays: a poses.v2 document, or synthetic tracks in the same layout. */
export interface ViewerPoses {
  fps: number;
  durationSec: number;
  /** Floor offset per frame (3 per frame); moves the whole room group. */
  floor?: number[];
  /** Parametric scene.v1 shake, used only when `floor` is absent. */
  ground?: GroundShake;
  tracks: PoseTrack[];
  /** Hazard markers (poses.v2 `markers`); high / medium are drawn from `timeSec` on. */
  markers?: ViewerMarker[];
  /** Wheelchair routes drawn as a road on the floor (#178). */
  routes?: ViewerRoute[];
}

/** A route on the floor: `[x, z]` points in room metres, from the door. */
export interface ViewerRoute {
  id: string;
  status: 'clear' | 'blocked';
  widthM: number;
  points: [number, number][];
}

export interface ViewerMarker {
  objectId: string;
  timeSec: number;
  /** `note`: a low rule-check finding, drawn quieter (#178). */
  severity: 'high' | 'medium' | 'low' | 'note';
  event?: string;
  /** For path_obstructed: the opening (door) it blocks. */
  targetId?: string;
}

/** React Native → page. */
export type ViewerCommand =
  | { type: 'loadRoom'; room: ViewerRoom; objects: ViewerObject[] }
  /** Replace an object's box with this GLB (e.g. a bundled mesh as a data: URI). */
  | { type: 'setMesh'; objectId: string; uri: string }
  | { type: 'play'; poses?: ViewerPoses }
  | { type: 'pause' }
  | { type: 'seek'; t: number }
  /** A slow turn of the room (the scan preview, #189). */
  | { type: 'spin'; on: boolean }
  /** Viewer settings, always sent whole (see ViewerSettings). */
  | ({ type: 'settings' } & ViewerSettings);

export interface ViewerSettings {
  /** iOS Reduce Motion: no camera follow, no marker pulses (#129). */
  reduceMotion: boolean;
  /** The app's light/dark theme; the 3D room uses the matching palette (#136). */
  colorScheme: 'light' | 'dark';
}

/** Page → React Native. */
export type ViewerEvent =
  | { type: 'ready'; threeRevision: string; bootMs: number; webgl2: boolean; gpu: string }
  /** Boxes are placed; `meshPending` GLBs load next, one at a time. */
  | { type: 'loaded'; ms: number; objectCount: number; meshPending: number }
  | { type: 'mesh'; objectId: string; ok: boolean; ms: number; triangles?: number }
  | {
      type: 'meshesDone';
      ms: number;
      meshCount: number;
      meshErrors: string[];
      triangles: number;
      textures: number;
    }
  | { type: 'fps'; fps: number; t: number; playing: boolean }
  | { type: 'ended'; t: number }
  | { type: 'error'; message: string; detail?: string };

const EVENT_TYPES = new Set(['ready', 'loaded', 'mesh', 'meshesDone', 'fps', 'ended', 'error']);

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

/**
 * Commands to send once the page reports `ready`. A page (re)loaded after a content-process
 * crash starts with default settings, so the current settings go first; queued settings
 * are older than `settings` and are dropped.
 */
export function readyCommands(pending: ViewerCommand[], settings: ViewerSettings): ViewerCommand[] {
  return [{ type: 'settings', ...settings }, ...pending.filter((c) => c.type !== 'settings')];
}
