import { ApiError } from '../errors';
import { demoV3 } from '../demoV3';
import { recordedAnalysis, recordedRunIds } from '../demoV3Glimmer';
import { fixtures } from '../fixtures';
import { MockSafeTwinApi } from '../MockSafeTwinApi';
import type { ModuleRunRequest } from '../types';

const PIPELINE = ['live', 'cached', 'demo', 'fallback'];

describe('MockSafeTwinApi on the bundled fixtures', () => {
  const api = new MockSafeTwinApi();

  it('analyzeRoom returns the demo-v3 room, labelled cached (recorded SAM 3.1, #155)', async () => {
    const a = await api.analyzeRoom({ useDemo: true });
    expect(a.apiVersion).toBe('v1');
    expect(a.source).toBe('cached');
    expect(a.sessionId).toBe(demoV3.sessionId);
    expect(a.objects).toHaveLength(9);
    expect(a.modelRun.status).toBe('cached');
    expect(a.warnings.join(' ')).toMatch(/no live model call/);
    for (const o of a.objects) {
      expect(o.id).toMatch(/^obj_/);
      expect(o.transform.position).toHaveLength(3);
      expect(o.dimensionsM.height).toBeGreaterThan(0);
    }
  });

  it('says so when a real photo is not analysed', async () => {
    const a = await api.analyzeRoom({ imageUri: 'file:///room.jpg' });
    expect(a.source).toBe('cached');
    expect(a.warnings.join(' ')).toMatch(/not analysed/);
  });

  it('reconstructObjects reports running then done, and returns the cached room', async () => {
    const stages: string[] = [];
    const room = await api.reconstructObjects({
      sessionId: 'sess_demo_01',
      onProgress: (job) => stages.push(job.status),
    });
    expect(stages).toEqual(['running', 'done']);
    expect(room.sessionId).toBe('sess_demo_01');
    expect(room.objects.length).toBeGreaterThan(0);
    expect(fixtures.jobDone.source).toBe('cached');
    expect(fixtures.jobDone.modelRun.status).toBe('cached');
  });

  it('saveTwin echoes the twin and keeps it', async () => {
    const twin = fixtures.demoRoom;
    expect(PIPELINE.concat('user')).toContain(twin.provenance.pipelineSource);
    const edited = { ...twin, room: { ...twin.room, name: 'Edited' } };
    const saved = await api.saveTwin(edited);
    expect(saved.room.name).toBe('Edited');
    expect(api.getSavedTwin(twin.sessionId).room.name).toBe('Edited');
    expect(api.getSavedTwin('sess_other').room.name).toBe(twin.room.name);
  });

  it('getRoomAssets returns the room box, openings and per-object assets', async () => {
    const assets = await api.getRoomAssets('sess_demo_01');
    expect(PIPELINE).toContain(assets.source);
    expect(assets.dimensionsM).toEqual({ width: 4, length: 5, height: 2.7 });
    expect(assets.openings.map((o) => o.id)).toContain('door_01');
    for (const o of assets.objects) expect(['primitive', 'glb', 'sam3d']).toContain(o.asset.kind);
  });

  it('listModules: earthquake available, the rest coming soon', async () => {
    const modules = await api.listModules();
    expect(modules.find((m) => m.id === 'earthquake')?.status).toBe('available');
    expect(modules.filter((m) => m.status === 'coming_soon').length).toBeGreaterThan(0);
  });

  it('runModule: MuJoCo baseline by default, physics_shake for a v1 request', async () => {
    const mujoco = await api.runModule('earthquake', fixtures.runRequestMujoco);
    expect(mujoco.engine).toBe('physics_mujoco');
    expect(mujoco.source).toBe('cached_run');
    expect(mujoco.playback.format).toBe('poses.v2');
    expect(mujoco.summary.eventCount).toBe(mujoco.events.length);
    expect(mujoco.verification?.length).toBeGreaterThan(0);

    const shake = await api.runModule('earthquake', fixtures.runRequest);
    expect(shake.engine).toBe('physics_shake');
    expect(shake.source).toBe('deterministic_demo');
    expect(shake.summary.blockedRoutes).toContain('door_01');
  });

  const anchored: ModuleRunRequest = {
    ...fixtures.runRequestMujoco,
    interventions: [{ type: 'anchor_assumed', objectId: 'obj_01' }],
  };

  it('runModule with the anchored bookshelf returns the with-interventions run', async () => {
    const run = await api.runModule('earthquake', anchored);
    expect(run.runId).toBe(fixtures.compareMujoco.withInterventions.runId);
    expect(run.interventions).toEqual([{ type: 'anchor_assumed', objectId: 'obj_01' }]);
  });

  it('compare returns baseline, with-interventions and the diff', async () => {
    const c = await api.compare('earthquake', anchored);
    expect(c.baseline.interventions).toEqual([]);
    expect(c.diff.blockedRoutesBefore).toContain('door_01');
    expect(c.diff.blockedRoutesAfter).not.toContain('door_01');
    expect(c.assumptions.length).toBeGreaterThan(0);
    const v1 = await api.compare('earthquake', {
      ...fixtures.runRequest,
      interventions: [{ type: 'anchor_assumed', objectId: 'obj_01' }],
    });
    expect(v1.baseline.engine).toBe('physics_shake');
  });

  it('rejects runs the fixtures do not have, unknown and coming-soon modules', async () => {
    const other: ModuleRunRequest = {
      ...fixtures.runRequestMujoco,
      interventions: [{ type: 'anchor_assumed', objectId: 'obj_06' }],
    };
    await expect(api.runModule('earthquake', other)).rejects.toMatchObject({
      code: 'demo_run_unavailable',
    });
    await expect(api.compare('earthquake', fixtures.runRequestMujoco)).rejects.toBeInstanceOf(
      ApiError,
    );
    await expect(api.runModule('nope', fixtures.runRequest)).rejects.toMatchObject({
      code: 'not_found',
      status: 404,
    });
    await expect(api.runModule('fire', fixtures.runRequest)).rejects.toMatchObject({
      code: 'module_unavailable',
    });
  });

  it('getAgentAnalysis returns the demo analysis with sources and disclaimer', async () => {
    const a = await api.getAgentAnalysis({
      apiVersion: 'v1',
      sessionId: 'sess_demo_01',
      moduleId: 'earthquake',
      runId: 'run_demo_eq_baseline',
      profile: {},
    });
    expect(a.source).toBe('demo');
    expect(a.recommendations.length).toBeGreaterThan(0);
    const sourceIds = new Set(a.sources.map((s) => s.id));
    for (const r of a.recommendations) for (const ref of r.sourceRefs) expect(sourceIds).toContain(ref);
    expect(a.disclaimer).toMatch(/not a professional/);
  });

  it('askAgent answers in demo mode, labelled demo and mock', async () => {
    const ans = await api.askAgent({ apiVersion: 'v1', sessionId: 'sess_demo_01', question: 'Is my exit safe?' });
    expect(ans.source).toBe('demo');
    expect(ans.modelRun.status).toBe('mock');
    expect(ans.disclaimer).toBe(fixtures.analysis.disclaimer);
  });

  it('never hands out the bundled objects themselves', async () => {
    const a = await api.analyzeRoom({ useDemo: true });
    a.objects[0].displayName = 'mutated';
    expect(demoV3.room.objects[0].displayName).not.toBe('mutated');
  });

  it('bundles the scene fixtures for the viewer', () => {
    const p = fixtures.poses;
    expect(p.version).toBe('poses.v2');
    expect(p.floor.positions).toHaveLength(3 * p.frameCount);
    for (const t of p.tracks) {
      expect(t.positions).toHaveLength(3 * p.frameCount);
      expect(t.quaternions).toHaveLength(4 * p.frameCount);
    }
    expect(fixtures.scenePlayback.version).toBe('scene.v1');
  });
});

describe('MockSafeTwinApi: the demo-v3 room at every slider stop (#155)', () => {
  const api = new MockSafeTwinApi();
  const req = demoV3.requests;

  it('reconstruct returns the 9-object twin, cached, never live', async () => {
    const stages: string[] = [];
    const t = await api.reconstructObjects({ sessionId: demoV3.sessionId, onProgress: (j) => stages.push(`${j.stage}:${j.source}`) });
    expect(stages).toEqual(['reconstructing:cached', 'done:cached']);
    expect(t.objects).toHaveLength(9);
    expect(t.provenance.pipelineSource).toBe('cached');
    expect(demoV3.room.provenance.pipelineSource).toBe('live'); // the bundled copy is untouched
  });

  it('Violent: baseline, anchored bookshelf and all fixes replay their recorded runs as cached_run', async () => {
    const base = await api.runModule('earthquake', req.baseline);
    expect(base.runId).toBe('run_earthquake_mj_467a2d4d31fd');
    expect(base.source).toBe('cached_run');
    expect(base.engine).toBe('physics_mujoco');
    expect(base.summary.blockedRoutes).toEqual(['door_01']);
    expect((await api.runModule('earthquake', req.anchorBookshelf)).summary.blockedRoutes).toEqual([]);
    expect((await api.runModule('earthquake', req.fixed)).runId).toBe('run_earthquake_mj_6c0c44c436d4');
  });

  it('every stop has its own recorded baseline, both fixes and both comparisons', async () => {
    expect(demoV3.levels.map((l) => l.scenarioId)).toEqual([
      'shake_training_mmi5_v1',
      'shake_training_mmi6_v1',
      'shake_training_mmi7_v1',
      'shake_training_mmi8_v1',
      'shake_training_strong_v1',
    ]);
    const ids = new Set<string>();
    for (const level of demoV3.levels) {
      const base = await api.runModule('earthquake', level.requests.baseline);
      expect(base.runId).toBe(level.runs.baseline.runId);
      expect(base.scenario?.id).toBe(level.scenarioId);
      for (const fix of ['anchorBookshelf', 'fixed'] as const) {
        expect((await api.runModule('earthquake', level.requests[fix])).runId).toBe(level.runs[fix].runId);
        const c = await api.compare('earthquake', level.requests[fix]);
        expect(c.baseline.runId).toBe(level.runs.baseline.runId);
        expect(c.withInterventions.runId).toBe(level.runs[fix].runId);
      }
      for (const r of Object.values(level.runs)) ids.add(r.runId);
    }
    expect(ids.size).toBe(15);
  });

  it('compares the bookshelf fix and all fixes; anything else is honestly unavailable', async () => {
    const one = await api.compare('earthquake', req.anchorBookshelf);
    expect(one.diff.blockedRoutesBefore).toEqual(['door_01']);
    expect(one.diff.blockedRoutesAfter).toEqual([]);
    expect(one.baseline.source).toBe('cached_run');
    await expect(
      api.compare('earthquake', { ...req.baseline, interventions: [{ type: 'move_object', objectId: 'obj_10' }] }),
    ).rejects.toMatchObject({ code: 'demo_run_unavailable' });
  });

  it('serves each run its own poses.v2, and advice that matches the level it explains', async () => {
    for (const level of demoV3.levels) {
      for (const run of Object.values(level.runs)) {
        const p = await api.getPoses(run.playback.keyframesUrl!);
        expect(p.runId).toBe(run.runId);
      }
    }
    const ask = (runId: string) =>
      api.getAgentAnalysis({ apiVersion: 'v1', sessionId: demoV3.sessionId, moduleId: 'earthquake', runId, profile: {} });
    // Glimmer's recording of the Violent baseline (#161).
    const violent = await ask(demoV3.runs.baseline.runId);
    expect(violent.source).toBe('muse_glimmer');
    expect(violent.runId).toBe(demoV3.runs.baseline.runId);
    expect(violent.recommendations.map((r) => r.targetObjectId)).toEqual(['obj_01', 'obj_03', 'obj_10']);
    // Strong has no recording: the labelled rule-based advice for Strong.
    const strong = await ask(demoV3.levelFor('shake_training_mmi6_v1')!.runs.baseline.runId);
    expect(strong.source).toBe('demo');
    expect(strong.headline).toBe('Nothing serious moved at this strength');
    expect(strong.runId).toBe(demoV3.levelFor('shake_training_mmi6_v1')!.runs.baseline.runId);
  });

  it('serves Glimmer\'s recording for exactly the six recorded runs, and rule-based advice for the other nine (#161)', async () => {
    const ask = (runId: string) =>
      api.getAgentAnalysis({ apiVersion: 'v1', sessionId: demoV3.sessionId, moduleId: 'earthquake', runId, profile: {} });
    expect(recordedRunIds).toHaveLength(6);
    const all = demoV3.levels.flatMap((l) => Object.values(l.runs));
    expect(all).toHaveLength(15);
    for (const run of all) {
      const a = await ask(run.runId);
      expect(a.runId).toBe(run.runId);
      if (recordedRunIds.includes(run.runId)) {
        expect(a.source).toBe('muse_glimmer');
        expect(a.modelRun).toEqual(expect.objectContaining({ provider: 'muse-glimmer', status: 'cached' }));
        expect(a).toEqual(recordedAnalysis(run.runId));
        // Its observations are about objects that moved in exactly this run.
        const moved = new Set(run.events.map((e) => e.objectId));
        for (const o of a.observations) expect(moved.has(o.objectId!)).toBe(true);
        expect(a.sources.map((s) => s.id)).toEqual(['src_afad_home_preparedness']);
      } else {
        expect(a.source).toBe('demo');
      }
    }
    expect(recordedAnalysis('run_not_recorded')).toBeNull();
  });

  it('the advice at each stop names only objects that moved in that run (or the bookshelf, with the Violent run named)', () => {
    for (const level of demoV3.levels) {
      const a = demoV3.analysisFor(level.scenarioId);
      const moved = new Set(level.runs.baseline.events.map((e) => e.objectId));
      for (const o of a.observations) expect(moved.has(o.objectId!)).toBe(true);
      for (const r of a.recommendations) {
        expect(moved.has(r.targetObjectId!) || /Violent training shake|stronger shakes/.test(r.why)).toBe(true);
      }
    }
  });
});
