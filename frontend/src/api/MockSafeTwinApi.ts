// Offline SafeTwinApi on the bundled contract fixtures (#12, team guide §6).
// Results keep the fixtures' own labels (`demo`, `deterministic_demo`, `cached_run`,
// `cached`), so every screen shows honest badges in mock mode.

import { ApiError } from './errors';
import { fixtures as defaultFixtures, type Fixtures } from './fixtures';
import { roomAssetsFromSession } from './roomAssets';
import type { AnalyzeRoomInput, ReconstructInput, SafeTwinApi } from './SafeTwinApi';
import type {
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

  async analyzeRoom(input: AnalyzeRoomInput): Promise<RoomAnalysis> {
    const analysis = clone(this.fx.roomAnalysis);
    if (input.imageUri && !input.useDemo) {
      analysis.warnings.push('Demo mode: your photo was not analysed; showing the demo room.');
    }
    return this.respond(analysis);
  }

  async reconstructObjects(input: ReconstructInput): Promise<RoomSession> {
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
    const fallback = this.isScanned(sessionId) ? this.fx.scannedRoom : this.fx.demoRoom;
    return clone(this.twins.get(sessionId) ?? fallback);
  }

  async getRoomAssets(sessionId: SessionId): Promise<RoomAssets> {
    if (this.isScanned(sessionId)) {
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

  async runModule(moduleId: ModuleId, input: ModuleRunRequest): Promise<ModuleRunResult> {
    this.checkModule(moduleId);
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
        'across the door approach in a moderate shake. Anchoring it keeps the exit clear.',
      intent: null,
      disclaimer: this.fx.analysis.disclaimer,
      modelRun: { provider: 'fixture', status: 'mock', latencyMs: null },
    };
    return this.respond(answer);
  }
}
