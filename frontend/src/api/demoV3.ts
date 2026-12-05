// The demo room (#155): contracts/fixtures/demo-v3, bundled by scripts/sync-fixtures.mjs.
// The human's room from the bed side (view D, corrected in #152), recorded with
// physics_mujoco at every intensity stop of the slider (levels.json, #153): baseline, the
// anchored bookshelf and all fixes, their comparisons and poses.v2.
// Imports are listed one by one so Metro bundles them (generated from levels.json).

import request_mmi5_baseline from '../../assets/demo/demo-v3/earthquake.run-request.mmi5.baseline.json';
import run_mmi5_baseline from '../../assets/demo/demo-v3/earthquake.run.mmi5.baseline.json';
import poses_mmi5_baseline from '../../assets/demo/demo-v3/run_earthquake_mj_05b25f1430a9.poses.json';
import request_mmi5_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.run-request.mmi5.anchor-bookshelf.json';
import run_mmi5_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.run.mmi5.anchor-bookshelf.json';
import poses_mmi5_anchorBookshelf from '../../assets/demo/demo-v3/run_earthquake_mj_d7175782c2da.poses.json';
import request_mmi5_fixed from '../../assets/demo/demo-v3/earthquake.run-request.mmi5.fixed.json';
import run_mmi5_fixed from '../../assets/demo/demo-v3/earthquake.run.mmi5.fixed.json';
import poses_mmi5_fixed from '../../assets/demo/demo-v3/run_earthquake_mj_ab7ff18f1f60.poses.json';
import compare_mmi5_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.compare.mmi5.anchor-bookshelf.json';
import compare_mmi5_fixed from '../../assets/demo/demo-v3/earthquake.compare.mmi5.fixed.json';
import request_mmi6_baseline from '../../assets/demo/demo-v3/earthquake.run-request.mmi6.baseline.json';
import run_mmi6_baseline from '../../assets/demo/demo-v3/earthquake.run.mmi6.baseline.json';
import poses_mmi6_baseline from '../../assets/demo/demo-v3/run_earthquake_mj_2498ac5bdae1.poses.json';
import request_mmi6_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.run-request.mmi6.anchor-bookshelf.json';
import run_mmi6_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.run.mmi6.anchor-bookshelf.json';
import poses_mmi6_anchorBookshelf from '../../assets/demo/demo-v3/run_earthquake_mj_cc99fd9c6c61.poses.json';
import request_mmi6_fixed from '../../assets/demo/demo-v3/earthquake.run-request.mmi6.fixed.json';
import run_mmi6_fixed from '../../assets/demo/demo-v3/earthquake.run.mmi6.fixed.json';
import poses_mmi6_fixed from '../../assets/demo/demo-v3/run_earthquake_mj_39910c0f9d8c.poses.json';
import compare_mmi6_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.compare.mmi6.anchor-bookshelf.json';
import compare_mmi6_fixed from '../../assets/demo/demo-v3/earthquake.compare.mmi6.fixed.json';
import request_mmi7_baseline from '../../assets/demo/demo-v3/earthquake.run-request.mmi7.baseline.json';
import run_mmi7_baseline from '../../assets/demo/demo-v3/earthquake.run.mmi7.baseline.json';
import poses_mmi7_baseline from '../../assets/demo/demo-v3/run_earthquake_mj_dc594ab14ed4.poses.json';
import request_mmi7_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.run-request.mmi7.anchor-bookshelf.json';
import run_mmi7_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.run.mmi7.anchor-bookshelf.json';
import poses_mmi7_anchorBookshelf from '../../assets/demo/demo-v3/run_earthquake_mj_2ebe866e01b6.poses.json';
import request_mmi7_fixed from '../../assets/demo/demo-v3/earthquake.run-request.mmi7.fixed.json';
import run_mmi7_fixed from '../../assets/demo/demo-v3/earthquake.run.mmi7.fixed.json';
import poses_mmi7_fixed from '../../assets/demo/demo-v3/run_earthquake_mj_19679ec52bea.poses.json';
import compare_mmi7_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.compare.mmi7.anchor-bookshelf.json';
import compare_mmi7_fixed from '../../assets/demo/demo-v3/earthquake.compare.mmi7.fixed.json';
import request_mmi8_baseline from '../../assets/demo/demo-v3/earthquake.run-request.mmi8.baseline.json';
import run_mmi8_baseline from '../../assets/demo/demo-v3/earthquake.run.mmi8.baseline.json';
import poses_mmi8_baseline from '../../assets/demo/demo-v3/run_earthquake_mj_851731b23ff4.poses.json';
import request_mmi8_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.run-request.mmi8.anchor-bookshelf.json';
import run_mmi8_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.run.mmi8.anchor-bookshelf.json';
import poses_mmi8_anchorBookshelf from '../../assets/demo/demo-v3/run_earthquake_mj_50e630cc6a6e.poses.json';
import request_mmi8_fixed from '../../assets/demo/demo-v3/earthquake.run-request.mmi8.fixed.json';
import run_mmi8_fixed from '../../assets/demo/demo-v3/earthquake.run.mmi8.fixed.json';
import poses_mmi8_fixed from '../../assets/demo/demo-v3/run_earthquake_mj_64beb358fb2a.poses.json';
import compare_mmi8_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.compare.mmi8.anchor-bookshelf.json';
import compare_mmi8_fixed from '../../assets/demo/demo-v3/earthquake.compare.mmi8.fixed.json';
import request_violent_baseline from '../../assets/demo/demo-v3/earthquake.run-request.strong.baseline.json';
import run_violent_baseline from '../../assets/demo/demo-v3/earthquake.run.strong.baseline.json';
import poses_violent_baseline from '../../assets/demo/demo-v3/run_earthquake_mj_fc4a8a79e3f9.poses.json';
import request_violent_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.run-request.strong.anchor-bookshelf.json';
import run_violent_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.run.strong.anchor-bookshelf.json';
import poses_violent_anchorBookshelf from '../../assets/demo/demo-v3/run_earthquake_mj_cdec3cdd7666.poses.json';
import request_violent_fixed from '../../assets/demo/demo-v3/earthquake.run-request.strong.fixed.json';
import run_violent_fixed from '../../assets/demo/demo-v3/earthquake.run.strong.fixed.json';
import poses_violent_fixed from '../../assets/demo/demo-v3/run_earthquake_mj_355fb32eb151.poses.json';
import compare_violent_anchorBookshelf from '../../assets/demo/demo-v3/earthquake.compare.strong.anchor-bookshelf.json';
import compare_violent_fixed from '../../assets/demo/demo-v3/earthquake.compare.strong.fixed.json';
import roomJson from '../../assets/demo/demo-v3/room-session.json';
import type {
  ComparisonResult,
  Intervention,
  ModuleRunRequest,
  ModuleRunResult,
  PosesDocument,
  RoomSession,
} from './types';
import { analysisByScenario } from './demoV3Advice';

const room = roomJson as unknown as RoomSession;
const asRequest = (j: unknown) => j as ModuleRunRequest;
const asRun = (j: unknown) => j as ModuleRunResult;
const asCompare = (j: unknown) => j as ComparisonResult;

export type DemoFix = 'anchorBookshelf' | 'fixed';

export interface DemoLevel {
  scenarioId: string;
  requests: { baseline: ModuleRunRequest; anchorBookshelf: ModuleRunRequest; fixed: ModuleRunRequest };
  runs: { baseline: ModuleRunResult; anchorBookshelf: ModuleRunResult; fixed: ModuleRunResult };
  compares: Record<DemoFix, ComparisonResult>;
}

/** The recorded sets by scenario id, in slider order (Moderate to Violent). */
const levels: DemoLevel[] = [
  {
    scenarioId: 'shake_training_mmi5_v1',
    requests: { baseline: asRequest(request_mmi5_baseline), anchorBookshelf: asRequest(request_mmi5_anchorBookshelf), fixed: asRequest(request_mmi5_fixed) },
    runs: { baseline: asRun(run_mmi5_baseline), anchorBookshelf: asRun(run_mmi5_anchorBookshelf), fixed: asRun(run_mmi5_fixed) },
    compares: { anchorBookshelf: asCompare(compare_mmi5_anchorBookshelf), fixed: asCompare(compare_mmi5_fixed) },
  },
  {
    scenarioId: 'shake_training_mmi6_v1',
    requests: { baseline: asRequest(request_mmi6_baseline), anchorBookshelf: asRequest(request_mmi6_anchorBookshelf), fixed: asRequest(request_mmi6_fixed) },
    runs: { baseline: asRun(run_mmi6_baseline), anchorBookshelf: asRun(run_mmi6_anchorBookshelf), fixed: asRun(run_mmi6_fixed) },
    compares: { anchorBookshelf: asCompare(compare_mmi6_anchorBookshelf), fixed: asCompare(compare_mmi6_fixed) },
  },
  {
    scenarioId: 'shake_training_mmi7_v1',
    requests: { baseline: asRequest(request_mmi7_baseline), anchorBookshelf: asRequest(request_mmi7_anchorBookshelf), fixed: asRequest(request_mmi7_fixed) },
    runs: { baseline: asRun(run_mmi7_baseline), anchorBookshelf: asRun(run_mmi7_anchorBookshelf), fixed: asRun(run_mmi7_fixed) },
    compares: { anchorBookshelf: asCompare(compare_mmi7_anchorBookshelf), fixed: asCompare(compare_mmi7_fixed) },
  },
  {
    scenarioId: 'shake_training_mmi8_v1',
    requests: { baseline: asRequest(request_mmi8_baseline), anchorBookshelf: asRequest(request_mmi8_anchorBookshelf), fixed: asRequest(request_mmi8_fixed) },
    runs: { baseline: asRun(run_mmi8_baseline), anchorBookshelf: asRun(run_mmi8_anchorBookshelf), fixed: asRun(run_mmi8_fixed) },
    compares: { anchorBookshelf: asCompare(compare_mmi8_anchorBookshelf), fixed: asCompare(compare_mmi8_fixed) },
  },
  {
    scenarioId: 'shake_training_strong_v1',
    requests: { baseline: asRequest(request_violent_baseline), anchorBookshelf: asRequest(request_violent_anchorBookshelf), fixed: asRequest(request_violent_fixed) },
    runs: { baseline: asRun(run_violent_baseline), anchorBookshelf: asRun(run_violent_anchorBookshelf), fixed: asRun(run_violent_fixed) },
    compares: { anchorBookshelf: asCompare(compare_violent_anchorBookshelf), fixed: asCompare(compare_violent_fixed) },
  },
];

const posesList = [
  poses_mmi5_baseline,
  poses_mmi5_anchorBookshelf,
  poses_mmi5_fixed,
  poses_mmi6_baseline,
  poses_mmi6_anchorBookshelf,
  poses_mmi6_fixed,
  poses_mmi7_baseline,
  poses_mmi7_anchorBookshelf,
  poses_mmi7_fixed,
  poses_mmi8_baseline,
  poses_mmi8_anchorBookshelf,
  poses_mmi8_fixed,
  poses_violent_baseline,
  poses_violent_anchorBookshelf,
  poses_violent_fixed,
] as unknown as PosesDocument[];

const allRuns = levels.flatMap((l) => [...Object.values(l.runs), ...Object.values(l.compares).flatMap((c) => [c.baseline, c.withInterventions])]);

/** The Violent stop: the full story (the bookshelf tips, the door is blocked). */
const violent = levels.find((l) => l.scenarioId === 'shake_training_strong_v1')!;

function levelFor(scenarioId: string | undefined): DemoLevel | undefined {
  return levels.find((l) => l.scenarioId === scenarioId);
}

function sameInterventions(a: Intervention[], b: Intervention[]): boolean {
  const key = (i: Intervention) => JSON.stringify([i.type, i.objectId, i.params ?? null]);
  return a.length === b.length && a.map(key).sort().join('|') === b.map(key).sort().join('|');
}

/** Which recorded fix these interventions are, if any (the same at every level). */
function fixOf(interventions: Intervention[]): DemoFix | null {
  if (sameInterventions(interventions, violent.requests.anchorBookshelf.interventions)) return 'anchorBookshelf';
  if (sameInterventions(interventions, violent.requests.fixed.interventions)) return 'fixed';
  return null;
}

export const demoV3 = {
  room,
  sessionId: room.sessionId,
  levels,
  levelFor,
  fixOf,
  /** The Violent stop's set, where the slider opens. */
  requests: violent.requests,
  runs: violent.runs,
  compares: violent.compares,
  /** poses.v2 by the run's `playback.keyframesUrl`. */
  posesByUrl: Object.fromEntries(
    posesList.map((p) => {
      const run = allRuns.find((r) => r.runId === p.runId)!;
      return [run.playback.keyframesUrl!, p];
    }),
  ) as Record<string, PosesDocument>,
  /** Offline advice for a level's baseline run (labelled demo, never Glimmer). */
  analysisFor(scenarioId: string | undefined) {
    return analysisByScenario[scenarioId ?? ''] ?? analysisByScenario[violent.scenarioId];
  },
  /** The run with this id, at any level. */
  runById(runId: string | null | undefined): ModuleRunResult | undefined {
    return allRuns.find((r) => r.runId === runId);
  },
} as const;

export type DemoV3 = typeof demoV3;

