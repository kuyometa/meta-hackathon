import { fixtures } from '../../../api/fixtures';
import { MockSafeTwinApi } from '../../../api/MockSafeTwinApi';
import { demoV2 } from '../../../api/demoV2';
import { LEVELS, buildRunRequest, defaultLevel, levelOf, sortModules, trainingNote } from '../scenarios';

const quake = fixtures.modules.modules.find((m) => m.id === 'earthquake')!;

describe('scenarios', () => {
  it('maps the five intensity stops: words, g, amplitude, scenario id (#155, #153)', () => {
    expect(LEVELS.map((l) => [l.roman, l.words, l.g, l.amplitudeM])).toEqual([
      ['V', 'Moderate', 0.06, 0.0066],
      ['VI', 'Strong', 0.13, 0.0144],
      ['VII', 'Very strong', 0.25, 0.0276],
      ['VIII', 'Severe', 0.36, 0.04],
      ['IX', 'Violent', 0.8, 0.0884],
    ]);
    // Amplitude and g agree for the 1.5 Hz sine: a = A · (2π f)².
    for (const l of LEVELS) {
      expect((l.amplitudeM * (2 * Math.PI * 1.5) ** 2) / 9.81).toBeCloseTo(l.g, 1);
    }
    // VIII is the demo room's recorded Strong shake.
    expect(levelOf('mmi8').scenarioId).toBe('shake_training_strong_v1');
    expect(new Set(LEVELS.map((l) => l.scenarioId)).size).toBe(5);
    expect(defaultLevel('any')).toBe('mmi8');
  });

  it('describes a level by intensity and g, never as a magnitude or prediction, with no dashes', () => {
    expect(trainingNote('mmi7')).toBe(
      'Intensity VII · Very strong shaking (about 0.25 g at floor level). Training scenario, not an earthquake prediction.',
    );
    for (const l of LEVELS) {
      expect(trainingNote(l.key)).not.toMatch(/magnitude|[—–]/i);
    }
  });

  it('VIII rebuilds the demo room\'s recorded request', () => {
    const base = demoV2.requests.baseline;
    const r = buildRunRequest(quake, 'mmi8', base.sessionId, base);
    expect(r.scenario?.id).toBe(base.scenario?.id);
    expect(r.scenario?.groundMotion).toEqual(base.scenario?.groundMotion);
    expect(r.interventions).toEqual([]);
  });

  it('scales the shake per level, same seed and frequency', () => {
    const r = buildRunRequest(quake, 'mmi6', 'sess_x');
    expect(r.sessionId).toBe('sess_x');
    expect(r.scenario?.id).toBe('shake_training_mmi6_v1');
    expect(r.scenario?.label).toBe('Intensity VI training shake');
    expect(r.scenario?.groundMotion?.amplitudeM).toBe(0.0144);
    expect(r.scenario?.groundMotion?.frequencyHz).toBe(1.5);
    expect(r.scenario?.groundMotion?.seed).toBe(42);
    if (r.scenario?.motion) {
      expect(r.scenario.motion.peakFloorAccelG).toBe(0.13);
      expect(r.scenario.motion.seed).toBe(42);
    }
  });

  it('puts available modules first', () => {
    const sorted = sortModules([...fixtures.modules.modules].reverse());
    expect(sorted[0].id).toBe('earthquake');
  });

  it('mock: the demo room plays its recorded VIII run', async () => {
    const api = new MockSafeTwinApi();
    const base = demoV2.requests.baseline;
    const run = await api.runModule('earthquake', buildRunRequest(quake, 'mmi8', base.sessionId, base));
    expect(run.engine).toBe('physics_mujoco');
  });
});
