// Contract data → viewer messages (#36). Frame: contracts/README (y up, metres,
// base-footprint origin, Euler XYZ radians, local +z front).

import { DEMO_SESSION_ID } from '../api/demo';
import type { PosesDocument, RoomAssets, Vec3 } from '../api/types';
import type { Quat, ViewerObject, ViewerPoses, ViewerRoom } from './messages';

/** Same as three.js `Quaternion.setFromEuler(new Euler(x, y, z, 'XYZ'))`. */
export function eulerXYZToQuat([x, y, z]: Vec3): Quat {
  const c1 = Math.cos(x / 2);
  const c2 = Math.cos(y / 2);
  const c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2);
  const s2 = Math.sin(y / 2);
  const s3 = Math.sin(z / 2);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}

/**
 * The demo room's real wall and floor colours (#155), averaged from the human's photos
 * (never committed): the evenly lit open wall left of the bed in view D, and the oak
 * laminate in front of the bed and rug in view B. Kept in light and dark mode.
 */
export const DEMO_ROOM_SHELL = { wall: '#D5D3CD', floor: '#AF9171' } as const;

/** Muted box colours (boxes are the labelled fallback; meshes bring their own). */
const BOX_COLORS = ['#B07A4F', '#6B7C85', '#8C6A9E', '#7D9A6B', '#C9B48A', '#5F8FA8', '#A86B6B'];

/**
 * Builds the viewer room from `GET /rooms/{id}/assets`. An object gets a mesh only when
 * its asset is a GLB and `meshUri` can turn its URL into something the page can load
 * (absolute http(s) or data:); otherwise it stays a box.
 */
export function viewerRoomFromAssets(
  assets: RoomAssets,
  meshUri: (url: string, objectId: string) => string | null,
): { room: ViewerRoom; objects: ViewerObject[] } {
  const objects = assets.objects.map((o, i): ViewerObject => {
    const uri =
      o.asset.kind !== 'primitive' && o.asset.url ? meshUri(o.asset.url, o.objectId) : null;
    return {
      id: o.objectId,
      label: o.displayName,
      position: [...o.transform.position],
      quaternion: eulerXYZToQuat(o.transform.rotation),
      size: { width: o.dimensionsM.width, height: o.dimensionsM.height, depth: o.dimensionsM.depth },
      color: BOX_COLORS[i % BOX_COLORS.length],
      mesh: uri ? { uri } : undefined,
    };
  });
  const { width, length, height } = assets.dimensionsM;
  const openings = assets.openings
    .filter((o) => o.kind === 'door')
    .map((o) => ({ id: o.id, position: [...o.position] as Vec3, widthM: o.widthM, heightM: o.heightM }));
  const shell = assets.sessionId === DEMO_SESSION_ID ? { ...DEMO_ROOM_SHELL } : undefined;
  return { room: { width, length, height, openings, ...(shell ? { shell } : {}) }, objects };
}

/** poses.v2 document → viewer pose set. Throws on arrays that break rule 3. */
export function viewerPosesFromDocument(doc: PosesDocument): ViewerPoses {
  const n = doc.frameCount;
  const bad: string[] = [];
  if (doc.floor.positions.length !== 3 * n) bad.push('floor');
  for (const t of doc.tracks) {
    if (t.positions.length !== 3 * n || t.quaternions.length !== 4 * n) bad.push(t.objectId);
  }
  if (bad.length) throw new Error(`poses.v2 array lengths do not match frameCount: ${bad.join(', ')}`);
  return {
    fps: doc.fps,
    durationSec: doc.durationSec,
    floor: doc.floor.positions,
    tracks: doc.tracks.map((t) => ({
      objectId: t.objectId,
      positions: t.positions,
      quaternions: t.quaternions,
    })),
    markers: (doc.markers ?? []).map((m) => ({
      objectId: m.objectId,
      timeSec: m.timeSec,
      severity: m.severity,
      event: m.event,
      ...(m.targetId ? { targetId: m.targetId } : {}),
    })),
  };
}

export { roomAssetsFromSession } from '../api/roomAssets';
