// Mutable per-frame state for the 3D scene, kept outside React render: the GL loop
// advances it every frame, and React only re-renders for the HUD.

export class PlaybackClock {
  t = 0;
  playing = false;

  constructor(readonly endSec: number) {}

  /** Advances by delta (clamped so a stalled frame cannot skip an event). */
  advance(deltaSec: number): void {
    if (!this.playing) return;
    this.t = Math.min(this.endSec, this.t + Math.min(deltaSec, 0.1));
    if (this.t >= this.endSec) this.playing = false;
  }

  play(): void {
    if (this.t >= this.endSec) this.t = 0;
    this.playing = true;
  }

  pause(): void {
    this.playing = false;
  }

  replay(): void {
    this.t = 0;
    this.playing = true;
  }

  get finished(): boolean {
    return this.t >= this.endSec;
  }
}

export interface OrbitPose {
  azimuth: number;
  elevation: number;
  distance: number;
}

/** Touch orbit + pinch zoom around the room centre. */
export class OrbitController {
  pose: OrbitPose;
  private start: OrbitPose;
  private pinchStart = 0;

  constructor(initial: OrbitPose) {
    this.pose = { ...initial };
    this.start = { ...initial };
  }

  begin(): void {
    this.start = { ...this.pose };
    this.pinchStart = 0;
  }

  drag(dx: number, dy: number): void {
    this.pose.azimuth = this.start.azimuth - dx * 0.008;
    this.pose.elevation = clamp(this.start.elevation + dy * 0.006, 0.1, 1.4);
  }

  pinch(touchDistance: number): void {
    if (this.pinchStart === 0) {
      this.pinchStart = touchDistance;
      this.start = { ...this.pose };
    }
    this.pose.distance = clamp((this.start.distance * this.pinchStart) / touchDistance, 3, 14);
  }

  cameraPosition(): [number, number, number] {
    const { azimuth, elevation, distance } = this.pose;
    return [
      distance * Math.cos(elevation) * Math.sin(azimuth),
      distance * Math.sin(elevation),
      distance * Math.cos(elevation) * Math.cos(azimuth),
    ];
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
