import { fixtures } from '../../api/fixtures';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import { buildRunScene } from '../runScene';

const scanned = fixtures.scannedRoom;
const byUrl = Object.fromEntries(scanned.objects.map((o) => [o.asset.url!, async () => `data:${o.id}`]));

describe('buildRunScene (#91)', () => {
  const api = new MockSafeTwinApi();

  it('scanned room: engine poses with hazard markers, bundled meshes by asset url', async () => {
    const s = await buildRunScene(api, scanned.sessionId, fixtures.scannedRunMujoco, byUrl);
    expect(s.enginePoses).toBe(true);
    expect(s.objects).toHaveLength(9);
    expect(s.meshStream).toHaveLength(9);
    expect(s.poses.markers?.find((m) => m.event === 'tip')).toMatchObject({ objectId: 'obj_01', severity: 'high' });
    expect(s.poses.markers).toHaveLength(fixtures.scannedPoses.markers.length);
  });

  it('the anchored run plays its own poses', async () => {
    const after = fixtures.scannedCompareMujoco.withInterventions;
    const s = await buildRunScene(api, scanned.sessionId, after, byUrl);
    expect(s.poses.markers?.some((m) => m.objectId === 'obj_01' && m.event === 'tip')).toBe(false);
  });

  it('a run without poses shakes the room only, labelled', async () => {
    const s = await buildRunScene(api, scanned.sessionId, fixtures.scannedRunShake, byUrl);
    expect(s.enginePoses).toBe(false);
    expect(s.poses.tracks).toEqual([]);
    expect(s.poses.ground).toBeDefined();
  });

  it('never puts the scanned meshes on another room', async () => {
    const s = await buildRunScene(api, fixtures.demoRoom.sessionId, fixtures.runMujoco, byUrl);
    expect(s.meshStream).toEqual([]);
  });
});
