// A module run as a viewer scene (#91): the session's room assets, the run's poses.v2
// (with hazard markers) or a labelled room-only shake, and the bundled meshes to stream.

import type { SafeTwinApi } from '../api/SafeTwinApi';
import type { ModuleRunResult } from '../api/types';
import { viewerPosesFromDocument, viewerRoomFromAssets } from './fromContracts';
import type { ViewerObject, ViewerPoses, ViewerRoom, ViewerRoute } from './messages';
import { spikeGround } from './syntheticPoses';

export interface RunScene {
  room: ViewerRoom;
  objects: ViewerObject[];
  poses: ViewerPoses;
  /** true when the poses come from the engine; false = room shake only (labelled). */
  enginePoses: boolean;
  /** A rule check (Child Safety, #168): nothing moves, the findings are marked. */
  still?: boolean;
  meshStream: { objectId: string; load: () => Promise<string> }[];
}

export function roomShakeOnly(): ViewerPoses {
  const frames = Math.round(spikeGround.durationSec * 60) + 1;
  return { fps: 60, durationSec: (frames - 1) / 60, ground: spikeGround, tracks: [] };
}

/** Engines that check the room without moving it (Child Safety, Accessibility). */
export const RULE_ENGINES = ['static_rules', 'reach_and_path'];

/** Seconds between two findings' markers appearing in the still room (#168). */
export const FINDING_STEP_SEC = 0.6;

/** A still room whose findings are marked one after another, worst first (#168). */
export function stillWithFindings(run: ModuleRunResult): ViewerPoses {
  const rank: Record<string, number> = { high: 0, medium: 1, low: 2 };
  const marked = run.findings
    .filter((f) => f.severity in rank)
    .sort((a, b) => rank[a.severity] - rank[b.severity]);
  // Wheelchair routes (#178): `routes` in the run result (contracts #179).
  const routes = ((run as unknown as { routes?: ViewerRoute[] }).routes ?? []).map((r) => ({
    id: r.id,
    status: r.status,
    widthM: r.widthM,
    points: r.points,
  }));
  return {
    fps: 60,
    durationSec: FINDING_STEP_SEC * (marked.length + 1),
    floor: [0, 0, 0],
    tracks: [],
    ...(routes.length ? { routes } : {}),
    markers: marked.map((f, i) => ({
      objectId: f.objectId,
      timeSec: FINDING_STEP_SEC * (i + 1),
      // Low findings get the quieter `note` marker (#178).
      severity: f.severity === 'low' ? ('note' as const) : (f.severity as 'high' | 'medium'),
      event: f.rule,
    })),
  };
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
  if (RULE_ENGINES.includes(run.engine ?? '')) {
    return { room, objects, poses: stillWithFindings(run), enginePoses: false, still: true, meshStream };
  }
  const { keyframesUrl, format } = run.playback;
  if (format === 'poses.v2' && keyframesUrl) {
    const poses = viewerPosesFromDocument(await api.getPoses(keyframesUrl));
    return { room, objects, poses, enginePoses: true, meshStream };
  }
  return { room, objects, poses: roomShakeOnly(), enginePoses: false, meshStream };
}

/** Longest wait for meshes before the shake starts anyway (boxes stand in for the rest). */
export const MESH_WAIT_MS = 12000;

/**
 * GLBs the page will load for this scene: those it fetches itself (`mesh.uri`) and those
 * the app streams in. The shake starts once this many have loaded or failed (#136), so
 * GLB parsing and first-use shader compiles don't stall the playback.
 */
export function expectedMeshes(scene: Pick<RunScene, 'objects' | 'meshStream'>): number {
  return scene.objects.filter((o) => o.mesh?.uri).length + scene.meshStream.length;
}
