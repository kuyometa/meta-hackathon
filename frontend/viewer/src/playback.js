// Pure playback maths for the WebView viewer (#58, #36). No three.js imports, so Jest
// can test it directly. Frame and units: contracts/scene (y up, metres, seconds, radians).
//
// Pose tracks follow poses.v2 (#66): per object a flat `positions` array (3 per frame)
// and a flat `quaternions` array (4 per frame, [x, y, z, w]); frame i is at t = i / fps.
// Before t = 0 frame 0 shows; after the last frame it holds (poses.v2 rule 5).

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

/** Fractional frame index for time t, clamped to [0, frames − 1]. */
function frameAt(frames, fps, t) {
  return Math.max(0, Math.min(frames - 1, t * fps));
}

/** Linear interpolation of a flat [x, y, z, …] track at time t. Writes into out[0..2]. */
export function sampleVec3(values, fps, t, out) {
  const n = Math.floor(values.length / 3);
  if (n === 0) return null;
  const f = frameAt(n, fps, t);
  const i0 = Math.floor(f);
  const i1 = Math.min(n - 1, i0 + 1);
  const u = f - i0;
  for (let k = 0; k < 3; k++) {
    const v0 = values[i0 * 3 + k];
    out[k] = v0 + (values[i1 * 3 + k] - v0) * u;
  }
  return out;
}

/** Shortest-path slerp of a flat [x, y, z, w, …] track at time t. Writes into out[o..o+3]. */
export function sampleQuat(values, fps, t, out, o = 0) {
  const n = Math.floor(values.length / 4);
  if (n === 0) return null;
  const f = frameAt(n, fps, t);
  const i0 = Math.floor(f);
  const i1 = Math.min(n - 1, i0 + 1);
  return slerpInto(values, i0 * 4, values, i1 * 4, f - i0, out, o);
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

// --- demo moments (#129): small, eased, and off with iOS Reduce Motion ----------------

/** One pulse per marker, this long, when its (worst) hazard happens. */
export const PULSE_SEC = 0.45;

/** Marker scale at t: 1 → 1.6 → 1 once after `eventT`; always 1 with reduced motion. */
export function pulseScale(t, eventT, reduceMotion) {
  if (reduceMotion || eventT === null || t < eventT || t > eventT + PULSE_SEC) return 1;
  return 1 + 0.6 * Math.sin((Math.PI * (t - eventT)) / PULSE_SEC);
}

/** The deck's green and red (#188). */
export const DOOR_COLOR = { clear: '#0A7D4F', blocked: '#B3261E' };

/** 'blocked' from the first path_obstructed marker on this door up to t, else 'clear'. */
export function doorState(markers, doorId, t) {
  for (const m of markers || []) {
    if (m.event === 'path_obstructed' && m.targetId === doorId && m.timeSec <= t) return 'blocked';
  }
  return 'clear';
}

/** Share of the floor's motion the camera follows: enough to feel, not enough to sicken. */
export const CAMERA_FOLLOW = 0.35;

/** Camera offset for a floor displacement; zero with reduced motion. Writes into out. */
export function cameraShake(floor, reduceMotion, out) {
  const k = reduceMotion ? 0 : CAMERA_FOLLOW;
  out[0] = floor[0] * k;
  out[1] = floor[1] * k;
  out[2] = floor[2] * k;
  return out;
}

// --- room look (#136) -------------------------------------------------------------------

/** Start view: a three-quarter view from above, from the front-right corner. */
export const START_VIEW = { azimuthDeg: 40, elevationDeg: 38, margin: 1 };

/**
 * Camera position and target that fit the whole room (w × l × h, metres) in a camera with
 * vertical field of view `fovDeg` and aspect `aspect` (width / height). The room's
 * bounding sphere is fitted to the narrower of the two fields of view.
 */
export function startView(room, fovDeg, aspect, view = START_VIEW) {
  const h = Math.min(room.height, 2.7);
  const radius = 0.5 * Math.hypot(room.width, room.length, h);
  const vHalf = (fovDeg * Math.PI) / 360;
  const hHalf = Math.atan(Math.tan(vHalf) * Math.max(aspect, 0.1));
  const distance = (radius / Math.sin(Math.min(vHalf, hHalf))) * view.margin;
  const az = (view.azimuthDeg * Math.PI) / 180;
  const el = (view.elevationDeg * Math.PI) / 180;
  const target = [0, h * 0.35, 0];
  const position = [
    target[0] + distance * Math.cos(el) * Math.sin(az),
    target[1] + distance * Math.sin(el),
    target[2] + distance * Math.cos(el) * Math.cos(az),
  ];
  return { position, target, distance };
}

/**
 * Dollhouse cut-away: a wall is shown only while the camera is on the room's side of it,
 * so walls never hide the room. `cam` is the camera in the room's frame; the front (+z)
 * is always open.
 */
export function wallVisibility(cam, room) {
  return {
    back: cam[2] >= -room.length / 2,
    left: cam[0] >= -room.width / 2,
    right: cam[0] <= room.width / 2,
  };
}

/**
 * Floor grid as line segments [x0, z0, x1, z1], `cell` metres apart, centred on the floor
 * and clipped to the room's footprint (its outline is not included).
 */
export function gridSegments(width, length, cell = 0.5) {
  const out = [];
  const lines = (span) => {
    const n = Math.floor(span / 2 / cell + 1e-9);
    const at = [];
    for (let i = -n; i <= n; i += 1) {
      const v = i * cell;
      if (Math.abs(Math.abs(v) - span / 2) > 1e-6) at.push(v);
    }
    return at;
  };
  for (const x of lines(width)) out.push([x, -length / 2, x, length / 2]);
  for (const z of lines(length)) out.push([-width / 2, z, width / 2, z]);
  return out;
}

/**
 * The room's two palettes, matching the app theme (#136). Greys only; risk colours
 * (markers, door outline) are the same in both.
 */
export const ROOM_PALETTES = {
  light: {
    background: '#E6E6EA',
    wall: '#F0F0F3',
    floor: '#BDBDC4',
    grid: '#9A9AA6',
    gridOpacity: 0.6,
    hemisphere: 0.6,
    sun: 2.2,
    environment: 0.55,
  },
  dark: {
    background: '#121117',
    wall: '#2A2933',
    floor: '#1F1E26',
    grid: '#4A4956',
    gridOpacity: 0.7,
    hemisphere: 0.75,
    sun: 2.4,
    environment: 0.7,
  },
};

/**
 * Palette for an app colour scheme; anything but 'dark' is light. A room with its own
 * shell colours (the demo room's real walls and floor, #155) keeps them, and the light
 * lighting, in both themes: only the background follows the theme.
 */
export function roomPalette(colorScheme, shell) {
  const base = colorScheme === 'dark' ? ROOM_PALETTES.dark : ROOM_PALETTES.light;
  if (!shell) return base;
  return {
    ...ROOM_PALETTES.light,
    background: base.background,
    wall: shell.wall,
    floor: shell.floor,
    grid: '#5C4A36',
    gridOpacity: 0.25,
  };
}

const samePoint = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

/**
 * Where a blocked route leaves the clear road (#178): the index of its last point shared,
 * from the start, with any clear route (0 if none). Its branch is drawn from there on.
 */
export function branchStart(points, clearPaths) {
  let best = 0;
  for (const other of clearPaths) {
    let i = 0;
    while (i < points.length - 1 && i < other.length && samePoint(points[i], other[i])) i += 1;
    best = Math.max(best, i - 1);
  }
  return best;
}
