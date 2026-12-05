// Pure playback maths for the WebView viewer (#58). No three.js imports, so Jest can
// test it directly. Frame and units: contracts/scene (y up, metres, seconds, radians).
//
// A pose track is a flat number array, 7 numbers per frame:
//   [px, py, pz, qx, qy, qz, qw]  (base-footprint centre in the room frame, quaternion)
// sampled at `fps` from t = 0.

export const POSE_STRIDE = 7;

/**
 * Room displacement (scene.v1, same as src/scene/motion.ts):
 * d(t) = axis · min(1, t / rampSec) · A · sin(2π f t + phase), for 0 < t < durationSec.
 */
export function groundDisplacement(shake, t) {
  if (!shake || t <= 0 || t >= shake.durationSec) return [0, 0, 0];
  const ramp = shake.rampSec > 0 ? Math.min(1, t / shake.rampSec) : 1;
  const s =
    ramp * shake.amplitudeM * Math.sin(2 * Math.PI * shake.frequencyHz * t + shake.phaseRad);
  return [shake.axis[0] * s, shake.axis[1] * s, shake.axis[2] * s];
}

/** Number of frames in a flat pose array. */
export function frameCount(poses) {
  return Math.floor(poses.length / POSE_STRIDE);
}

/**
 * Pose at time t: linear position, slerp rotation between the two nearest frames.
 * Clamps to the first/last frame outside the track. Writes into `out` (length 7).
 */
export function samplePose(poses, fps, t, out) {
  const n = frameCount(poses);
  if (n === 0) return null;
  const f = Math.max(0, Math.min(n - 1, t * fps));
  const i0 = Math.floor(f);
  const i1 = Math.min(n - 1, i0 + 1);
  const u = f - i0;
  const a = i0 * POSE_STRIDE;
  const b = i1 * POSE_STRIDE;
  for (let k = 0; k < 3; k++) out[k] = poses[a + k] + (poses[b + k] - poses[a + k]) * u;
  slerpInto(poses, a + 3, poses, b + 3, u, out, 3);
  return out;
}

/** Shortest-path slerp of two [x, y, z, w] quaternions stored in arrays at offsets. */
export function slerpInto(qa, oa, qb, ob, u, out, oo) {
  const ax = qa[oa], ay = qa[oa + 1], az = qa[oa + 2], aw = qa[oa + 3];
  let bx = qb[ob], by = qb[ob + 1], bz = qb[ob + 2], bw = qb[ob + 3];
  let cos = ax * bx + ay * by + az * bz + aw * bw;
  if (cos < 0) {
    cos = -cos;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let wa;
  let wb;
  if (cos > 0.9995) {
    wa = 1 - u;
    wb = u;
  } else {
    const theta = Math.acos(cos);
    const sin = Math.sin(theta);
    wa = Math.sin((1 - u) * theta) / sin;
    wb = Math.sin(u * theta) / sin;
  }
  let x = ax * wa + bx * wb;
  let y = ay * wa + by * wb;
  let z = az * wa + bz * wb;
  let w = aw * wa + bw * wb;
  const len = Math.hypot(x, y, z, w) || 1;
  out[oo] = x / len;
  out[oo + 1] = y / len;
  out[oo + 2] = z / len;
  out[oo + 3] = w / len;
  return out;
}

/**
 * Playback clock driven by requestAnimationFrame timestamps (ms). Frame gaps are
 * clamped so a stalled WebView does not jump the animation.
 */
export function createClock(durationSec, maxStepSec = 0.1) {
  const clock = { t: 0, playing: false, duration: durationSec, last: null };
  return {
    get t() {
      return clock.t;
    },
    get playing() {
      return clock.playing;
    },
    get duration() {
      return clock.duration;
    },
    setDuration(d) {
      clock.duration = d;
      clock.t = Math.min(clock.t, d);
    },
    play() {
      if (clock.t >= clock.duration) clock.t = 0;
      clock.playing = true;
      clock.last = null;
    },
    pause() {
      clock.playing = false;
      clock.last = null;
    },
    seek(t) {
      clock.t = Math.max(0, Math.min(clock.duration, t));
      clock.last = null;
    },
    /** Advance to rAF timestamp `nowMs`. Returns true when playback just ended. */
    tick(nowMs) {
      if (!clock.playing) return false;
      if (clock.last !== null) {
        const dt = Math.min(maxStepSec, Math.max(0, (nowMs - clock.last) / 1000));
        clock.t += dt;
      }
      clock.last = nowMs;
      if (clock.t >= clock.duration) {
        clock.t = clock.duration;
        clock.playing = false;
        clock.last = null;
        return true;
      }
      return false;
    },
  };
}
