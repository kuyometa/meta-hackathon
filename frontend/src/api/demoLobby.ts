// The office lobby (#194, #195): contracts/fixtures/demo-lobby, bundled by
// scripts/sync-fixtures.mjs. A second recorded room next to the bedroom, recorded with
// physics_mujoco at every slider stop (levels.json): baseline, the anchored phone booth
// (`anchorOne`, levels.json's 'anchor-booth') and all fixes, their comparisons and poses.v2.
// Imports are listed one by one so Metro bundles them (generated from levels.json).

import request_mmi5_baseline from '../../assets/demo/demo-lobby/earthquake.run-request.mmi5.baseline.json';
import run_mmi5_baseline from '../../assets/demo/demo-lobby/earthquake.run.mmi5.baseline.json';
import poses_mmi5_baseline from '../../assets/demo/demo-lobby/run_earthquake_mj_3743515551c3.poses.json';
import request_mmi5_anchorOne from '../../assets/demo/demo-lobby/earthquake.run-request.mmi5.anchor-booth.json';
import run_mmi5_anchorOne from '../../assets/demo/demo-lobby/earthquake.run.mmi5.anchor-booth.json';
import poses_mmi5_anchorOne from '../../assets/demo/demo-lobby/run_earthquake_mj_489343a3c961.poses.json';
import request_mmi5_fixed from '../../assets/demo/demo-lobby/earthquake.run-request.mmi5.fixed.json';
import run_mmi5_fixed from '../../assets/demo/demo-lobby/earthquake.run.mmi5.fixed.json';
import poses_mmi5_fixed from '../../assets/demo/demo-lobby/run_earthquake_mj_bded07158414.poses.json';
import compare_mmi5_anchorOne from '../../assets/demo/demo-lobby/earthquake.compare.mmi5.anchor-booth.json';
import compare_mmi5_fixed from '../../assets/demo/demo-lobby/earthquake.compare.mmi5.fixed.json';
import request_mmi6_baseline from '../../assets/demo/demo-lobby/earthquake.run-request.mmi6.baseline.json';
import run_mmi6_baseline from '../../assets/demo/demo-lobby/earthquake.run.mmi6.baseline.json';
import poses_mmi6_baseline from '../../assets/demo/demo-lobby/run_earthquake_mj_861ddd369df7.poses.json';
import request_mmi6_anchorOne from '../../assets/demo/demo-lobby/earthquake.run-request.mmi6.anchor-booth.json';
import run_mmi6_anchorOne from '../../assets/demo/demo-lobby/earthquake.run.mmi6.anchor-booth.json';
import poses_mmi6_anchorOne from '../../assets/demo/demo-lobby/run_earthquake_mj_8cba26ec7b6d.poses.json';
import request_mmi6_fixed from '../../assets/demo/demo-lobby/earthquake.run-request.mmi6.fixed.json';
import run_mmi6_fixed from '../../assets/demo/demo-lobby/earthquake.run.mmi6.fixed.json';
import poses_mmi6_fixed from '../../assets/demo/demo-lobby/run_earthquake_mj_69a9596e9d1a.poses.json';
import compare_mmi6_anchorOne from '../../assets/demo/demo-lobby/earthquake.compare.mmi6.anchor-booth.json';
import compare_mmi6_fixed from '../../assets/demo/demo-lobby/earthquake.compare.mmi6.fixed.json';
import request_mmi7_baseline from '../../assets/demo/demo-lobby/earthquake.run-request.mmi7.baseline.json';
import run_mmi7_baseline from '../../assets/demo/demo-lobby/earthquake.run.mmi7.baseline.json';
import poses_mmi7_baseline from '../../assets/demo/demo-lobby/run_earthquake_mj_0fa078421642.poses.json';
import request_mmi7_anchorOne from '../../assets/demo/demo-lobby/earthquake.run-request.mmi7.anchor-booth.json';
import run_mmi7_anchorOne from '../../assets/demo/demo-lobby/earthquake.run.mmi7.anchor-booth.json';
import poses_mmi7_anchorOne from '../../assets/demo/demo-lobby/run_earthquake_mj_a6bc1fece34a.poses.json';
import request_mmi7_fixed from '../../assets/demo/demo-lobby/earthquake.run-request.mmi7.fixed.json';
import run_mmi7_fixed from '../../assets/demo/demo-lobby/earthquake.run.mmi7.fixed.json';
import poses_mmi7_fixed from '../../assets/demo/demo-lobby/run_earthquake_mj_521faa87d2ec.poses.json';
import compare_mmi7_anchorOne from '../../assets/demo/demo-lobby/earthquake.compare.mmi7.anchor-booth.json';
import compare_mmi7_fixed from '../../assets/demo/demo-lobby/earthquake.compare.mmi7.fixed.json';
import request_mmi8_baseline from '../../assets/demo/demo-lobby/earthquake.run-request.mmi8.baseline.json';
import run_mmi8_baseline from '../../assets/demo/demo-lobby/earthquake.run.mmi8.baseline.json';
import poses_mmi8_baseline from '../../assets/demo/demo-lobby/run_earthquake_mj_cd0e4b3339ec.poses.json';
import request_mmi8_anchorOne from '../../assets/demo/demo-lobby/earthquake.run-request.mmi8.anchor-booth.json';
import run_mmi8_anchorOne from '../../assets/demo/demo-lobby/earthquake.run.mmi8.anchor-booth.json';
import poses_mmi8_anchorOne from '../../assets/demo/demo-lobby/run_earthquake_mj_521c1233d82a.poses.json';
import request_mmi8_fixed from '../../assets/demo/demo-lobby/earthquake.run-request.mmi8.fixed.json';
import run_mmi8_fixed from '../../assets/demo/demo-lobby/earthquake.run.mmi8.fixed.json';
import poses_mmi8_fixed from '../../assets/demo/demo-lobby/run_earthquake_mj_edaa1b6d739b.poses.json';
import compare_mmi8_anchorOne from '../../assets/demo/demo-lobby/earthquake.compare.mmi8.anchor-booth.json';
import compare_mmi8_fixed from '../../assets/demo/demo-lobby/earthquake.compare.mmi8.fixed.json';
import request_violent_baseline from '../../assets/demo/demo-lobby/earthquake.run-request.strong.baseline.json';
import run_violent_baseline from '../../assets/demo/demo-lobby/earthquake.run.strong.baseline.json';
import poses_violent_baseline from '../../assets/demo/demo-lobby/run_earthquake_mj_078877d6a9eb.poses.json';
import request_violent_anchorOne from '../../assets/demo/demo-lobby/earthquake.run-request.strong.anchor-booth.json';
import run_violent_anchorOne from '../../assets/demo/demo-lobby/earthquake.run.strong.anchor-booth.json';
import poses_violent_anchorOne from '../../assets/demo/demo-lobby/run_earthquake_mj_6189f7dae483.poses.json';
import request_violent_fixed from '../../assets/demo/demo-lobby/earthquake.run-request.strong.fixed.json';
import run_violent_fixed from '../../assets/demo/demo-lobby/earthquake.run.strong.fixed.json';
import poses_violent_fixed from '../../assets/demo/demo-lobby/run_earthquake_mj_e6e73f60cb5e.poses.json';
import compare_violent_anchorOne from '../../assets/demo/demo-lobby/earthquake.compare.strong.anchor-booth.json';
import compare_violent_fixed from '../../assets/demo/demo-lobby/earthquake.compare.strong.fixed.json';
import roomJson from '../../assets/demo/demo-lobby/room-session.json';
import { analysisByScenario } from './demoLobbyAdvice';
import { buildDemoRoom } from './demoRoomData';

export type { DemoFix, DemoLevel } from './demoRoomData';

export const demoLobby = buildDemoRoom({
  room: roomJson,
  levels: [
    {
      scenarioId: 'shake_training_mmi5_v1',
      requests: { baseline: request_mmi5_baseline, anchorOne: request_mmi5_anchorOne, fixed: request_mmi5_fixed },
      runs: { baseline: run_mmi5_baseline, anchorOne: run_mmi5_anchorOne, fixed: run_mmi5_fixed },
      compares: { anchorOne: compare_mmi5_anchorOne, fixed: compare_mmi5_fixed },
    },
    {
      scenarioId: 'shake_training_mmi6_v1',
      requests: { baseline: request_mmi6_baseline, anchorOne: request_mmi6_anchorOne, fixed: request_mmi6_fixed },
      runs: { baseline: run_mmi6_baseline, anchorOne: run_mmi6_anchorOne, fixed: run_mmi6_fixed },
      compares: { anchorOne: compare_mmi6_anchorOne, fixed: compare_mmi6_fixed },
    },
    {
      scenarioId: 'shake_training_mmi7_v1',
      requests: { baseline: request_mmi7_baseline, anchorOne: request_mmi7_anchorOne, fixed: request_mmi7_fixed },
      runs: { baseline: run_mmi7_baseline, anchorOne: run_mmi7_anchorOne, fixed: run_mmi7_fixed },
      compares: { anchorOne: compare_mmi7_anchorOne, fixed: compare_mmi7_fixed },
    },
    {
      scenarioId: 'shake_training_mmi8_v1',
      requests: { baseline: request_mmi8_baseline, anchorOne: request_mmi8_anchorOne, fixed: request_mmi8_fixed },
      runs: { baseline: run_mmi8_baseline, anchorOne: run_mmi8_anchorOne, fixed: run_mmi8_fixed },
      compares: { anchorOne: compare_mmi8_anchorOne, fixed: compare_mmi8_fixed },
    },
    {
      scenarioId: 'shake_training_strong_v1',
      requests: { baseline: request_violent_baseline, anchorOne: request_violent_anchorOne, fixed: request_violent_fixed },
      runs: { baseline: run_violent_baseline, anchorOne: run_violent_anchorOne, fixed: run_violent_fixed },
      compares: { anchorOne: compare_violent_anchorOne, fixed: compare_violent_fixed },
    },
  ],
  poses: [poses_mmi5_baseline, poses_mmi5_anchorOne, poses_mmi5_fixed, poses_mmi6_baseline, poses_mmi6_anchorOne, poses_mmi6_fixed, poses_mmi7_baseline, poses_mmi7_anchorOne, poses_mmi7_fixed, poses_mmi8_baseline, poses_mmi8_anchorOne, poses_mmi8_fixed, poses_violent_baseline, poses_violent_anchorOne, poses_violent_fixed],
  analysisByScenario,
});
