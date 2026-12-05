// Confirm-objects logic (#59, ADR-0005). Pure, so it is tested without UI.
// The happy path is one "Looks right" tap: estimates are saved as they are, with their
// own source labels (we never pretend the user measured). Only fields the user edits
// become `user_confirmed`, and those are never overwritten by estimates (spec §8).

import type { Opening, RoomSession, TwinObject } from '../../api/types';

export type Anchoring = TwinObject['physics']['anchored'];

export const CONTENTS_PRESETS = ['empty', 'half full', 'full', 'top-heavy'] as const;
export type ContentsPreset = (typeof CONTENTS_PRESETS)[number];

export const ANCHORING_OPTIONS: { value: Anchoring; label: string }[] = [
  { value: 'yes', label: 'Anchored' },
  { value: 'no', label: 'Not anchored' },
  { value: 'unknown', label: "Don't know" },
];

export const ANCHOR_UNKNOWN_HINT = 'Unknown is treated as not anchored.';

/** Default width for a door the user marks (ADR-0005). */
export const DEFAULT_DOOR_WIDTH_M = 0.9;
export const DEFAULT_DOOR_HEIGHT_M = 2.0;

export interface EstimateBadge {
  label: string;
  kind: 'estimate' | 'fallback' | 'demo' | 'confirmed';
}

/** How an object's values were obtained, for its badge. */
export function estimateBadge(o: TwinObject): EstimateBadge {
  const dim = o.dimensionsM.source;
  const mass = o.physics.massSource;
  if (dim === 'user_confirmed' && (mass === undefined || mass === 'user_confirmed')) {
    return { label: 'Confirmed by you', kind: 'confirmed' };
  }
  if (o.attributes.estimateSource === 'fallback') {
    return { label: 'Estimated (fallback)', kind: 'fallback' };
  }
  if (dim === 'demo' || mass === 'demo') return { label: 'Demo values', kind: 'demo' };
  if (o.attributes.estimateSource === 'glimmer' || mass === 'glimmer_estimate' || dim === 'glimmer_estimate') {
    return { label: 'Estimated (Muse Glimmer)', kind: 'estimate' };
  }
  return { label: 'Estimated', kind: 'estimate' };
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

export function sizeText(o: TwinObject): string {
  const d = o.dimensionsM;
  return `${r2(d.width)} × ${r2(d.depth)} m, ${r2(d.height)} m tall`;
}

/** "45 kg (about 36–54 kg)"; unknown mass stays unknown. */
export function massText(o: TwinObject): string {
  const m = o.physics.massKg;
  if (m === null) return 'Mass unknown';
  const u = o.physics.massUncertainty;
  if (!u || o.physics.massSource === 'user_confirmed') return `${r1(m)} kg`;
  return `${r1(m)} kg (about ${r1(m * (1 - u))}–${r1(m * (1 + u))} kg)`;
}

export function contentsText(o: TwinObject): string {
  return o.physics.contents?.trim() || 'Contents unknown';
}

export interface ObjectEdit {
  /** metres; only the axes given change */
  size?: Partial<Record<'width' | 'height' | 'depth', number>>;
  massKg?: number;
  contents?: ContentsPreset | string;
  anchored?: Anchoring;
  /** Rotate 90° about the vertical axis (#114): a user adjustment, never a measurement. */
  rotateQuarter?: boolean;
}

/** Floor-standing objects can be turned; wall-mounted or raised items cannot. */
export function canRotate(o: TwinObject): boolean {
  return o.transform.position[1] <= 0.05 && o.category !== 'electrical';
}

/** Wraps an angle to [-π, π). */
export function wrapAngle(a: number): number {
  const t = (a + Math.PI) % (2 * Math.PI);
  return (t < 0 ? t + 2 * Math.PI : t) - Math.PI;
}

function validNumber(v: number | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

/** Applies a user edit; edited sizes and mass become `user_confirmed`. Returns a new twin. */
export function applyEdit(twin: RoomSession, objectId: string, edit: ObjectEdit): RoomSession {
  return {
    ...twin,
    objects: twin.objects.map((o) => {
      if (o.id !== objectId) return o;
      const dimensionsM = { ...o.dimensionsM };
      const sizeKeys = (['width', 'height', 'depth'] as const).filter((k) =>
        validNumber(edit.size?.[k]),
      );
      for (const k of sizeKeys) dimensionsM[k] = edit.size![k]!;
      if (sizeKeys.length > 0) {
        dimensionsM.source = 'user_confirmed';
        dimensionsM.confidence = null;
      }
      const physics = { ...o.physics };
      if (validNumber(edit.massKg)) {
        physics.massKg = edit.massKg;
        physics.massSource = 'user_confirmed';
        delete physics.massUncertainty;
      }
      if (edit.contents !== undefined) physics.contents = edit.contents.trim().slice(0, 80);
      if (edit.anchored !== undefined) physics.anchored = edit.anchored;
      let transform = o.transform;
      if (edit.rotateQuarter && canRotate(o)) {
        const [rx, ry, rz] = o.transform.rotation;
        transform = { ...o.transform, rotation: [rx, wrapAngle(ry + Math.PI / 2), rz] };
        const { width, depth } = dimensionsM;
        dimensionsM.width = depth;
        dimensionsM.depth = width;
        dimensionsM.source = 'user_confirmed';
        dimensionsM.confidence = null;
      }
      return { ...o, transform, dimensionsM, physics };
    }),
  };
}

export function hasDoor(twin: RoomSession): boolean {
  return twin.openings.some((o) => o.kind === 'door');
}

function nextOpeningId(twin: RoomSession): string {
  const used = new Set(twin.openings.map((o) => o.id));
  for (let i = 1; ; i++) {
    const id = `door_user_${String(i).padStart(2, '0')}`;
    if (!used.has(id)) return id;
  }
}

/**
 * A door from one tap on the room plan (room frame, metres): snapped to the nearest
 * wall, kept fully on that wall, bottom edge on the floor.
 */
export function doorFromTap(
  twin: RoomSession,
  x: number,
  z: number,
  widthM = DEFAULT_DOOR_WIDTH_M,
): Opening {
  const { width: w, length: l, height: h } = twin.room.dimensionsM;
  const hw = w / 2;
  const hl = l / 2;
  const clamp = (v: number, half: number) => {
    const m = Math.max(0, half - widthM / 2);
    return Math.max(-m, Math.min(m, v));
  };
  const walls = [
    { d: Math.abs(x - hw), p: [hw, 0, clamp(z, hl)] },
    { d: Math.abs(x + hw), p: [-hw, 0, clamp(z, hl)] },
    { d: Math.abs(z - hl), p: [clamp(x, hw), 0, hl] },
    { d: Math.abs(z + hl), p: [clamp(x, hw), 0, -hl] },
  ].sort((a, b) => a.d - b.d);
  const [px, , pz] = walls[0].p;
  return {
    id: nextOpeningId(twin),
    kind: 'door',
    position: [r2(px), 0, r2(pz)],
    widthM,
    heightM: Math.min(DEFAULT_DOOR_HEIGHT_M, h),
  };
}

export function addDoor(twin: RoomSession, door: Opening): RoomSession {
  return { ...twin, openings: [...twin.openings, door] };
}
