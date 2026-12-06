// The app's only door to the backend (team guide §6, #12). MockSafeTwinApi and
// HttpSafeTwinApi return the same shapes; screens never know which one they use.
// The app knows nothing about providers, keys or prompts: every model result carries
// its own `source` label, which the UI shows as a badge.

import type {
  AgentAnalyzeRequest,
  AgentAnswer,
  AgentAskRequest,
  ComparisonResult,
  ModuleId,
  ModuleRunRequest,
  ModuleRunResult,
  PosesDocument,
  ReconstructionJob,
  RoomAnalysis,
  RoomAssets,
  RoomSession,
  SafetyAnalysis,
  SafetyModuleSummary,
  SessionId,
} from './types';

export type ApiMode = 'mock' | 'http';

export interface AnalyzeRoomInput {
  /** Local photo URI (camera or gallery). Omit with `useDemo` for the demo room. */
  imageUri?: string;
  useDemo?: boolean;
  sessionId?: SessionId;
  /** Offline only (#195): which recorded room to show; default the bedroom. */
  demoRoom?: 'bedroom' | 'lobby';
}

export interface ReconstructInput {
  sessionId: SessionId;
  prompts?: string[];
  /** Called on every job poll, for a progress UI. */
  onProgress?: (job: ReconstructionJob) => void;
}

export interface SafeTwinApi {
  readonly mode: ApiMode;
  /** SAM 3 detection + Glimmer attribute estimates (`POST /rooms/analyze`). */
  analyzeRoom(input: AnalyzeRoomInput): Promise<RoomAnalysis>;
  /** SAM 3D meshes, scaling and hulls; resolves when the job is done. */
  reconstructObjects(input: ReconstructInput): Promise<RoomSession>;
  /** Saves user-confirmed sizes, masses, contents and anchoring (`PUT /rooms/{id}`). */
  saveTwin(twin: RoomSession): Promise<RoomSession>;
  /** Room box, openings and per-object meshes for the viewer. */
  getRoomAssets(sessionId: SessionId): Promise<RoomAssets>;
  listModules(): Promise<SafetyModuleSummary[]>;
  runModule(moduleId: ModuleId, input: ModuleRunRequest): Promise<ModuleRunResult>;
  compare(moduleId: ModuleId, input: ModuleRunRequest): Promise<ComparisonResult>;
  /** The poses.v2 document behind a run's `playback.keyframesUrl`. */
  getPoses(keyframesUrl: string): Promise<PosesDocument>;
  /**
   * A URL the 3D viewer page can load for a contract asset URL (`asset.url`), or null
   * when no mesh is reachable, in which case the viewer draws the labelled box.
   */
  assetUri(url: string): string | null;
  getAgentAnalysis(input: AgentAnalyzeRequest): Promise<SafetyAnalysis>;
  askAgent(input: AgentAskRequest): Promise<AgentAnswer>;
}
