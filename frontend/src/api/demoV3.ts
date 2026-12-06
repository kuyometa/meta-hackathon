// The demo room (#155): contracts/fixtures/demo-v3, bundled by scripts/sync-fixtures.mjs.
// The human's room from the bed side (view D, corrected in #152), recorded with
// physics_mujoco at every intensity stop of the slider (levels.json, #153): baseline, the
// anchored bookshelf (`anchorOne`) and all fixes, their comparisons and poses.v2.
// Imports are listed one by one so Metro bundles them (generated from levels.json).

import request_mmi5_baseline from '../../assets/demo/demo-v3/earthquake.run-request.mmi5.baseline.json';
import run_mmi5_baseline from '../../assets/demo/demo-v3/earthquake.run.mmi5.baseline.json';
import poses_mmi5_baseline from '../../assets/demo/demo-v3/run_earthquake_mj_2394e5d05b58.poses.json';
import request_mmi5_anchorOne from '../../assets/demo/demo-v3/earthquake.run-request.mmi5.anchor-bookshelf.json';
import run_mmi5_anchorOne from '../../assets/demo/demo-v3/earthquake.run.mmi5.anchor-bookshelf.json';
import poses_mmi5_anchorOne from '../../assets/demo/demo-v3/run_earthquake_mj_73c123878625.poses.json';
import request_mmi5_fixed from '../../assets/demo/demo-v3/earthquake.run-request.mmi5.fixed.json';
import run_mmi5_fixed from '../../assets/demo/demo-v3/earthquake.run.mmi5.fixed.json';
import poses_mmi5_fixed from '../../assets/demo/demo-v3/run_earthquake_mj_02d9ce238973.poses.json';
import compare_mmi5_anchorOne from '../../assets/demo/demo-v3/earthquake.compare.mmi5.anchor-bookshelf.json';
import compare_mmi5_fixed from '../../assets/demo/demo-v3/earthquake.compare.mmi5.fixed.json';
import request_mmi6_baseline from '../../assets/demo/demo-v3/earthquake.run-request.mmi6.baseline.json';
import run_mmi6_baseline from '../../assets/demo/demo-v3/earthquake.run.mmi6.baseline.json';
import poses_mmi6_baseline from '../../assets/demo/demo-v3/run_earthquake_mj_5715a4ab6957.poses.json';
import request_mmi6_anchorOne from '../../assets/demo/demo-v3/earthquake.run-request.mmi6.anchor-bookshelf.json';
import run_mmi6_anchorOne from '../../assets/demo/demo-v3/earthquake.run.mmi6.anchor-bookshelf.json';
import poses_mmi6_anchorOne from '../../assets/demo/demo-v3/run_earthquake_mj_a9f03611e48f.poses.json';
import request_mmi6_fixed from '../../assets/demo/demo-v3/earthquake.run-request.mmi6.fixed.json';
import run_mmi6_fixed from '../../assets/demo/demo-v3/earthquake.run.mmi6.fixed.json';
import poses_mmi6_fixed from '../../assets/demo/demo-v3/run_earthquake_mj_56ebd3d65d98.poses.json';
import compare_mmi6_anchorOne from '../../assets/demo/demo-v3/earthquake.compare.mmi6.anchor-bookshelf.json';
import compare_mmi6_fixed from '../../assets/demo/demo-v3/earthquake.compare.mmi6.fixed.json';
import request_mmi7_baseline from '../../assets/demo/demo-v3/earthquake.run-request.mmi7.baseline.json';
import run_mmi7_baseline from '../../assets/demo/demo-v3/earthquake.run.mmi7.baseline.json';
import poses_mmi7_baseline from '../../assets/demo/demo-v3/run_earthquake_mj_691427f27668.poses.json';
import request_mmi7_anchorOne from '../../assets/demo/demo-v3/earthquake.run-request.mmi7.anchor-bookshelf.json';
import run_mmi7_anchorOne from '../../assets/demo/demo-v3/earthquake.run.mmi7.anchor-bookshelf.json';
import poses_mmi7_anchorOne from '../../assets/demo/demo-v3/run_earthquake_mj_8a1caf9a568c.poses.json';
import request_mmi7_fixed from '../../assets/demo/demo-v3/earthquake.run-request.mmi7.fixed.json';
import run_mmi7_fixed from '../../assets/demo/demo-v3/earthquake.run.mmi7.fixed.json';
import poses_mmi7_fixed from '../../assets/demo/demo-v3/run_earthquake_mj_5d76d397a833.poses.json';
import compare_mmi7_anchorOne from '../../assets/demo/demo-v3/earthquake.compare.mmi7.anchor-bookshelf.json';
import compare_mmi7_fixed from '../../assets/demo/demo-v3/earthquake.compare.mmi7.fixed.json';
import request_mmi8_baseline from '../../assets/demo/demo-v3/earthquake.run-request.mmi8.baseline.json';
import run_mmi8_baseline from '../../assets/demo/demo-v3/earthquake.run.mmi8.baseline.json';
import poses_mmi8_baseline from '../../assets/demo/demo-v3/run_earthquake_mj_6cd5451158ce.poses.json';
import request_mmi8_anchorOne from '../../assets/demo/demo-v3/earthquake.run-request.mmi8.anchor-bookshelf.json';
import run_mmi8_anchorOne from '../../assets/demo/demo-v3/earthquake.run.mmi8.anchor-bookshelf.json';
import poses_mmi8_anchorOne from '../../assets/demo/demo-v3/run_earthquake_mj_d4d2079e281c.poses.json';
import request_mmi8_fixed from '../../assets/demo/demo-v3/earthquake.run-request.mmi8.fixed.json';
import run_mmi8_fixed from '../../assets/demo/demo-v3/earthquake.run.mmi8.fixed.json';
import poses_mmi8_fixed from '../../assets/demo/demo-v3/run_earthquake_mj_6154b8528050.poses.json';
import compare_mmi8_anchorOne from '../../assets/demo/demo-v3/earthquake.compare.mmi8.anchor-bookshelf.json';
import compare_mmi8_fixed from '../../assets/demo/demo-v3/earthquake.compare.mmi8.fixed.json';
import request_violent_baseline from '../../assets/demo/demo-v3/earthquake.run-request.strong.baseline.json';
import run_violent_baseline from '../../assets/demo/demo-v3/earthquake.run.strong.baseline.json';
import poses_violent_baseline from '../../assets/demo/demo-v3/run_earthquake_mj_467a2d4d31fd.poses.json';
import request_violent_anchorOne from '../../assets/demo/demo-v3/earthquake.run-request.strong.anchor-bookshelf.json';
import run_violent_anchorOne from '../../assets/demo/demo-v3/earthquake.run.strong.anchor-bookshelf.json';
import poses_violent_anchorOne from '../../assets/demo/demo-v3/run_earthquake_mj_f856fa22d9ea.poses.json';
import request_violent_fixed from '../../assets/demo/demo-v3/earthquake.run-request.strong.fixed.json';
import run_violent_fixed from '../../assets/demo/demo-v3/earthquake.run.strong.fixed.json';
import poses_violent_fixed from '../../assets/demo/demo-v3/run_earthquake_mj_6c0c44c436d4.poses.json';
import compare_violent_anchorOne from '../../assets/demo/demo-v3/earthquake.compare.strong.anchor-bookshelf.json';
import compare_violent_fixed from '../../assets/demo/demo-v3/earthquake.compare.strong.fixed.json';
import roomJson from '../../assets/demo/demo-v3/room-session.json';
import { analysisByScenario } from './demoV3Advice';
import { buildDemoRoom } from './demoRoomData';

export type { DemoFix, DemoLevel } from './demoRoomData';

export const demoV3 = buildDemoRoom({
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

export type DemoV3 = typeof demoV3;
