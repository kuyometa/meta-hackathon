import { ApiError } from '../errors';
import { demoV2 } from '../demoV2';
import { fixtures } from '../fixtures';
import { MockSafeTwinApi } from '../MockSafeTwinApi';
import type { ModuleRunRequest } from '../types';

const PIPELINE = ['live', 'cached', 'demo', 'fallback'];

describe('MockSafeTwinApi on the bundled fixtures', () => {
  const api = new MockSafeTwinApi();

  it('analyzeRoom returns the demo-v2 room, labelled cached (recorded SAM 3.1, #128)', async () => {
    const a = await api.analyzeRoom({ useDemo: true });
    expect(a.apiVersion).toBe('v1');
    expect(a.source).toBe('cached');
    expect(a.sessionId).toBe(demoV2.sessionId);
    expect(a.objects).toHaveLength(10);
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
    expect(demoV2.room.objects[0].displayName).not.toBe('mutated');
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

describe('MockSafeTwinApi: the demo-v2 room (#128)', () => {
  const api = new MockSafeTwinApi();
  const req = demoV2.requests;

  it('reconstruct returns the 10-object twin, cached, never live', async () => {
    const stages: string[] = [];
    const t = await api.reconstructObjects({ sessionId: demoV2.sessionId, onProgress: (j) => stages.push(`${j.stage}:${j.source}`) });
    expect(stages).toEqual(['reconstructing:cached', 'done:cached']);
    expect(t.objects).toHaveLength(10);
    expect(t.provenance.pipelineSource).toBe('cached');
    expect(demoV2.room.provenance.pipelineSource).toBe('live'); // the bundled copy is untouched
  });

  it('Strong baseline, anchored bookshelf and all fixes replay their recorded runs as cached_run', async () => {
    const base = await api.runModule('earthquake', req.baseline);
    expect(base.runId).toBe('run_earthquake_mj_8dfd3e5cf25a');
    expect(base.source).toBe('cached_run');
    expect(base.engine).toBe('physics_mujoco');
    expect(base.summary.blockedRoutes).toEqual(['door_01']);
    expect((await api.runModule('earthquake', req.anchorBookshelf)).summary.blockedRoutes).toEqual([]);
    expect((await api.runModule('earthquake', req.fixed)).runId).toBe('run_earthquake_mj_b2ec9c1a8d7e');
  });

  it('compares the bookshelf fix and all fixes; anything else is honestly unavailable', async () => {
    const one = await api.compare('earthquake', req.anchorBookshelf);
    expect(one.diff.blockedRoutesBefore).toEqual(['door_01']);
    expect(one.diff.blockedRoutesAfter).toEqual([]);
    expect(one.baseline.source).toBe('cached_run');
    const all = await api.compare('earthquake', req.fixed);
    expect(all.withInterventions.events.every((e) => e.severity === 'low')).toBe(true);
    await expect(
      api.compare('earthquake', { ...req.baseline, interventions: [{ type: 'move_object', objectId: 'obj_10' }] }),
    ).rejects.toMatchObject({ code: 'demo_run_unavailable' });
  });

  it('Light / Moderate have no recorded run: demo_run_unavailable with the demo fallback', async () => {
    for (const id of ['shake_training_light_v1', 'shake_training_medium_v1']) {
      const r = { ...req.baseline, scenario: { ...req.baseline.scenario!, id } };
      await expect(api.runModule('earthquake', r)).rejects.toMatchObject({
        code: 'demo_run_unavailable',
        fallbackAvailable: true,
      });
    }
  });

  it('serves each run its own poses.v2, and labelled demo advice', async () => {
    for (const run of Object.values(demoV2.runs)) {
      const p = await api.getPoses(run.playback.keyframesUrl!);
      expect(p.runId).toBe(run.runId);
      expect(p.frameCount).toBe(301);
    }
    const a = await api.getAgentAnalysis({
      apiVersion: 'v1',
      sessionId: demoV2.sessionId,
      moduleId: 'earthquake',
      runId: demoV2.runs.baseline.runId,
      profile: {},
    });
    expect(a.source).toBe('demo');
    expect(a.recommendations.map((r) => r.targetObjectId)).toEqual(['obj_01', 'obj_10', 'obj_04']);
  });
});
