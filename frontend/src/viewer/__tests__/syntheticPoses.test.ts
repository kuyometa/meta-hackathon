import {
  edgeRockPose,
  spikePoseTracks,
  spikeViewerRoom,
  yawQuat,
} from '../syntheticPoses';

function frame(t: { positions: number[]; quaternions: number[] }, i: number) {
  return [...t.positions.slice(i * 3, i * 3 + 3), ...t.quaternions.slice(i * 4, i * 4 + 4)];
}

describe('synthetic pose tracks', () => {
  const set = spikePoseTracks();

  it('has 3 tracks of 10 s at 60 fps', () => {
    expect(set.fps).toBe(60);
    expect(set.durationSec).toBe(10);
    expect(set.tracks.map((t) => t.objectId)).toEqual(['obj_01', 'obj_02', 'obj_lamp']);
    for (const t of set.tracks) {
      expect(t.positions).toHaveLength(601 * 3);
      expect(t.quaternions).toHaveLength(601 * 4);
    }
  });

  it('starts every object at its twin pose and keeps unit quaternions', () => {
    const { objects } = spikeViewerRoom();
    for (const t of set.tracks) {
      const o = objects.find((x) => x.id === t.objectId)!;
      const first = frame(t, 0);
      first.forEach((v, k) => expect(v).toBeCloseTo([...o.position, ...o.quaternion][k], 4));
      for (let i = 0; i < 601; i += 37) {
        const q = frame(t, i).slice(3);
        expect(Math.hypot(...q)).toBeCloseTo(1, 4);
      }
    }
  });

  it('moves smoothly (no frame-to-frame jumps over 5 cm)', () => {
    for (const t of set.tracks) {
      for (let i = 1; i < 601; i++) {
        const a = frame(t, i - 1);
        const b = frame(t, i);
        expect(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])).toBeLessThan(0.05);
      }
    }
  });

  it('ends with the bookshelf lying face-down toward its front (room −x)', () => {
    const shelf = set.tracks[0];
    const last = frame(shelf, 600);
    // depth 0.3: origin rises to d/2 and moves d/2 forward; front = −x for yaw −π/2.
    expect(last[1]).toBeCloseTo(0.15, 4);
    expect(last[0]).toBeCloseTo(1.85 - 0.15, 4);
    expect(last[2]).toBeCloseTo(1.9, 4);
  });

  it('rocks about the back edge for negative angles', () => {
    const p = edgeRockPose([0, 0, 0], 0, 0.4, -0.1);
    expect(p.position[1]).toBeGreaterThan(0);
    expect(p.position[2]).toBeLessThan(0);
    expect(yawQuat(0)).toEqual([0, 0, 0, 1]);
  });

  it('attaches the GLB only when a URI is given', () => {
    expect(spikeViewerRoom().objects.find((o) => o.mesh)).toBeUndefined();
    expect(spikeViewerRoom('data:x').objects.find((o) => o.mesh)?.id).toBe('obj_lamp');
  });
});
