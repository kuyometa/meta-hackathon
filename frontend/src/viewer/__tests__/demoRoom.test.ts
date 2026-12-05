import { demoV2 } from '../../api/demoV2';
import { fixtures } from '../../api/fixtures';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import { roomAssetsFromSession, viewerRoomFromAssets } from '../fromContracts';
import { realDemoRoomScene, scannedRunRequest } from '../scenes';

const loaders = Object.fromEntries(
  demoV2.room.objects.map((o) => [o.id, async () => `data:${o.id}`]),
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

  it('offline: the demo-v2 room plays its Strong engine poses, streams all 10 meshes, honest badges', async () => {
    const scene = await realDemoRoomScene(new MockSafeTwinApi(), loaders);
    expect(scene.objects).toHaveLength(10);
    expect(scene.room.width).toBeCloseTo(2.6501);
    // Wall items are mounted, not on the floor (ADR-0005).
    expect(scene.objects.find((o) => o.id === 'obj_07')?.position[1]).toBeGreaterThan(2);
    expect(scene.meshStream?.map((m) => m.objectId)).toEqual(demoV2.room.objects.map((o) => o.id));
    expect(await scene.meshStream?.[0].load()).toBe('data:obj_01');
    // The bookshelf has a real track from physics_mujoco.
    expect(scene.poses.tracks.map((t) => t.objectId)).toContain('obj_01');
    expect(scene.poses.fps).toBe(60);
    expect(scene.badges).toEqual(
      expect.arrayContaining(['run: cached_run', 'physics_mujoco', 'poses: engine', '10 meshes']),
    );
    // Recorded once: never shown as live.
    expect(scene.badges[0]).toMatch(/^room: cached/);
    expect(scene.poses.markers?.some((m) => m.objectId === 'obj_10' && m.event === 'fall')).toBe(true);
    expect(scene.poses.markers?.some((m) => m.objectId === 'obj_01' && m.event === 'tip')).toBe(true);
    expect(scene.poses.markers?.some((m) => m.event === 'path_obstructed')).toBe(true);

  });

  it('http-like: objects with a servable URL are fetched by the page, not streamed', async () => {
    const api = new MockSafeTwinApi({
      meshUris: { [demoV2.room.objects[1].asset.url!]: 'http://host/a.glb' },
    });
    const scene = await realDemoRoomScene(api, loaders);
    expect(scene.objects.find((o) => o.id === 'obj_02')?.mesh?.uri).toBe('http://host/a.glb');
    expect(scene.meshStream?.map((m) => m.objectId)).not.toContain('obj_02');
    expect(scene.meshStream).toHaveLength(9);
  });

  it('plays the recorded demo-v2 baseline request (Strong)', () => {
    expect(scannedRunRequest()).toEqual(demoV2.requests.baseline);
    expect(scannedRunRequest().scenario?.id).toBe('shake_training_strong_v1');
  });
});
