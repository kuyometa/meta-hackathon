// Hard-coded twin for the device spike (#11), taken from contracts/fixtures/demo-room.json
// (#21). Replaced by the SafeTwinApi data (#12) and scene.v1 playback (#25) later.

import type { GroundShake } from './motion';

export interface SpikeObject {
  id: string;
  label: string;
  /** Base-footprint centre, room frame, metres. */
  position: [number, number, number];
  /** Rotation about y, radians (the demo objects are only yawed). */
  yaw: number;
  size: { width: number; height: number; depth: number };
  color: string;
  tipAtSec?: number;
}

export const spikeRoom = { width: 4, length: 5, height: 2.7 } as const;

export const spikeObjects: SpikeObject[] = [
  {
    id: 'obj_01',
    label: 'Bookshelf',
    position: [1.85, 0, 1.9],
    yaw: -Math.PI / 2,
    size: { width: 0.8, height: 1.9, depth: 0.3 },
    color: '#B07A4F',
    tipAtSec: 2.1,
  },
  {
    id: 'obj_02',
    label: 'TV stand',
    position: [0, 0, -2.3],
    yaw: 0,
    size: { width: 1.4, height: 0.5, depth: 0.4 },
    color: '#6B7C85',
  },
  {
    id: 'obj_06',
    label: 'Dresser',
    position: [-1.75, 0, -1.2],
    yaw: Math.PI / 2,
    size: { width: 1.0, height: 1.2, depth: 0.5 },
    color: '#8C6A9E',
  },
];

/** Moderate training shake from the issue: A = 0.025 m, f = 1.5 Hz, 5 s. */
export const spikeShake: GroundShake = {
  axis: [1, 0, 0],
  amplitudeM: 0.025,
  frequencyHz: 1.5,
  phaseRad: 0,
  rampSec: 0,
  durationSec: 5,
};
