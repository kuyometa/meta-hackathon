// Offline SafeTwinApi on the bundled contract fixtures (#12, team guide §6).
// Results keep the fixtures' own labels (`demo`, `deterministic_demo`, `cached_run`,
// `cached`), so every screen shows honest badges in mock mode.

import { ACCESSIBILITY } from './accessibility';
import { CHILD_SAFETY } from './childSafety';
import { DEMO_ROOMS, demoRoomById, demoRoomFor, type DemoRoom } from './demoRooms';
import { ApiError } from './errors';
import { fixtures as defaultFixtures, type Fixtures } from './fixtures';
import { roomAssetsFromSession } from './roomAssets';
import type { AnalyzeRoomInput, ReconstructInput, SafeTwinApi } from './SafeTwinApi';
import type {
  ReconstructionJob,
  AgentAnalyzeRequest,
  AgentAnswer,
  AgentAskRequest,
  ComparisonResult,
  Intervention,
  ModuleId,
  ModuleRunRequest,
  ModuleRunResult,
  PosesDocument,
  RoomAnalysis,
  RoomAssets,
  RoomSession,
  SafetyAnalysis,
  SafetyModuleSummary,
  SessionId,
} from './types';

export interface MockOptions {
  /** Simulated latency per call, so loading states can be seen. Default 0. */
  latencyMs?: number;
  fixtures?: Fixtures;
  /**
   * Bundled meshes the viewer can load offline, keyed by contract `asset.url`
   * (e.g. data: URIs of the demo-room GLBs). Unlisted relative URLs have no mesh.
   */
  meshUris?: Record<string, string>;
}

/** Deep copy, so callers can never mutate the bundled fixtures. */
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sameInterventions(a: Intervention[], b: Intervention[]): boolean {
  const key = (i: Intervention) => `${i.type}:${i.objectId ?? ''}`;
  const ka = a.map(key).sort();
  const kb = b.map(key).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i]);
}

/** A recorded engine run, replayed: labelled `cached_run`, never `engine` (live). */
function replayed(run: ModuleRunResult): ModuleRunResult {
  return { ...clone(run), source: 'cached_run' };
}

function replayedCompare(c: ComparisonResult): ComparisonResult {
  return { ...clone(c), baseline: replayed(c.baseline), withInterventions: replayed(c.withInterventions) };
}

function mockError(
  code: string,
  message: string,
  status: number,
  fallbackAvailable = false,
): ApiError {
  return new ApiError(
    { code, message, retryable: false, fallbackAvailable, requestId: 'mock' },
    status,
  );
}

export class MockSafeTwinApi implements SafeTwinApi {
  readonly mode = 'mock' as const;
  private readonly latencyMs: number;
  private readonly fx: Fixtures;
  private readonly twins = new Map<SessionId, RoomSession>();
  private readonly meshUris: Record<string, string>;

  constructor(options: MockOptions = {}) {
    this.latencyMs = options.latencyMs ?? 0;
    this.fx = options.fixtures ?? defaultFixtures;
    this.meshUris = options.meshUris ?? {};
  }

  private async respond<T>(value: T): Promise<T> {
    if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs));
    return clone(value);
  }

  /** A recorded room (the bedroom demo-v3 #155, the office lobby #195): `cached` here. */
  private demoTwin(room: DemoRoom = demoRoomById('bedroom')): RoomSession {
    const t = clone(room.earthquake.room);
    t.provenance.pipelineSource = 'cached';
    return t;
  }

  /** The recorded room this session is, if any. */
  private demo(sessionId: SessionId): DemoRoom | undefined {
    return sessionId ? demoRoomFor(sessionId) : undefined;
  }

  private isDemo(sessionId: SessionId): boolean {
    return !!this.demo(sessionId);
  }

  async analyzeRoom(input: AnalyzeRoomInput): Promise<RoomAnalysis> {
    const twin = this.demoTwin(demoRoomById(input.demoRoom));
    const analysis: RoomAnalysis = {
      apiVersion: 'v1',
      sessionId: twin.sessionId,
      source: 'cached',
      objects: twin.objects,
      warnings: [`Recorded SAM 3.1 result for the ${demoRoomById(input.demoRoom).title.toLowerCase()}; no live model call was made.`],
      modelRun: { provider: 'fixture', status: 'cached', latencyMs: null },
    };
    if (input.imageUri && !input.useDemo) {
      analysis.warnings.push(`Demo mode: your photo was not analysed; showing the recorded ${demoRoomById(input.demoRoom).title.toLowerCase()}.`);
    }
    return this.respond(analysis);
  }

  async reconstructObjects(input: ReconstructInput): Promise<RoomSession> {
    const room = this.demo(input.sessionId);
    if (room) {
      const twin = this.demoTwin(room);
      const total = twin.objects.length;
      const job = (stage: ReconstructionJob['stage'], done: number): ReconstructionJob => ({
        apiVersion: 'v1',
        jobId: 'job_demo_v2',
        sessionId: twin.sessionId,
        status: stage === 'done' ? 'done' : 'running',
        stage,
        progress: done / total,
        objectsTotal: total,
        objectsDone: done,
        source: 'cached',
        modelRun: { provider: 'fixture', status: 'cached', latencyMs: 0 },
        result: stage === 'done' ? twin : null,
        error: null,
        warnings: [],
      });
      input.onProgress?.(job('reconstructing', Math.floor(total / 2)));
      input.onProgress?.(job('done', total));
      return this.respond(twin);
    }
    input.onProgress?.(clone(this.fx.jobRunning));
    const done = clone(this.fx.jobDone);
    input.onProgress?.(done);
    if (!done.result) throw mockError('reconstruction_failed', 'No demo reconstruction', 500);
    return this.respond(done.result);
  }

  async saveTwin(twin: RoomSession): Promise<RoomSession> {
    this.twins.set(twin.sessionId, clone(twin));
    return this.respond(twin);
  }

  /** The scanned demo room (#80) has its own runs, compare and poses. */
  private isScanned(sessionId: SessionId): boolean {
    return sessionId === this.fx.scannedRoom.sessionId;
  }

  /** The last twin saved in this mock, or that session's demo room. */
  getSavedTwin(sessionId: SessionId): RoomSession {
    const saved = this.twins.get(sessionId);
    if (saved) return clone(saved);
    const room = this.demo(sessionId);
    if (room) return this.demoTwin(room);
    return clone(this.isScanned(sessionId) ? this.fx.scannedRoom : this.fx.demoRoom);
  }

  async getRoomAssets(sessionId: SessionId): Promise<RoomAssets> {
    if (this.isScanned(sessionId) || this.isDemo(sessionId)) {
      return this.respond(roomAssetsFromSession(this.getSavedTwin(sessionId)));
    }
    return this.respond(this.fx.roomAssets);
  }

  async listModules(): Promise<SafetyModuleSummary[]> {
    return this.respond(this.fx.modules.modules);
  }

  /**
   * MuJoCo fixtures (v3) unless the request names a scenario without floor `motion`,
   * which is the v1 `physics_shake` request.
   */
  private runSet(input: ModuleRunRequest) {
    const shake = input.scenario !== undefined && input.scenario.motion === undefined;
    const set = this.isScanned(input.sessionId)
      ? shake
        ? { run: this.fx.scannedRunShake, compare: this.fx.scannedCompareShake }
        : { run: this.fx.scannedRunMujoco, compare: this.fx.scannedCompareMujoco }
      : shake
      ? { run: this.fx.run, compare: this.fx.compare }
      : { run: this.fx.runMujoco, compare: this.fx.compareMujoco };
    // Only the recorded scenario has a run; never relabel it as another level.
    const recorded = set.run.scenario?.id;
    if (input.scenario && recorded && input.scenario.id !== recorded) {
      throw mockError(
        'demo_run_unavailable',
        `Demo mode has a recorded run only for "${recorded}".`,
        422,
        true,
      );
    }
    return set;
  }

  private checkModule(moduleId: ModuleId) {
    const module = this.fx.modules.modules.find((m) => m.id === moduleId);
    if (!module) throw mockError('not_found', `Unknown module ${moduleId}`, 404);
    if (module.status === 'coming_soon') {
      throw mockError('module_unavailable', `${module.title} is coming soon`, 422);
    }
  }

  /**
   * The demo room is recorded at every slider stop (#155): the level is the request's
   * scenario id (no scenario: Violent, where the slider opens).
   */
  private demoLevel(room: DemoRoom, input: ModuleRunRequest) {
    const eq = room.earthquake;
    const level = eq.levelFor(input.scenario?.id ?? eq.requests.baseline.scenario!.id);
    if (!level) {
      throw mockError('demo_run_unavailable', 'The demo room is recorded at the five slider stops only.', 422, true);
    }
    return level;
  }

  async runModule(moduleId: ModuleId, input: ModuleRunRequest): Promise<ModuleRunResult> {
    this.checkModule(moduleId);
    if (moduleId === ACCESSIBILITY) {
      // The demo room's recorded reach and path checks (#178): as is, or with the fixes.
      const room = this.demo(input.sessionId);
      if (!room) {
        throw mockError('demo_run_unavailable', 'Accessibility is a beta on the recorded rooms only.', 422, true);
      }
      const { runs } = room.accessibility;
      return this.respond(clone(input.interventions.length ? runs.fixed : runs.baseline));
    }
    if (moduleId === CHILD_SAFETY) {
      // The demo room's recorded rule checks (#168): the room as is, or with every fix.
      const room = this.demo(input.sessionId);
      if (!room) {
        throw mockError('demo_run_unavailable', 'Child Safety is a beta on the recorded rooms only.', 422, true);
      }
      const { runs } = room.childSafety;
      return this.respond(clone(input.interventions.length ? runs.fixed : runs.baseline));
    }
    const demo = this.demo(input.sessionId);
    if (demo) {
      const level = this.demoLevel(demo, input);
      if (input.interventions.length === 0) return this.respond(replayed(level.runs.baseline));
      const fix = demo.earthquake.fixOf(input.interventions);
      if (fix) return this.respond(replayed(level.runs[fix]));
      throw mockError(
        'demo_run_unavailable',
        'Demo mode has recorded runs only for the baseline, the one anchored object and all fixes together.',
        422,
      );
    }
    const { run, compare } = this.runSet(input);
    if (input.interventions.length === 0) return this.respond(run);
    if (sameInterventions(input.interventions, compare.withInterventions.interventions)) {
      return this.respond(compare.withInterventions);
    }
    throw mockError(
      'demo_run_unavailable',
      'Demo mode has cached runs only for the baseline and the anchored bookshelf.',
      422,
    );
  }

  async compare(moduleId: ModuleId, input: ModuleRunRequest): Promise<ComparisonResult> {
    this.checkModule(moduleId);
    const demo = this.demo(input.sessionId);
    if (demo) {
      const level = this.demoLevel(demo, input);
      const fix = demo.earthquake.fixOf(input.interventions);
      if (fix) return this.respond(replayedCompare(level.compares[fix]));
      throw mockError(
        'demo_run_unavailable',
        'Demo mode can compare only the one anchored object, or all fixes together, with the baseline.',
        422,
      );
    }
    const { compare } = this.runSet(input);
    if (!sameInterventions(input.interventions, compare.withInterventions.interventions)) {
      throw mockError(
        'demo_run_unavailable',
        'Demo mode can compare only the anchored bookshelf with the baseline.',
        422,
      );
    }
    return this.respond(compare);
  }

  async getPoses(keyframesUrl: string): Promise<PosesDocument> {
    for (const room of DEMO_ROOMS) {
      const demo = room.earthquake.posesByUrl[keyframesUrl];
      if (demo) return this.respond(demo);
    }
    // The scanned room's runs have their own engine poses (#98).
    const scanned = this.fx.scannedCompareMujoco;
    if (keyframesUrl === scanned.baseline.playback.keyframesUrl) {
      return this.respond(this.fx.scannedPoses);
    }
    if (keyframesUrl === scanned.withInterventions.playback.keyframesUrl) {
      return this.respond(this.fx.scannedPosesAnchored);
    }
    const known = [this.fx.runMujoco, this.fx.compareMujoco.baseline, this.fx.compareMujoco.withInterventions]
      .map((r) => r.playback.keyframesUrl)
      .filter((u): u is string => typeof u === 'string');
    if (!known.includes(keyframesUrl)) {
      throw mockError('not_found', `No demo poses for ${keyframesUrl}`, 404);
    }
    // The demo has one synthetic poses.v2 fixture; every demo MuJoCo run plays it.
    return this.respond(this.fx.poses);
  }

  assetUri(url: string): string | null {
    if (this.meshUris[url]) return this.meshUris[url];
    return /^(https?:|data:)/i.test(url) ? url : null;
  }

  async getAgentAnalysis(input: AgentAnalyzeRequest): Promise<SafetyAnalysis> {
    this.checkModule(input.moduleId);
    const demo = this.demo(input.sessionId);
    if (input.moduleId === ACCESSIBILITY && demo) {
      return this.respond(clone(demo.accessibility.advice));
    }
    if (input.moduleId === CHILD_SAFETY && demo) {
      return this.respond(clone(demo.childSafety.advice));
    }
    if (demo) {
      // Labelled demo advice for the level of the run it explains (#155).
      const eq = demo.earthquake;
      const run = eq.runById(input.runId) ?? eq.runs.baseline;
      // Glimmer's recording for exactly this run (#161); otherwise the labelled rule-based advice.
      const recorded = demo.glimmer(run.runId);
      if (recorded) return this.respond(recorded);
      return this.respond({ ...clone(eq.analysisFor(run.scenario?.id)), runId: run.runId });
    }
    // The bundled analysis describes the synthetic demo room (TV, dresser); never pair it
    // with the scanned room. Its analysis comes from Glimmer window 4 / the backend (#80).
    if (this.isScanned(input.sessionId)) {
      throw mockError(
        'analysis_unavailable',
        'No recorded agent analysis for the scanned room in offline demo mode yet.',
        503,
      );
    }
    return this.respond(this.fx.analysis);
  }

  async askAgent(_input: AgentAskRequest): Promise<AgentAnswer> {
    const answer: AgentAnswer = {
      apiVersion: 'v1',
      source: 'demo',
      answer:
        'Demo mode: the safety agent is offline. In the demo room the bookshelf can tip ' +
        'across the door in the Strong training shake. Anchoring it keeps the exit clear.',
      intent: null,
      disclaimer: this.fx.analysis.disclaimer,
      modelRun: { provider: 'fixture', status: 'mock', latencyMs: null },
    };
    return this.respond(answer);
  }
}
