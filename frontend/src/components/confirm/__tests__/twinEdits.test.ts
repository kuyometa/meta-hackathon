import { fixtures } from '../../../api/fixtures';
import type { RoomSession } from '../../../api/types';
import {
  addDoor,
  applyEdit,
  canRotate,
  doorFromTap,
  estimateBadge,
  hasDoor,
  massText,
  sizeText,
} from '../twinEdits';

const room = (): RoomSession => structuredClone(fixtures.demoRoom);
const noDoor = (): RoomSession => ({ ...room(), openings: room().openings.filter((o) => o.kind !== 'door') });

describe('estimate display', () => {
  it('labels demo values, Glimmer estimates, fallbacks and confirmed values', () => {
    const t = room();
    const o = t.objects[0];
    expect(estimateBadge(o).kind).toBe('demo');
    expect(
      estimateBadge({ ...o, dimensionsM: { ...o.dimensionsM, source: 'glimmer_estimate' }, physics: { ...o.physics, massSource: 'glimmer_estimate' } }).label,
    ).toBe('Estimated (Muse Glimmer)');
    expect(estimateBadge({ ...o, attributes: { estimateSource: 'fallback' } }).kind).toBe('fallback');
    const edited = applyEdit(t, o.id, { size: { height: 2 }, massKg: 50 }).objects[0];
    expect(estimateBadge(edited).kind).toBe('confirmed');
  });

  it('shows the mass range from its uncertainty, and unknown mass as unknown', () => {
    const o = room().objects[0]; // 45 kg ± 20%
    expect(massText(o)).toBe('45 kg (about 36 to 54 kg)');
    expect(massText({ ...o, physics: { ...o.physics, massKg: null } })).toBe('Mass unknown');
    expect(sizeText(o)).toBe('0.8 × 0.3 m, 1.9 m tall');
  });
});

describe('applyEdit', () => {
  it('marks only edited fields as user_confirmed and leaves the input twin alone', () => {
    const t = room();
    const next = applyEdit(t, 'obj_01', { size: { height: 2.1 } });
    const o = next.objects[0];
    expect(o.dimensionsM).toMatchObject({ height: 2.1, width: 0.8, source: 'user_confirmed' });
    expect(o.physics.massSource).toBe('demo');
    expect(t.objects[0].dimensionsM.height).toBe(1.9);
    expect(next.objects[1]).toBe(t.objects[1]);
  });

  it('confirms mass without the estimate uncertainty', () => {
    const o = applyEdit(room(), 'obj_01', { massKg: 60 }).objects[0];
    expect(o.physics).toMatchObject({ massKg: 60, massSource: 'user_confirmed' });
    expect(o.physics.massUncertainty).toBeUndefined();
    expect(massText(o)).toBe('60 kg');
  });

  it('ignores invalid numbers and caps contents at 80 characters', () => {
    const t = room();
    const o = applyEdit(t, 'obj_01', { size: { width: NaN, depth: -1 }, massKg: 0, contents: ` ${'x'.repeat(100)} ` }).objects[0];
    expect(o.dimensionsM).toEqual(t.objects[0].dimensionsM);
    expect(o.physics.massKg).toBe(45);
    expect(o.physics.contents).toHaveLength(80);
  });

  it('sets anchoring and contents presets', () => {
    const o = applyEdit(room(), 'obj_01', { anchored: 'yes', contents: 'top-heavy' }).objects[0];
    expect(o.physics).toMatchObject({ anchored: 'yes', contents: 'top-heavy' });
  });
});

describe('doorFromTap (room 4 × 5 m)', () => {
  it('snaps to the nearest wall with the bottom edge on the floor', () => {
    const t = noDoor();
    expect(hasDoor(t)).toBe(false);
    expect(doorFromTap(t, 0.3, 2.3)).toMatchObject({ id: 'door_user_01', kind: 'door', position: [0.3, 0, 2.5], widthM: 0.9, heightM: 2 });
    expect(doorFromTap(t, -1.9, 0.2).position).toEqual([-2, 0, 0.2]);
    expect(doorFromTap(t, 1.2, -2.2).position).toEqual([1.2, 0, -2.5]);
  });

  it('keeps the whole door on its wall near a corner', () => {
    expect(doorFromTap(noDoor(), 1.95, 2.49).position).toEqual([1.55, 0, 2.5]);
    expect(doorFromTap(noDoor(), 1.99, 2.45).position).toEqual([2, 0, 2.05]);
  });

  it('adds it as an opening with a fresh id', () => {
    const t = addDoor(noDoor(), doorFromTap(noDoor(), 0, 2.4));
    expect(hasDoor(t)).toBe(true);
    expect(doorFromTap(t, 0, -2.4).id).toBe('door_user_02');
    expect(t.openings.at(-1)?.id).toMatch(/^(door|window|opening)_[A-Za-z0-9_-]+$/);
  });
});

describe('Rotate 90° (#114)', () => {
  const byId = (t: RoomSession, id: string) => t.objects.find((o) => o.id === id)!;

  it('adds π/2 to the yaw, keeps width and depth (object frame), marks the size user_confirmed', () => {
    const before = room();
    const tv = byId(before, 'obj_02'); // TV stand, yaw 0
    const after = applyEdit(before, 'obj_02', { rotateQuarter: true });
    const o = byId(after, 'obj_02');
    expect(o.transform.rotation[1]).toBeCloseTo(Math.PI / 2);
    expect(o.dimensionsM.width).toBe(tv.dimensionsM.width);
    expect(o.dimensionsM.depth).toBe(tv.dimensionsM.depth);
    expect(o.dimensionsM.height).toBe(tv.dimensionsM.height);
    expect(o.dimensionsM.source).toBe('user_confirmed');
    expect(o.transform.position).toEqual(tv.transform.position);
  });

  it('wraps at 2π: four turns come back to the start', () => {
    let t = room();
    const start = byId(t, 'obj_04'); // Sofa, yaw π
    for (let i = 0; i < 4; i++) t = applyEdit(t, 'obj_04', { rotateQuarter: true });
    const o = byId(t, 'obj_04');
    expect(Math.abs(o.transform.rotation[1])).toBeCloseTo(Math.PI);
    expect(o.transform.rotation[1]).toBeGreaterThanOrEqual(-Math.PI);
    expect(o.transform.rotation[1]).toBeLessThan(Math.PI);
    expect(o.dimensionsM.width).toBe(start.dimensionsM.width);
    // yaw π + π/2 wraps to −π/2
    expect(byId(applyEdit(room(), 'obj_04', { rotateQuarter: true }), 'obj_04').transform.rotation[1]).toBeCloseTo(-Math.PI / 2);
  });

  it('does not mutate the input', () => {
    const before = room();
    const copy = structuredClone(before);
    applyEdit(before, 'obj_01', { rotateQuarter: true });
    expect(before).toEqual(copy);
  });

  it('wall and raised items cannot be turned', () => {
    const t = room();
    expect(canRotate(byId(t, 'obj_07'))).toBe(false); // wall socket
    expect(canRotate(byId(t, 'obj_03'))).toBe(false); // TV on its stand
    expect(canRotate(byId(t, 'obj_01'))).toBe(true);
    expect(applyEdit(t, 'obj_07', { rotateQuarter: true })).toEqual(t);
    const ac = fixtures.scannedRoom.objects.find((o) => o.displayName === 'Air conditioner')!;
    expect(canRotate(ac)).toBe(false);
  });
});
