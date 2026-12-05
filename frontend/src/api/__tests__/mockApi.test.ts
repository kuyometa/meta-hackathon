import { ApiError } from '../errors';
import { fixtures } from '../fixtures';
import { MockSafeTwinApi } from '../MockSafeTwinApi';
import type { ModuleRunRequest } from '../types';

const PIPELINE = ['live', 'cached', 'demo', 'fallback'];

describe('MockSafeTwinApi on the bundled fixtures', () => {
  const api = new MockSafeTwinApi();

  it('analyzeRoom returns the demo analysis, labelled demo', async () => {
    const a = await api.analyzeRoom({ useDemo: true });
    expect(a.apiVersion).toBe('v1');
    expect(a.source).toBe('demo');
    expect(a.sessionId).toBe('sess_demo_01');
    expect(a.objects).toHaveLength(7);
    expect(a.modelRun.status).toBe('mock');
    for (const o of a.objects) {
      expect(o.id).toMatch(/^obj_/);
      expect(o.transform.position).toHaveLength(3);
      expect(o.dimensionsM.height).toBeGreaterThan(0);
    }
  });

  it('says so when a real photo is not analysed', async () => {
    const a = await api.analyzeRoom({ imageUri: 'file:///room.jpg' });
    expect(a.source).toBe('demo');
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
    expect(fixtures.roomAnalysis.objects[0].displayName).not.toBe('mutated');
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
