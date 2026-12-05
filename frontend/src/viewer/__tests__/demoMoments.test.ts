import { demoV3 } from '../../api/demoV3';
import {
  CAMERA_FOLLOW,
  DOOR_COLOR,
  PULSE_SEC,
  cameraShake,
  doorState,
  pulseScale,
} from '../../../viewer/src/playback';
import { roomAssetsFromSession, viewerPosesFromDocument, viewerRoomFromAssets } from '../fromContracts';

describe('demo moments: the shake (#129)', () => {
  it('a marker pulses once (1 → 1.6 → 1) and never with Reduce Motion', () => {
    expect(pulseScale(0.9, 1, false)).toBe(1);
    expect(pulseScale(1 + PULSE_SEC / 2, 1, false)).toBeCloseTo(1.6);
    expect(pulseScale(1 + PULSE_SEC + 0.01, 1, false)).toBe(1);
    expect(pulseScale(1 + PULSE_SEC / 2, 1, true)).toBe(1);
    expect(pulseScale(2, null, false)).toBe(1);
    expect(PULSE_SEC).toBeLessThanOrEqual(0.5);
  });

  it('the camera follows a share of the floor, none with Reduce Motion', () => {
    expect(cameraShake([0.04, 0, -0.02], false, [0, 0, 0])).toEqual([0.04 * CAMERA_FOLLOW, 0, -0.02 * CAMERA_FOLLOW]);
    expect(cameraShake([0.04, 0, -0.02], true, [9, 9, 9]).map((v) => v + 0)).toEqual([0, 0, 0]);
    expect(CAMERA_FOLLOW).toBeLessThan(0.5);
  });

  it('the door turns red at the first path_obstructed on it, from the demo-v3 Violent baseline poses', () => {
    const poses = viewerPosesFromDocument(demoV3.posesByUrl[demoV3.runs.baseline.playback.keyframesUrl!]);
    const first = Math.min(
      ...poses.markers!.filter((m) => m.event === 'path_obstructed' && m.targetId === 'door_01').map((m) => m.timeSec),
    );
    expect(first).toBeCloseTo(3.64); // the desk slides into the way (#156)
    expect(doorState(poses.markers, 'door_01', first - 0.01)).toBe('clear');
    expect(doorState(poses.markers, 'door_01', first)).toBe('blocked');
    expect(doorState(poses.markers, 'door_02', 5)).toBe('clear');
    expect(DOOR_COLOR.blocked).not.toBe(DOOR_COLOR.clear);
  });

  it('with the bookshelf anchored the door stays green the whole run', () => {
    const poses = viewerPosesFromDocument(demoV3.posesByUrl[demoV3.runs.anchorBookshelf.playback.keyframesUrl!]);
    expect(doorState(poses.markers, 'door_01', poses.durationSec)).toBe('clear');
  });

  it('the viewer room carries the twin’s doors', () => {
    const { room } = viewerRoomFromAssets(roomAssetsFromSession(demoV3.room), () => null);
    expect(room.openings).toEqual([{ id: 'door_01', position: [1.4987, 0, 1.5038], widthM: 0.9, heightM: 2 }]);
  });
});
