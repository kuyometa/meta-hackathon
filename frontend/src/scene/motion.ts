// Pure motion maths for the 3D spike (#11). Frame and units follow contracts/README.md
// and contracts/scene (#25): y up, metres, seconds, radians, local +z = front.

export interface GroundShake {
  axis: readonly [number, number, number];
  amplitudeM: number;
  frequencyHz: number;
  phaseRad: number;
  /** Linear ramp-in; 0 means no ramp. */
  rampSec: number;
  durationSec: number;
}

/**
 * Room displacement at time t (scene.v1):
 * d(t) = axis · min(1, t / rampSec) · A · sin(2π f t + phase), for 0 ≤ t ≤ duration.
 */
export function groundDisplacement(
  shake: GroundShake,
  t: number,
): [number, number, number] {
  if (t <= 0 || t >= shake.durationSec) return [0, 0, 0];
  const ramp = shake.rampSec > 0 ? Math.min(1, t / shake.rampSec) : 1;
  const s =
    ramp * shake.amplitudeM * Math.sin(2 * Math.PI * shake.frequencyHz * t + shake.phaseRad);
  return [shake.axis[0] * s, shake.axis[1] * s, shake.axis[2] * s];
}

/** Time for a rigid block to tip from rest to lying flat, ~sqrt(2·h_cg/g) (see #25 README). */
export function tipDurationSec(heightM: number, g = 9.81): number {
  return Math.sqrt((2 * (heightM / 2)) / g);
}

/**
 * Tip angle about the front-bottom edge: 0 before onset, eased-in (quadratic, like
 * gravity) to π/2 over durationSec, then held.
 */
export function tipAngle(t: number, onsetSec: number, durationSec: number): number {
  if (t <= onsetSec) return 0;
  const u = Math.min(1, (t - onsetSec) / durationSec);
  return (Math.PI / 2) * u * u;
}
