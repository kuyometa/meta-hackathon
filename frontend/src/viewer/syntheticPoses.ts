// Synthetic 60 fps pose tracks for the viewer spike (#58), until the simulation's
// pose export (#51) lands. Uses the same tip maths as the R3F spike (src/scene/motion.ts).
// Frame: contracts/scene (y up, metres, local +z = front).

import { tipAngle, tipDurationSec } from '../scene/motion';
import { spikeObjects, spikeRoom } from '../scene/spikeTwin';
import {
  type GroundShake,
  type ViewerPoses,
  type Quat,
  type Vec3,
  type ViewerObject,
  type ViewerRoom,
} from './messages';

export function quatFromAxisAngle(axis: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

/** Hamilton product a ⊗ b (apply b, then a). */
export function quatMul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export const yawQuat = (yaw: number): Quat => quatFromAxisAngle([0, 1, 0], yaw);

/**
 * Pose of a block rocked by `theta` about a bottom edge: the front edge (local +z) for
 * theta ≥ 0, the back edge for theta < 0. +theta moves the top toward the front.
 */
export function edgeRockPose(
  base: Vec3,
  yaw: number,
  depth: number,
  theta: number,
): { position: Vec3; quaternion: Quat } {
  const s = theta >= 0 ? 1 : -1;
  const half = depth / 2;
  // Origin (base-footprint centre) rotated about the pivot edge, in the object frame.
  const ly = s * half * Math.sin(theta);
  const lz = s * half * (1 - Math.cos(theta));
  const position: Vec3 = [
    base[0] + lz * Math.sin(yaw),
    base[1] + ly,
    base[2] + lz * Math.cos(yaw),
  ];
  return { position, quaternion: quatMul(yawQuat(yaw), quatFromAxisAngle([1, 0, 0], theta)) };
}

/** Sine rocking under a half-sine envelope: zero (and continuous) at both ends. */
export function rockAngle(t: number, startSec: number, endSec: number, amp: number, hz: number) {
  if (t <= startSec || t >= endSec) return 0;
  const env = Math.sin((Math.PI * (t - startSec)) / (endSec - startSec));
  return amp * env * Math.sin(2 * Math.PI * hz * (t - startSec));
}

export const SPIKE_FPS = 60;
export const SPIKE_DURATION_SEC = 10;

export const spikeGround: GroundShake = {
  axis: [1, 0, 0],
  amplitudeM: 0.025,
  frequencyHz: 1.5,
  phaseRad: 0,
  rampSec: 2,
  durationSec: 8,
};

/** The R3F spike twin plus one GLB object (a floor lamp), in viewer form. */
export function spikeViewerRoom(lampMeshUri?: string): {
  room: ViewerRoom;
  objects: ViewerObject[];
} {
  const objects: ViewerObject[] = spikeObjects.map((o) => ({
    id: o.id,
    label: o.label,
    position: o.position,
    quaternion: yawQuat(o.yaw),
    size: o.size,
    color: o.color,
  }));
  objects.push({
    id: 'obj_lamp',
    label: 'Floor lamp (GLB)',
    position: [-1.5, 0, 0.9],
    quaternion: yawQuat(Math.PI / 2),
    size: { width: 0.4, height: 1.6, depth: 0.4 },
    color: '#C9B48A',
    mesh: lampMeshUri ? { uri: lampMeshUri } : undefined,
  });
  return { room: { ...spikeRoom }, objects };
}

const round5 = (v: number) => Math.round(v * 1e5) / 1e5;

interface TrackSpec {
  objectId: string;
  angle: (t: number) => number;
}

/**
 * 10 s at 60 fps for 3 objects: the bookshelf rocks then tips, the TV stand rocks, the
 * lamp rocks then tips. The room shakes for the first 8 s.
 */
export function spikePoseTracks(
  fps = SPIKE_FPS,
  durationSec = SPIKE_DURATION_SEC,
): ViewerPoses {
  const { objects } = spikeViewerRoom();
  const byId = new Map(objects.map((o) => [o.id, o]));
  const shelfTip = tipDurationSec(1.9);
  const lampTip = tipDurationSec(1.6);
  const specs: TrackSpec[] = [
    {
      objectId: 'obj_01',
      angle: (t) => rockAngle(t, 1.2, 3.2, 0.05, 1.5) + tipAngle(t, 3.2, shelfTip),
    },
    { objectId: 'obj_02', angle: (t) => rockAngle(t, 1, 8, 0.06, 1.5) },
    {
      objectId: 'obj_lamp',
      angle: (t) => rockAngle(t, 0.8, 5.5, 0.12, 1.5) + tipAngle(t, 5.5, lampTip),
    },
  ];
  const frames = Math.round(durationSec * fps) + 1;
  const tracks = specs.map(({ objectId, angle }) => {
    const o = byId.get(objectId);
    if (!o) throw new Error(`unknown object ${objectId}`);
    const yaw = 2 * Math.atan2(o.quaternion[1], o.quaternion[3]);
    const positions: number[] = [];
    const quaternions: number[] = [];
    for (let i = 0; i < frames; i++) {
      const { position, quaternion } = edgeRockPose(o.position, yaw, o.size.depth, angle(i / fps));
      positions.push(...position.map(round5));
      quaternions.push(...quaternion.map(round5));
    }
    return { objectId, positions, quaternions };
  });
  return { fps, durationSec, ground: spikeGround, tracks };
}
