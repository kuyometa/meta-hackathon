import { fixtures } from '../../../api/fixtures';
import { MockSafeTwinApi } from '../../../api/MockSafeTwinApi';
import { ApiError } from '../../../api/errors';
import { LEVELS, buildRunRequest, sortModules, trainingNote } from '../scenarios';

const quake = fixtures.modules.modules.find((m) => m.id === 'earthquake')!;

describe('scenarios', () => {
  it('labels levels in g and never as a prediction', () => {
    expect(LEVELS.map((l) => l.g)).toEqual([0.2, 0.5, 0.8]);
    expect(trainingNote('strong')).toBe(
      'Training scenario: 0.8 g peak floor acceleration. Not an earthquake prediction.',
    );
  });

  it('builds the moderate request equal to the contract fixture', () => {
    const r = buildRunRequest(quake, 'moderate', fixtures.runRequestMujoco.sessionId);
    expect(r.scenario?.id).toBe('shake_training_medium_v1');
    expect(r.scenario?.motion).toEqual(fixtures.runRequestMujoco.scenario?.motion);
    expect(r.scenario?.groundMotion).toEqual(fixtures.runRequestMujoco.scenario?.groundMotion);
    expect(r.interventions).toEqual([]);
  });

  it('scales only the floor acceleration per level, same seed', () => {
    const r = buildRunRequest(quake, 'strong', 'sess_x');
    expect(r.sessionId).toBe('sess_x');
    expect(r.scenario?.id).toBe('shake_training_strong_v1');
    expect(r.scenario?.motion?.peakFloorAccelG).toBe(0.8);
    expect(r.scenario?.motion?.seed).toBe(42);
    expect(r.scenario?.groundMotion?.amplitudeM).toBe(0.04);
  });

  it('puts available modules first', () => {
    const sorted = sortModules([...fixtures.modules.modules].reverse());
    expect(sorted[0].id).toBe('earthquake');
  });

  it('mock: only the recorded scenario has a run; others offer the demo run', async () => {
    const api = new MockSafeTwinApi();
    const moderate = await api.runModule('earthquake', buildRunRequest(quake, 'moderate', 'sess'));
    expect(moderate.engine).toBe('physics_mujoco');
    await expect(api.runModule('earthquake', buildRunRequest(quake, 'light', 'sess'))).rejects.toMatchObject({
      code: 'demo_run_unavailable',
      fallbackAvailable: true,
    });
    await expect(api.runModule('earthquake', buildRunRequest(quake, 'light', 'sess'))).rejects.toBeInstanceOf(ApiError);
  });
});
