import { fixtures } from '../../api/fixtures';
import { roomAssetsFromSession, viewerRoomFromAssets } from '../fromContracts';
import { realDemoRoomScene } from '../scenes';

describe('scanned demo room (#80, #97)', () => {
  it('maps the twin to room assets without losing transforms or assets', () => {
    const session = fixtures.scannedRoom;
    const assets = roomAssetsFromSession(session);
    expect(assets.objects).toHaveLength(session.objects.length);
    expect(assets.dimensionsM.width).toBe(session.room.dimensionsM.width);
    assets.objects.forEach((o, i) => {
      expect(o.objectId).toBe(session.objects[i].id);
      expect(o.transform).toEqual(session.objects[i].transform);
      expect(o.asset).toEqual(session.objects[i].asset);
    });
    const { objects } = viewerRoomFromAssets(assets, () => null);
    expect(objects.every((o) => !o.mesh)).toBe(true);
  });

  it('streams one bundled mesh per object, after boxes, with honest badges', async () => {
    const loaders = Object.fromEntries(
      fixtures.scannedRoom.objects.map((o) => [o.id, async () => `data:${o.id}`]),
    );
    const scene = realDemoRoomScene(loaders);
    expect(scene.objects).toHaveLength(9);
    // Wall items are mounted, not on the floor (ADR-0005).
    expect(scene.objects.find((o) => o.id === 'obj_07')?.position[1]).toBeGreaterThan(2);
    expect(scene.room.width).toBeCloseTo(4.4415);
    expect(scene.meshStream?.map((m) => m.objectId)).toEqual(
      fixtures.scannedRoom.objects.map((o) => o.id),
    );
    expect(await scene.meshStream?.[0].load()).toBe('data:obj_01');
    expect(scene.poses.tracks).toEqual([]);
    expect(scene.poses.ground).toBeDefined();
    expect(scene.badges.join(' ')).toMatch(/cached/);
    expect(scene.badges.join(' ')).toMatch(/synthetic/);
  });

  it('skips objects without a bundled mesh (they stay boxes)', () => {
    const scene = realDemoRoomScene({ obj_02: async () => 'data:x' });
    expect(scene.meshStream?.map((m) => m.objectId)).toEqual(['obj_02']);
  });
});
