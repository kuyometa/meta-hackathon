// Bundled copies of contracts/fixtures (scripts/sync-fixtures.mjs). Typed once here so
// the rest of the app sees contract types, never raw JSON.

import demoRoomJson from '../../assets/demo/demo-room.json';
import analysisJson from '../../assets/demo/earthquake.analysis.json';
import compareJson from '../../assets/demo/earthquake.compare.json';
import compareMujocoJson from '../../assets/demo/earthquake.compare.mujoco.json';
import runRequestJson from '../../assets/demo/earthquake.run-request.json';
import runRequestMujocoJson from '../../assets/demo/earthquake.run-request.mujoco.json';
import runJson from '../../assets/demo/earthquake.run.json';
import runMujocoJson from '../../assets/demo/earthquake.run.mujoco.json';
import modulesJson from '../../assets/demo/modules.json';
import jobDoneJson from '../../assets/demo/reconstruction-job.done.json';
import jobRunningJson from '../../assets/demo/reconstruction-job.running.json';
import roomAnalysisJson from '../../assets/demo/room-analysis.demo.json';
import roomAssetsJson from '../../assets/demo/room-assets.demo.json';
import scenePlaybackJson from '../../assets/demo/scene/earthquake.playback.json';
import posesJson from '../../assets/demo/scene/earthquake.poses.json';
import type {
  ComparisonResult,
  ModuleList,
  ModuleRunRequest,
  ModuleRunResult,
  PosesDocument,
  ReconstructionJob,
  RoomAnalysis,
  RoomAssets,
  RoomSession,
  SafetyAnalysis,
  ScenePlayback,
} from './types';

// JSON imports widen literals (e.g. 'v1' → string), so each one is asserted to its
// contract type. The fixture tests check the key fields at runtime.
export const fixtures = {
  demoRoom: demoRoomJson as unknown as RoomSession,
  roomAnalysis: roomAnalysisJson as unknown as RoomAnalysis,
  roomAssets: roomAssetsJson as unknown as RoomAssets,
  jobRunning: jobRunningJson as unknown as ReconstructionJob,
  jobDone: jobDoneJson as unknown as ReconstructionJob,
  modules: modulesJson as unknown as ModuleList,
  runRequest: runRequestJson as unknown as ModuleRunRequest,
  runRequestMujoco: runRequestMujocoJson as unknown as ModuleRunRequest,
  run: runJson as unknown as ModuleRunResult,
  runMujoco: runMujocoJson as unknown as ModuleRunResult,
  compare: compareJson as unknown as ComparisonResult,
  compareMujoco: compareMujocoJson as unknown as ComparisonResult,
  analysis: analysisJson as unknown as SafetyAnalysis,
  scenePlayback: scenePlaybackJson as unknown as ScenePlayback,
  poses: posesJson as unknown as PosesDocument,
} as const;

export type Fixtures = typeof fixtures;
