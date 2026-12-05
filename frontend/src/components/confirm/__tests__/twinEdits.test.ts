import { fixtures } from '../../../api/fixtures';
import type { RoomSession } from '../../../api/types';
import {
  addDoor,
  applyEdit,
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
    expect(massText(o)).toBe('45 kg (about 36–54 kg)');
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
