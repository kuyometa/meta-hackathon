// Scenes the viewer can play (#36): the demo room through SafeTwinApi (offline in mock
// mode, the backend in http mode), and the #58 synthetic spike scene.

import { fixtures } from '../api/fixtures';
import type { SafeTwinApi } from '../api/SafeTwinApi';
import type { ModuleRunRequest } from '../api/types';
import { SAMPLE_GLB_DATA_URI } from '../../viewer/dist/viewerBundle';
import { viewerPosesFromDocument, viewerRoomFromAssets } from './fromContracts';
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

/** The scanned demo room's baseline request: the contract's MuJoCo request on its session. */
export function scannedRunRequest(): ModuleRunRequest {
  return { ...fixtures.runRequestMujoco, sessionId: fixtures.scannedRoom.sessionId };
}

/**
 * The scanned demo room (#80, #97, #98) through SafeTwinApi: its metric twin, its
 * earthquake run and the engine's poses.v2, so the bookshelf really tips. Objects whose
 * mesh URL the API can serve (http mode) are fetched by the page; the rest stream the
 * bundled SAM 3D GLBs (offline).
 */
export async function realDemoRoomScene(
  api: SafeTwinApi,
  loaders: Record<string, () => Promise<string>>,
): Promise<ViewerScene> {
  const request = scannedRunRequest();
  const [assets, run] = await Promise.all([
    api.getRoomAssets(request.sessionId),
    api.runModule('earthquake', request),
  ]);
  const { room, objects } = viewerRoomFromAssets(assets, (url) => api.assetUri(url));
  const meshStream = objects
    .filter((o) => !o.mesh && loaders[o.id])
    .map((o) => ({ objectId: o.id, load: loaders[o.id] }));
  const { keyframesUrl, format } = run.playback;
  const poses =
    format === 'poses.v2' && keyframesUrl
      ? viewerPosesFromDocument(await api.getPoses(keyframesUrl))
      : null;
  const meshes = objects.filter((o) => o.mesh).length + meshStream.length;
  return {
    title: 'Scanned demo room',
    room,
    objects,
    poses: poses ?? syntheticShake(),
    badges: [
      `room: ${assets.source} (SAM 3 + SAM 3D, auto scale)`,
      `run: ${run.source}`,
      run.engine,
      poses ? 'poses: engine' : 'shake: synthetic, no object motion',
      `${meshes} meshes`,
    ],
    meshStream,
  };
}

function syntheticShake(): ViewerPoses {
  const frames = Math.round(spikeGround.durationSec * 60) + 1;
  return { fps: 60, durationSec: (frames - 1) / 60, ground: spikeGround, tracks: [] };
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
