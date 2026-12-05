// Scenes the viewer can play (#36): the demo room through SafeTwinApi (offline in mock
// mode, the backend in http mode), and the #58 synthetic spike scene.

import { fixtures } from '../api/fixtures';
import type { SafeTwinApi } from '../api/SafeTwinApi';
import { SAMPLE_GLB_DATA_URI } from '../../viewer/dist/viewerBundle';
import { roomAssetsFromSession, viewerPosesFromDocument, viewerRoomFromAssets } from './fromContracts';
import type { ViewerObject, ViewerPoses, ViewerRoom } from './messages';
import { spikeGround, spikePoseTracks, spikeViewerRoom } from './syntheticPoses';

export interface ViewerScene {
  title: string;
  room: ViewerRoom;
  objects: ViewerObject[];
  poses: ViewerPoses;
  /** Source labels shown as badges (never hidden). */
  badges: string[];
  /** Meshes the app streams into the page after the boxes (bundled GLBs). */
  meshStream?: { objectId: string; load: () => Promise<string> }[];
}

/**
 * The scanned demo room (#80, #97): the metric twin (door, wall-mounted items) with its 9
 * bundled SAM 3D meshes over boxes. Its recorded run is `physics_shake` without pose
 * keyframes, so objects stay put and the room shakes with the labelled synthetic floor
 * motion until simulation exports poses for this room (#96).
 */
export function realDemoRoomScene(loaders: Record<string, () => Promise<string>>): ViewerScene {
  const session = fixtures.scannedRoom;
  const run = fixtures.scannedRunShake;
  const { room, objects } = viewerRoomFromAssets(roomAssetsFromSession(session), () => null);
  const meshStream = objects
    .filter((o) => loaders[o.id])
    .map((o) => ({ objectId: o.id, load: loaders[o.id] }));
  const frames = Math.round(spikeGround.durationSec * 60) + 1;
  return {
    title: 'Scanned demo room',
    room,
    objects,
    poses: { fps: 60, durationSec: (frames - 1) / 60, ground: spikeGround, tracks: [] },
    badges: [
      'room: cached (fal SAM 3 + SAM 3D, auto scale)',
      `run: cached ${run.engine}`,
      'shake: synthetic, no object motion yet',
      `${meshStream.length} meshes`,
    ],
    meshStream,
  };
}

/** Room assets + the baseline earthquake run + its poses.v2 document. */
export async function loadDemoRoomScene(api: SafeTwinApi): Promise<ViewerScene> {
  const sessionId = fixtures.demoRoom.sessionId;
  const [assets, run] = await Promise.all([
    api.getRoomAssets(sessionId),
    api.runModule('earthquake', fixtures.runRequestMujoco),
  ]);
  const { keyframesUrl, format } = run.playback;
  if (format !== 'poses.v2' || !keyframesUrl) {
    throw new Error(`Run ${run.runId} has no poses.v2 playback (format ${format ?? 'none'})`);
  }
  const poses = viewerPosesFromDocument(await api.getPoses(keyframesUrl));
  const { room, objects } = viewerRoomFromAssets(assets, (url) => api.assetUri(url));
  const meshes = objects.filter((o) => o.mesh).length;
  return {
    title: 'Fixture room',
    room,
    objects,
    poses,
    badges: [
      `room: ${assets.source}`,
      `run: ${run.source}`,
      run.engine,
      meshes ? `${meshes} meshes` : 'boxes (no meshes yet)',
    ],
  };
}

/** #58 spike: the R3F twin plus one bundled GLB, 10 s of synthetic 60 fps tracks. */
export function spikeScene(): ViewerScene {
  const { room, objects } = spikeViewerRoom(SAMPLE_GLB_DATA_URI);
  return {
    title: 'Viewer spike',
    room,
    objects,
    poses: spikePoseTracks(),
    badges: ['synthetic poses', 'sample GLB'],
  };
}
