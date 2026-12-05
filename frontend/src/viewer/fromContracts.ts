// Contract data → viewer messages (#36). Frame: contracts/README (y up, metres,
// base-footprint origin, Euler XYZ radians, local +z front).

import type { PosesDocument, RoomAssets, RoomSession, Vec3 } from '../api/types';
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

/** The twin in the shape of `GET /rooms/{id}/assets` (same transform, size and asset). */
export function roomAssetsFromSession(session: RoomSession): RoomAssets {
  const { width, length, height } = session.room.dimensionsM;
  return {
    apiVersion: 'v1',
    sessionId: session.sessionId,
    source: session.provenance.pipelineSource === 'user' ? 'demo' : session.provenance.pipelineSource,
    dimensionsM: { width, length, height },
    openings: session.openings.map((o) => ({ ...o })),
    objects: session.objects.map((o) => ({
      objectId: o.id,
      displayName: o.displayName,
      transform: o.transform,
      dimensionsM: o.dimensionsM,
      asset: o.asset,
    })),
  };
}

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
  return { room: { width, length, height }, objects };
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
  };
}
