import { demoV3 } from '../../api/demoV3';
import { fixtures } from '../../api/fixtures';
import { HttpSafeTwinApi } from '../../api/HttpSafeTwinApi';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { PosesDocument, RoomAssets } from '../../api/types';
import { DEMO_ROOM_SHELL, eulerXYZToQuat, viewerPosesFromDocument, viewerRoomFromAssets } from '../fromContracts';
import { isAllowedViewerNavigation } from '../navigation';
import { loadDemoRoomScene, spikeScene } from '../scenes';

const S = Math.SQRT1_2;

describe('contract → viewer', () => {
  it('maps Euler XYZ like three.js', () => {
    expect(eulerXYZToQuat([0, 0, 0])).toEqual([0, 0, 0, 1]);
    eulerXYZToQuat([0, -Math.PI / 2, 0]).forEach((v, i) => expect(v).toBeCloseTo([0, -S, 0, S][i]));
    // Reference values from three r187: new Quaternion().setFromEuler(new Euler(x, y, z, 'XYZ')).
    const q = eulerXYZToQuat([Math.PI / 2, Math.PI / 2, 0]);
    [0.5, 0.5, 0.5, 0.5].forEach((v, i) => expect(q[i]).toBeCloseTo(v, 4));
    const r = eulerXYZToQuat([0.3, -1.1, 0.7]);
    [-0.05754, -0.52917, 0.215672, 0.818629].forEach((v, i) => expect(r[i]).toBeCloseTo(v, 5));
  });

  it('places each demo object where frame 0 of the poses fixture starts it', () => {
    const { objects } = viewerRoomFromAssets(fixtures.roomAssets, () => null);
    for (const track of fixtures.poses.tracks) {
      const o = objects.find((x) => x.id === track.objectId)!;
      expect(o).toBeDefined();
      track.positions.slice(0, 3).forEach((v, i) => expect(o.position[i]).toBeCloseTo(v, 3));
      track.quaternions.slice(0, 4).forEach((v, i) =>
        expect(Math.abs(o.quaternion[i])).toBeCloseTo(Math.abs(v), 3),
      );
    }
  });

  it('builds boxes for primitives and meshes only where a URI resolves', () => {
    const assets: RoomAssets = JSON.parse(JSON.stringify(fixtures.roomAssets));
    assets.objects[0].asset = { kind: 'sam3d', url: '/api/v1/assets/ast_a' };
    assets.objects[1].asset = { kind: 'glb', url: '/api/v1/assets/ast_b' };
    const seen: string[] = [];
    const { room, objects } = viewerRoomFromAssets(assets, (url, id) => {
      seen.push(id);
      return url.endsWith('ast_a') ? `http://host${url}` : null;
    });
    expect(room).toMatchObject({ width: 4, length: 5, height: 2.7 });
    expect(room.openings?.map((o) => o.id)).toEqual(['door_01']); // doors only, no window
    expect(seen).toEqual([assets.objects[0].objectId, assets.objects[1].objectId]);
    expect(objects[0].mesh).toEqual({ uri: 'http://host/api/v1/assets/ast_a' });
    expect(objects[1].mesh).toBeUndefined();
    expect(objects[2].mesh).toBeUndefined();
    expect(objects[0].size).toEqual({
      width: assets.objects[0].dimensionsM.width,
      height: assets.objects[0].dimensionsM.height,
      depth: assets.objects[0].dimensionsM.depth,
    });
  });

  it('turns poses.v2 into viewer poses and rejects bad array lengths', () => {
    const p = viewerPosesFromDocument(fixtures.poses);
    expect(p.fps).toBe(60);
    expect(p.floor).toHaveLength(3 * fixtures.poses.frameCount);
    expect(p.tracks.map((t) => t.objectId)).toEqual(['obj_01', 'obj_05']);
    const broken: PosesDocument = JSON.parse(JSON.stringify(fixtures.poses));
    broken.tracks[0].quaternions.pop();
    expect(() => viewerPosesFromDocument(broken)).toThrow(/obj_01/);
  });

  it('resolves asset URLs per API mode', () => {
    const mock = new MockSafeTwinApi({ meshUris: { '/api/v1/assets/ast_x': 'data:model/gltf-binary;base64,AA' } });
    expect(mock.assetUri('/api/v1/assets/ast_x')).toMatch(/^data:/);
    expect(mock.assetUri('/api/v1/assets/ast_y')).toBeNull();
    expect(mock.assetUri('http://h/x.glb')).toBe('http://h/x.glb');
    const http = new HttpSafeTwinApi({ baseUrl: 'http://10.0.0.2:8000' });
    expect(http.assetUri('/api/v1/assets/ast_x')).toBe('http://10.0.0.2:8000/api/v1/assets/ast_x');
  });

  it('serves demo poses only for known keyframe URLs', async () => {
    const api = new MockSafeTwinApi();
    const url = fixtures.runMujoco.playback.keyframesUrl!;
    expect((await api.getPoses(url)).version).toBe('poses.v2');
    await expect(api.getPoses('runs/other.json')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('loads the demo room scene offline through the mock API', async () => {
    const scene = await loadDemoRoomScene(new MockSafeTwinApi());
    expect(scene.objects).toHaveLength(7);
    expect(scene.objects.every((o) => !o.mesh)).toBe(true);
    expect(scene.poses.tracks).toHaveLength(2);
    expect(scene.badges).toEqual(
      expect.arrayContaining(['room: demo', 'run: cached_run', 'physics_mujoco']),
    );
    expect(spikeScene().objects.some((o) => o.mesh)).toBe(true);
  });

  it('only lets the page stay on its own document', () => {
    expect(isAllowedViewerNavigation('http://localhost/')).toBe(true);
    expect(isAllowedViewerNavigation('about:blank')).toBe(true);
    expect(isAllowedViewerNavigation('blob:http://localhost/123')).toBe(true);
    expect(isAllowedViewerNavigation('https://evil.example/')).toBe(false);
    expect(isAllowedViewerNavigation('http://localhost/other')).toBe(false);
  });
});

describe('room shell colours (#155)', () => {
  it('only the demo room carries its real wall and floor colours', async () => {
    const build = viewerRoomFromAssets;
    const demo = build(await new MockSafeTwinApi().getRoomAssets(demoV3.sessionId), () => null);
    expect(demo.room.shell).toEqual({ wall: '#D5D3CD', floor: '#AF9171' });
    expect(DEMO_ROOM_SHELL).toEqual(demo.room.shell);
    expect(build(fixtures.roomAssets, () => null).room.shell).toBeUndefined();
  });
});
