import { fixtures } from '../../api/fixtures';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import { roomAssetsFromSession, viewerRoomFromAssets } from '../fromContracts';
import { realDemoRoomScene, scannedRunRequest } from '../scenes';

const loaders = Object.fromEntries(
  fixtures.scannedRoom.objects.map((o) => [o.id, async () => `data:${o.id}`]),
);

describe('scanned demo room (#80, #97, #98)', () => {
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
    expect(viewerRoomFromAssets(assets, () => null).objects.every((o) => !o.mesh)).toBe(true);
  });

  it('offline: plays the engine poses, streams all 9 bundled meshes, honest badges', async () => {
    const scene = await realDemoRoomScene(new MockSafeTwinApi(), loaders);
    expect(scene.objects).toHaveLength(9);
    expect(scene.room.width).toBeCloseTo(4.4415);
    // Wall items are mounted, not on the floor (ADR-0005).
    expect(scene.objects.find((o) => o.id === 'obj_07')?.position[1]).toBeGreaterThan(2);
    expect(scene.meshStream?.map((m) => m.objectId)).toEqual(fixtures.scannedRoom.objects.map((o) => o.id));
    expect(await scene.meshStream?.[0].load()).toBe('data:obj_01');
    // The bookshelf has a real track from physics_mujoco.
    expect(scene.poses.tracks.map((t) => t.objectId)).toContain('obj_01');
    expect(scene.poses.fps).toBe(60);
    expect(scene.badges).toEqual(
      expect.arrayContaining(['run: cached_run', 'physics_mujoco', 'poses: engine', '9 meshes']),
    );
  });

  it('http-like: objects with a servable URL are fetched by the page, not streamed', async () => {
    const api = new MockSafeTwinApi({
      meshUris: { [fixtures.scannedRoom.objects[1].asset.url!]: 'http://host/a.glb' },
    });
    const scene = await realDemoRoomScene(api, loaders);
    expect(scene.objects.find((o) => o.id === 'obj_02')?.mesh?.uri).toBe('http://host/a.glb');
    expect(scene.meshStream?.map((m) => m.objectId)).not.toContain('obj_02');
    expect(scene.meshStream).toHaveLength(8);
  });

  it('builds the scanned baseline request from the contract MuJoCo request', () => {
    expect(scannedRunRequest()).toEqual({ ...fixtures.runRequestMujoco, sessionId: 'sess_scanned_demo' });
  });
});
