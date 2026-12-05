// The canonical demo room (#80, #128): contracts/fixtures/demo-v2, bundled by
// scripts/sync-fixtures.mjs. One room (the human's, view B), three physics_mujoco runs
// on the Strong training shake, two before/after comparisons and their poses.v2.

import compareAnchorJson from '../../assets/demo/demo-v2/earthquake.compare.strong.anchor-bookshelf.json';
import compareFixedJson from '../../assets/demo/demo-v2/earthquake.compare.strong.fixed.json';
import requestAnchorJson from '../../assets/demo/demo-v2/earthquake.run-request.strong.anchor-bookshelf.json';
import requestBaselineJson from '../../assets/demo/demo-v2/earthquake.run-request.strong.baseline.json';
import requestFixedJson from '../../assets/demo/demo-v2/earthquake.run-request.strong.fixed.json';
import runAnchorJson from '../../assets/demo/demo-v2/earthquake.run.strong.anchor-bookshelf.json';
import runBaselineJson from '../../assets/demo/demo-v2/earthquake.run.strong.baseline.json';
import runFixedJson from '../../assets/demo/demo-v2/earthquake.run.strong.fixed.json';
import roomJson from '../../assets/demo/demo-v2/room-session.json';
import posesAnchorJson from '../../assets/demo/demo-v2/run_earthquake_mj_38f5d7237550.poses.json';
import posesBaselineJson from '../../assets/demo/demo-v2/run_earthquake_mj_8dfd3e5cf25a.poses.json';
import posesFixedJson from '../../assets/demo/demo-v2/run_earthquake_mj_b2ec9c1a8d7e.poses.json';
import type {
  ComparisonResult,
  ModuleRunRequest,
  ModuleRunResult,
  PosesDocument,
  RoomSession,
  SafetyAnalysis,
} from './types';

const room = roomJson as unknown as RoomSession;
const runs = {
  baseline: runBaselineJson as unknown as ModuleRunResult,
  anchorBookshelf: runAnchorJson as unknown as ModuleRunResult,
  fixed: runFixedJson as unknown as ModuleRunResult,
};
const posesList = [posesBaselineJson, posesAnchorJson, posesFixedJson] as unknown as PosesDocument[];

/**
 * Offline advice for this room until #127's recorded Glimmer analysis lands. Labelled
 * `demo` (never Glimmer); every line follows the baseline run's events.
 */
const analysis: SafetyAnalysis = {
  apiVersion: 'v1',
  moduleId: 'earthquake',
  runId: runs.baseline.runId,
  source: 'demo',
  headline: 'Anchor the bookshelf by the door',
  observations: [
    {
      objectId: 'obj_01',
      text: 'In this scenario the bookshelf tipped over and blocked the door.',
      basis: 'simulation_event',
      confidence: 'medium',
    },
    {
      objectId: 'obj_10',
      text: 'In this scenario the skateboard fell from the top of the shelf into the walkway.',
      basis: 'simulation_event',
      confidence: 'medium',
    },
    {
      objectId: 'obj_04',
      text: 'In this scenario the office chair rolled into other furniture and tipped.',
      basis: 'simulation_event',
      confidence: 'low',
    },
  ],
  recommendations: [
    {
      id: 'rec_01',
      title: 'Consider anchoring the bookshelf to the wall',
      why: 'It tipped in the simulation and blocked the door, the only exit.',
      actionType: 'anchor',
      targetObjectId: 'obj_01',
      priority: 'high',
      uncertainty: 'Wall type and existing anchoring could not be determined from the photo.',
      sourceRefs: ['src_afad_home_preparedness'],
    },
    {
      id: 'rec_02',
      title: 'Consider keeping the skateboard on the floor',
      why: 'It fell from the top of the shelf into the walkway in the simulation.',
      actionType: 'move_object',
      targetObjectId: 'obj_10',
      priority: 'medium',
      uncertainty: 'Its weight is a typical value, not measured.',
      sourceRefs: ['src_afad_home_preparedness'],
    },
    {
      id: 'rec_03',
      title: 'Consider locking the office chair’s castors or putting it away',
      why: 'It rolled into other furniture and tipped in the simulation.',
      actionType: 'anchor',
      targetObjectId: 'obj_04',
      priority: 'medium',
      uncertainty: 'Castor brakes could not be seen in the photo.',
      sourceRefs: ['src_afad_home_preparedness'],
    },
  ],
  sources: [
    {
      id: 'src_afad_home_preparedness',
      title: 'AFAD home earthquake preparedness guidance (placeholder — verify title and URL before demo)',
      publisher: 'AFAD',
      url: null,
      accessedAt: null,
    },
  ],
  followUpQuestion: null,
  disclaimer: 'Prevention awareness tool — not a professional safety or structural assessment.',
  modelRun: { provider: 'fixture', status: 'mock', latencyMs: null },
};

export const demoV2 = {
  room,
  sessionId: room.sessionId,
  requests: {
    baseline: requestBaselineJson as unknown as ModuleRunRequest,
    anchorBookshelf: requestAnchorJson as unknown as ModuleRunRequest,
    fixed: requestFixedJson as unknown as ModuleRunRequest,
  },
  runs,
  compares: {
    anchorBookshelf: compareAnchorJson as unknown as ComparisonResult,
    fixed: compareFixedJson as unknown as ComparisonResult,
  },
  /** poses.v2 by the run's `playback.keyframesUrl`. */
  posesByUrl: Object.fromEntries(
    posesList.map((p) => {
      const run = Object.values(runs).find((r) => r.runId === p.runId)!;
      return [run.playback.keyframesUrl!, p];
    }),
  ) as Record<string, PosesDocument>,
  analysis,
  /** The recorded level: Simulate pre-selects it for this room. */
  scenarioId: runs.baseline.scenario!.id,
} as const;

export type DemoV2 = typeof demoV2;
