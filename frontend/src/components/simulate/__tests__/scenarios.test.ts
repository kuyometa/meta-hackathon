import { fixtures } from '../../../api/fixtures';
import { MockSafeTwinApi } from '../../../api/MockSafeTwinApi';
import { demoV3 } from '../../../api/demoV3';
import { FLOOR_MOTION, LEVELS, buildRunRequest, defaultLevel, levelOf, sortModules, trainingNote } from '../scenarios';

const quake = fixtures.modules.modules.find((m) => m.id === 'earthquake')!;

describe('scenarios', () => {
  it('maps the five stops: words, g and scenario id (#155, #153)', () => {
    expect(LEVELS.map((l) => [l.key, l.words, l.g])).toEqual([
      ['moderate', 'Moderate', 0.06],
      ['strong', 'Strong', 0.13],
      ['very_strong', 'Very strong', 0.25],
      ['severe', 'Severe', 0.36],
      ['violent', 'Violent', 0.8],
    ]);
    // Violent is the demo room's recorded Strong shake (0.8 g).
    expect(levelOf('violent').scenarioId).toBe('shake_training_strong_v1');
    expect(new Set(LEVELS.map((l) => l.scenarioId)).size).toBe(5);
    expect(defaultLevel('any')).toBe('violent');
  });

  it('describes a level in words and g: no numerals, magnitude or dashes, never a prediction', () => {
    expect(trainingNote('violent')).toBe(
      'Violent shaking, about 0.8 g at floor level. Training scenario, not an earthquake prediction.',
    );
    for (const l of LEVELS) {
      expect(trainingNote(l.key)).not.toMatch(/magnitude|[—–]|\b[IVX]+\b/i);
      expect(l.words).not.toMatch(/\b[IVX]+\b/);
    }
  });

  it('Violent sends the demo room\'s recorded request exactly', () => {
    const base = demoV3.requests.baseline;
    const r = buildRunRequest(quake, 'violent', base.sessionId, base);
    expect(r).toEqual({ ...base, interventions: [] });
  });

  it('sets the floor acceleration per level (physics_mujoco motion), same seed, 0.75 Hz, 40°', () => {
    const r = buildRunRequest(quake, 'very_strong', 'sess_x');
    expect(r.sessionId).toBe('sess_x');
    expect(r.scenario?.id).toBe('shake_training_mmi7_v1');
    expect(r.scenario?.label).toBe('Very strong training shake');
    expect(r.scenario?.motion).toEqual({ ...FLOOR_MOTION, peakFloorAccelG: 0.25 });
    // The demo room's recorded request has no motion; new levels still get the full floor motion.
    const demo = buildRunRequest(undefined, 'moderate', demoV3.requests.baseline.sessionId, demoV3.requests.baseline);
    expect(demo.scenario?.motion).toEqual({ ...FLOOR_MOTION, peakFloorAccelG: 0.06 });
  });

  it('the demo room sends each stop\'s recorded request exactly, matching levels.json (#155)', () => {
    const sid = demoV3.sessionId;
    expect(LEVELS.map((l) => l.scenarioId)).toEqual(demoV3.levels.map((l) => l.scenarioId));
    for (const l of LEVELS) {
      const recorded = demoV3.levelFor(l.scenarioId)!.requests.baseline;
      expect(buildRunRequest(quake, l.key, sid)).toEqual(recorded);
      // The floor acceleration the recording used is the one the slider shows.
      expect(recorded.scenario?.motion?.peakFloorAccelG ?? 0.8).toBe(l.g);
    }
  });

  it('leads with Earthquake, Child Safety, Accessibility (beta or not), then coming soon (#202)', () => {
    const sorted = sortModules([...fixtures.modules.modules].reverse());
    expect(sorted.slice(0, 3).map((m) => m.id)).toEqual(['earthquake', 'child_safety', 'accessibility']);
    const beta = fixtures.modules.modules.map((m) => (m.id === 'accessibility' ? { ...m, status: 'beta' as const } : m));
    expect(sortModules(beta).slice(0, 3).map((m) => m.id)).toEqual(['earthquake', 'child_safety', 'accessibility']);
    expect(sorted.slice(3).every((m) => m.status === 'coming_soon')).toBe(true);
  });

  it('mock: the demo room plays its recorded Violent run', async () => {
    const api = new MockSafeTwinApi();
    const base = demoV3.requests.baseline;
    const run = await api.runModule('earthquake', buildRunRequest(quake, 'violent', base.sessionId, base));
    expect(run.engine).toBe('physics_mujoco');
  });
});
