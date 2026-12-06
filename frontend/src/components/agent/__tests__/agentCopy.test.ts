import { ApiError } from '../../../api/errors';
import { fixtures } from '../../../api/fixtures';
import type { SafetyAnalysis } from '../../../api/types';
import {
  agentBadges,
  assumptionText,
  errorText,
  interventionFor,
  nameOfTwin,
  resolveSources,
  verificationOf,
} from '../agentCopy';

const nameOf = nameOfTwin(fixtures.demoRoom);
const analysis = (): SafetyAnalysis => JSON.parse(JSON.stringify(fixtures.analysis));

describe('agent copy', () => {
  it('maps actions to interventions (anchor → anchor_assumed, learn_source → none)', () => {
    const rec = analysis().recommendations[0];
    expect(interventionFor(rec)).toEqual({ type: 'anchor_assumed', objectId: 'obj_01' });
    expect(interventionFor({ ...rec, actionType: 'move_object' })?.type).toBe('move_object');
    expect(interventionFor({ ...rec, actionType: 'learn_source' })).toBeNull();
  });

  it('words interventions as assumptions, never as installed', () => {
    expect(assumptionText({ type: 'anchor_assumed', objectId: 'obj_01' }, nameOf)).toBe(
      'if the bookshelf were anchored',
    );
    expect(assumptionText({ type: 'keep_exit_clear', objectId: null }, nameOf)).toBe(
      'if the exit were kept clear',
    );
    for (const type of ['anchor_assumed', 'move_object', 'lower_heavy_items', 'cover_socket', 'guard_edge', 'remove_trip_hazard'] as const) {
      expect(assumptionText({ type, objectId: 'obj_01' }, nameOf)).toMatch(/^if .* were /);
    }
  });

  it('never upgrades verification: lowest of run and agent, missing → not_checked', () => {
    const a = analysis();
    const run = fixtures.runMujoco; // obj_01 agree, obj_06 uncertain, obj_03 unchecked
    expect(verificationOf('obj_01', run, a)).toBe('agree');
    expect(verificationOf('obj_03', run, a)).toBe('not_checked');
    expect(verificationOf(null, run, a)).toBe('not_checked');
    a.observations[0].verification = 'uncertain';
    expect(verificationOf('obj_01', run, a)).toBe('uncertain');
    // an agent claiming agree cannot lift the run's uncertain
    a.observations.push({ objectId: 'obj_06', text: 'x', basis: 'simulation_event', confidence: 'high', verification: 'agree' });
    expect(verificationOf('obj_06', run, a)).toBe('uncertain');
  });

  it('resolves source refs and labels the agent source', () => {
    const a = analysis();
    expect(resolveSources(a.recommendations[0], a).map((s) => s.id)).toEqual(['src_afad_home_preparedness']);
    expect(resolveSources({ ...a.recommendations[0], sourceRefs: ['nope'] }, a)).toEqual([]);
    expect(agentBadges('demo', { provider: 'fixture', status: 'mock', latencyMs: null })).toEqual(['demo']);
    expect(agentBadges('muse_glimmer', { provider: 'glimmer', status: 'cached', latencyMs: 1 })).toEqual(['muse_glimmer', 'cached']);
    expect(agentBadges('muse_glimmer', { provider: 'glimmer', status: 'degraded', latencyMs: 1 })).toEqual(['muse_glimmer', 'fallback']);
    expect(agentBadges('rule_fallback', { provider: 'rules', status: 'ok', latencyMs: 1 })).toEqual(['rule_fallback']);
  });

  it('explains demo_run_unavailable', () => {
    const e = new ApiError({ code: 'demo_run_unavailable', message: 'x', retryable: false, fallbackAvailable: false }, 422);
    expect(errorText(e)).toMatch(/There is no recorded run for this/);
  });
});
