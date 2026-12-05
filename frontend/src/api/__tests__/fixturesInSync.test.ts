// The bundled copies in assets/demo must equal contracts/fixtures (run
// `npm run sync:fixtures` after a contract change).
import contractAnalysis from '../../../../contracts/fixtures/earthquake.analysis.json';
import contractCompare from '../../../../contracts/fixtures/earthquake.compare.json';
import contractCompareMujoco from '../../../../contracts/fixtures/earthquake.compare.mujoco.json';
import contractDemoRoom from '../../../../contracts/fixtures/demo-room.json';
import contractJobDone from '../../../../contracts/fixtures/reconstruction-job.done.json';
import contractJobRunning from '../../../../contracts/fixtures/reconstruction-job.running.json';
import contractModules from '../../../../contracts/fixtures/modules.json';
import contractRoomAnalysis from '../../../../contracts/fixtures/room-analysis.demo.json';
import contractRoomAssets from '../../../../contracts/fixtures/room-assets.demo.json';
import contractRun from '../../../../contracts/fixtures/earthquake.run.json';
import contractRunMujoco from '../../../../contracts/fixtures/earthquake.run.mujoco.json';
import contractRunRequest from '../../../../contracts/fixtures/earthquake.run-request.json';
import contractRunRequestMujoco from '../../../../contracts/fixtures/earthquake.run-request.mujoco.json';
import contractScannedRoom from '../../../../contracts/fixtures/scanned-room/room.json';
import contractScannedRunShake from '../../../../contracts/fixtures/scanned-room/earthquake.run.shake.json';
import contractScannedRunMujoco from '../../../../contracts/fixtures/scanned-room/earthquake.run.mujoco.json';
import contractScannedCompareShake from '../../../../contracts/fixtures/scanned-room/earthquake.compare.shake.json';
import contractScannedCompareMujoco from '../../../../contracts/fixtures/scanned-room/earthquake.compare.mujoco.json';
import contractScannedPoses from '../../../../contracts/scene/fixtures/scanned-room/earthquake.poses.json';
import contractScannedPosesAnchored from '../../../../contracts/scene/fixtures/scanned-room/earthquake.anchored.poses.json';
import contractPlayback from '../../../../contracts/scene/fixtures/earthquake.playback.json';
import contractPoses from '../../../../contracts/scene/fixtures/earthquake.poses.json';
import { fixtures } from '../fixtures';

const pairs: [string, unknown, unknown][] = [
  ['demo-room', fixtures.demoRoom, contractDemoRoom],
  ['room-analysis.demo', fixtures.roomAnalysis, contractRoomAnalysis],
  ['room-assets.demo', fixtures.roomAssets, contractRoomAssets],
  ['reconstruction-job.running', fixtures.jobRunning, contractJobRunning],
  ['reconstruction-job.done', fixtures.jobDone, contractJobDone],
  ['modules', fixtures.modules, contractModules],
  ['earthquake.run-request', fixtures.runRequest, contractRunRequest],
  ['earthquake.run-request.mujoco', fixtures.runRequestMujoco, contractRunRequestMujoco],
  ['earthquake.run', fixtures.run, contractRun],
  ['earthquake.run.mujoco', fixtures.runMujoco, contractRunMujoco],
  ['earthquake.compare', fixtures.compare, contractCompare],
  ['earthquake.compare.mujoco', fixtures.compareMujoco, contractCompareMujoco],
  ['earthquake.analysis', fixtures.analysis, contractAnalysis],
  ['scene/earthquake.playback', fixtures.scenePlayback, contractPlayback],
  ['scene/earthquake.poses', fixtures.poses, contractPoses],
  ['scanned-room/room', fixtures.scannedRoom, contractScannedRoom],
  ['scanned-room/earthquake.run.shake', fixtures.scannedRunShake, contractScannedRunShake],
  ['scanned-room/earthquake.run.mujoco', fixtures.scannedRunMujoco, contractScannedRunMujoco],
  ['scanned-room/earthquake.compare.shake', fixtures.scannedCompareShake, contractScannedCompareShake],
  ['scanned-room/earthquake.compare.mujoco', fixtures.scannedCompareMujoco, contractScannedCompareMujoco],
  ['scene/scanned-room/earthquake.poses', fixtures.scannedPoses, contractScannedPoses],
  ['scene/scanned-room/earthquake.anchored.poses', fixtures.scannedPosesAnchored, contractScannedPosesAnchored],
];

describe('bundled fixtures match contracts/', () => {
  it.each(pairs)('%s', (_name, bundled, contract) => {
    expect(bundled).toEqual(contract);
  });
});
