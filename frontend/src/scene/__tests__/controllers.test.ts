import { OrbitController, PlaybackClock } from '../controllers';

describe('PlaybackClock', () => {
  it('only advances while playing, and clamps large frame gaps', () => {
    const clock = new PlaybackClock(5);
    clock.advance(1);
    expect(clock.t).toBe(0);

    clock.play();
    clock.advance(0.016);
    clock.advance(2); // a stalled frame counts as at most 0.1 s
    expect(clock.t).toBeCloseTo(0.116, 9);
  });

  it('pauses, stops at the end, and replays from zero', () => {
    const clock = new PlaybackClock(0.2);
    clock.play();
    clock.advance(0.1);
    clock.pause();
    clock.advance(0.1);
    expect(clock.t).toBeCloseTo(0.1, 9);

    clock.play();
    clock.advance(0.1);
    clock.advance(0.1);
    expect(clock.t).toBe(0.2);
    expect(clock.finished).toBe(true);
    expect(clock.playing).toBe(false);

    clock.play(); // play after the end restarts
    expect(clock.t).toBe(0);
    clock.advance(0.05);
    clock.replay();
    expect(clock.t).toBe(0);
    expect(clock.playing).toBe(true);
  });
});

describe('OrbitController', () => {
  it('orbits relative to the drag start and clamps elevation', () => {
    const orbit = new OrbitController({ azimuth: 0, elevation: 0.5, distance: 5 });
    orbit.begin();
    orbit.drag(-100, 0);
    expect(orbit.pose.azimuth).toBeCloseTo(0.8, 9);
    orbit.drag(0, 10_000);
    expect(orbit.pose.elevation).toBe(1.4);
  });

  it('pinch-zooms by the ratio of finger distances, within limits', () => {
    const orbit = new OrbitController({ azimuth: 0, elevation: 0.5, distance: 6 });
    orbit.begin();
    orbit.pinch(100);
    orbit.pinch(200); // fingers apart → closer
    expect(orbit.pose.distance).toBe(3);
    orbit.pinch(50);
    expect(orbit.pose.distance).toBe(12);
  });

  it('places the camera on a sphere of the given distance', () => {
    const orbit = new OrbitController({ azimuth: 0, elevation: 0, distance: 7 });
    expect(orbit.cameraPosition()).toEqual([0, 0, 7]);
  });
});
