// A module run as a viewer scene (#91): the session's room assets, the run's poses.v2
// (with hazard markers) or a labelled room-only shake, and the bundled meshes to stream.

import type { SafeTwinApi } from '../api/SafeTwinApi';
import type { ModuleRunResult } from '../api/types';
import { viewerPosesFromDocument, viewerRoomFromAssets } from './fromContracts';
import type { ViewerObject, ViewerPoses, ViewerRoom } from './messages';
import { spikeGround } from './syntheticPoses';

export interface RunScene {
  room: ViewerRoom;
  objects: ViewerObject[];
  poses: ViewerPoses;
  /** true when the poses come from the engine; false = room shake only (labelled). */
  enginePoses: boolean;
  meshStream: { objectId: string; load: () => Promise<string> }[];
}

export function roomShakeOnly(): ViewerPoses {
  const frames = Math.round(spikeGround.durationSec * 60) + 1;
  return { fps: 60, durationSec: (frames - 1) / 60, ground: spikeGround, tracks: [] };
}

export async function buildRunScene(
  api: SafeTwinApi,
  sessionId: string,
  run: ModuleRunResult,
  /** Bundled meshes by twin `asset.url` (offline). */
  loadersByUrl: Record<string, () => Promise<string>> = {},
): Promise<RunScene> {
  const assets = await api.getRoomAssets(sessionId);
  const { room, objects } = viewerRoomFromAssets(assets, (url) => api.assetUri(url));
  const urlOf = new Map(assets.objects.map((o) => [o.objectId, o.asset.url]));
  const meshStream = objects
    .filter((o) => !o.mesh)
    .flatMap((o) => {
      const url = urlOf.get(o.id);
      const load = url ? loadersByUrl[url] : undefined;
      return load ? [{ objectId: o.id, load }] : [];
    });
  const { keyframesUrl, format } = run.playback;
  if (format === 'poses.v2' && keyframesUrl) {
    const poses = viewerPosesFromDocument(await api.getPoses(keyframesUrl));
    return { room, objects, poses, enginePoses: true, meshStream };
  }
  return { room, objects, poses: roomShakeOnly(), enginePoses: false, meshStream };
}
