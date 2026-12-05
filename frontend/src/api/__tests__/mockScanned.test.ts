import { fixtures } from '../fixtures';
import { MockSafeTwinApi } from '../MockSafeTwinApi';

const sessionId = fixtures.scannedRoom.sessionId;
const mujoco = { ...fixtures.runRequestMujoco, sessionId };
const shake = { ...fixtures.runRequest, sessionId };
const anchored = [{ type: 'anchor_assumed' as const, objectId: 'obj_01' }];

describe('MockSafeTwinApi: the scanned demo room session (#80)', () => {
  const api = new MockSafeTwinApi();

  it('serves its own runs and compares; other sessions keep the synthetic room', async () => {
    expect((await api.runModule('earthquake', mujoco)).runId).toBe(fixtures.scannedRunMujoco.runId);
    expect((await api.runModule('earthquake', shake)).runId).toBe(fixtures.scannedRunShake.runId);
    expect((await api.runModule('earthquake', fixtures.runRequestMujoco)).runId).toBe(fixtures.runMujoco.runId);
    const cmp = await api.compare('earthquake', { ...mujoco, interventions: anchored });
    expect(cmp.diff.blockedRoutesBefore).toEqual(['door_01']);
    expect(cmp.diff.blockedRoutesAfter).toEqual([]);
    expect((await api.compare('earthquake', { ...shake, interventions: anchored })).withInterventions.events).toEqual([]);
  });

  it('serves the engine poses for both MuJoCo runs', async () => {
    const cmp = fixtures.scannedCompareMujoco;
    expect(await api.getPoses(cmp.baseline.playback.keyframesUrl!)).toEqual(fixtures.scannedPoses);
    expect(await api.getPoses(cmp.withInterventions.playback.keyframesUrl!)).toEqual(fixtures.scannedPosesAnchored);
  });

  it('serves its twin and assets', async () => {
    expect(api.getSavedTwin(sessionId)).toEqual(fixtures.scannedRoom);
    const assets = await api.getRoomAssets(sessionId);
    expect(assets.sessionId).toBe(sessionId);
    expect(assets.objects).toHaveLength(9);
  });

  it('never pairs the synthetic-room analysis with the scanned room', async () => {
    await expect(
      api.getAgentAnalysis({ apiVersion: 'v1', sessionId, moduleId: 'earthquake', runId: fixtures.scannedRunMujoco.runId, profile: {} }),
    ).rejects.toMatchObject({ code: 'analysis_unavailable' });
  });
});
