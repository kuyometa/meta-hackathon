// Scenes the viewer can play (#36): the demo room through SafeTwinApi (offline in mock
// mode, the backend in http mode), and the #58 synthetic spike scene.

import { fixtures } from '../api/fixtures';
import type { SafeTwinApi } from '../api/SafeTwinApi';
import { SAMPLE_GLB_DATA_URI } from '../../viewer/dist/viewerBundle';
import { viewerPosesFromDocument, viewerRoomFromAssets } from './fromContracts';
import type { ViewerObject, ViewerPoses, ViewerRoom } from './messages';
import { spikePoseTracks, spikeViewerRoom } from './syntheticPoses';

export interface ViewerScene {
  title: string;
  room: ViewerRoom;
  objects: ViewerObject[];
  poses: ViewerPoses;
  /** Source labels shown as badges (never hidden). */
  badges: string[];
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
    title: 'Demo room',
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
