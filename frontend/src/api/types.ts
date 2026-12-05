// TypeScript shapes of the API v1 contracts (#12). Hand-written from
// contracts/schemas/*.schema.json (v1.3: #62, #64) and contracts/scene (scene.v1, poses.v2).
// No generator package is approved, so keep these in step with the schemas by hand;
// src/api/__tests__ loads every bundled fixture through these types.

// --- common.schema.json ---------------------------------------------------------------

export type ApiVersion = 'v1';
export type SessionId = string;
export type ObjectId = string;
export type OpeningId = string;
export type RunId = string;
export type ModuleId = string;
export type Vec3 = [number, number, number];
/** 0..1 */
export type Confidence = number;

/** Where model-derived data came from; always shown as a badge. */
export type PipelineSource = 'live' | 'cached' | 'demo' | 'fallback';
export type Severity = 'high' | 'medium' | 'low';
export type Level = 'high' | 'medium' | 'low';
export type Engine =
  | 'physics_mujoco'
  | 'physics_shake'
  | 'static_rules'
  | 'reach_and_path'
  | 'smoke_visibility'
  | 'water_level';
export type EventType =
  | 'wobble'
  | 'slide'
  | 'tip'
  | 'fall'
  | 'path_obstructed'
  | 'collide'
  | 'on_bed';
export type InterventionType =
  | 'anchor_assumed'
  | 'move_object'
  | 'lower_heavy_items'
  | 'keep_exit_clear'
  | 'cover_socket'
  | 'guard_edge'
  | 'remove_trip_hazard';
export type ActionType =
  | 'anchor'
  | 'move_object'
  | 'lower_heavy_items'
  | 'keep_exit_clear'
  | 'cover_socket'
  | 'guard_edge'
  | 'remove_trip_hazard'
  | 'learn_source';
export type AgentToolName =
  | 'get_room_summary'
  | 'list_modules'
  | 'run_module'
  | 'get_run_results'
  | 'apply_intervention'
  | 'compare_runs'
  | 'get_sources'
  | 'create_recommendation_plan';
export type VerificationStatus = 'agree' | 'uncertain' | 'not_checked';

/** A counterfactual assumption, not a claim that a fix was installed. */
export interface Intervention {
  type: InterventionType;
  objectId: ObjectId | null;
  params?: Record<string, unknown>;
}

export interface GroundMotion {
  type: 'synthetic_sine';
  amplitudeM: number;
  frequencyHz: number;
  seed: number;
}

export interface FloorMotion {
  type: 'synthetic_floor' | 'recorded_ground';
  peakFloorAccelG: number;
  frequencyHz: number;
  azimuthDeg: number;
  seed: number;
  record: null | {
    provider: 'afad_tadas';
    eventId: string;
    station: string;
    component?: string;
    scale?: number;
  };
}

export interface Scenario {
  id: string;
  label: string;
  durationSec: number;
  groundMotion?: GroundMotion;
  motion?: FloorMotion;
}

export interface ScenarioRef {
  id: string;
  seed: number;
}

export interface ModelRun {
  provider: string;
  status: 'ok' | 'degraded' | 'mock' | 'cached';
  latencyMs: number | null;
}

/** Free-form profile answers keyed by `ProfileField.key`. */
export type Profile = Record<string, unknown>;

// --- object.schema.json ---------------------------------------------------------------

export type AssetKind = 'primitive' | 'glb' | 'sam3d';

export interface ObjectTransform {
  /** Base-footprint centre, room frame, metres. */
  position: Vec3;
  /** Euler XYZ radians; local +z is the front. */
  rotation: Vec3;
  scale: Vec3;
}

export interface ObjectDimensions {
  width: number;
  height: number;
  depth: number;
  source: 'user_confirmed' | 'user_estimate' | 'glimmer_estimate' | 'model_estimate' | 'demo';
  confidence?: Confidence | null;
}

export interface ObjectAssetRef {
  kind: AssetKind;
  /** Relative URLs resolve against the API base URL. */
  url: string | null;
  metricScale?: number | null;
  triangles?: number | null;
}

export interface TwinObject {
  id: ObjectId;
  label: string;
  displayName: string;
  category: string;
  source: 'sam3' | 'sam31' | 'user' | 'demo';
  confidence?: Confidence | null;
  bbox2d?: { x: number; y: number; width: number; height: number } | null;
  mask?: null | {
    url?: string | null;
    rle?: string | null;
    score: Confidence;
    source: 'sam3' | 'sam31' | 'demo';
  };
  transform: ObjectTransform;
  dimensionsM: ObjectDimensions;
  physics: {
    massKg: number | null;
    anchored: 'yes' | 'no' | 'unknown';
    mobility: 'static' | 'movable';
    massSource?: 'glimmer_estimate' | 'user_confirmed' | 'demo';
    massUncertainty?: number;
    comHeightM?: number | null;
    /** User-facing text, ≤ 80 characters. Display as plain text. */
    contents?: string;
    inertiaFrom?: 'mesh_volume' | 'box';
    friction?: number;
  };
  attributes: Record<string, unknown>;
  asset: ObjectAssetRef;
  collision?: null | { method: 'coacd' | 'box'; hulls: number; url?: string | null };
}

// --- room-session.schema.json ---------------------------------------------------------

export interface Opening {
  id: OpeningId;
  kind: 'door' | 'window';
  position: Vec3;
  widthM: number;
  heightM?: number;
}

/** The digital twin (`PUT/GET /rooms/{sessionId}`). */
export interface RoomSession {
  apiVersion: ApiVersion;
  sessionId: SessionId;
  room: {
    name: string;
    dimensionsM: {
      width: number;
      length: number;
      height: number;
      source: 'user_confirmed' | 'user_estimate' | 'model_estimate' | 'demo';
    };
    imageRef: string | null;
    privacy: { persistImage: boolean };
  };
  objects: TwinObject[];
  openings: Opening[];
  provenance: {
    pipelineSource: PipelineSource | 'user';
    createdAt: string;
  };
}

// --- room-analysis / room-assets / object-asset / reconstruction-job -----------------

export interface RoomAnalysis {
  apiVersion: ApiVersion;
  sessionId: SessionId;
  source: PipelineSource;
  objects: TwinObject[];
  warnings: string[];
  modelRun: ModelRun;
  modelRuns?: ModelRun[];
}

export interface RoomAssets {
  apiVersion: ApiVersion;
  sessionId: SessionId;
  source: PipelineSource;
  dimensionsM: { width: number; length: number; height: number };
  openings: {
    id: OpeningId;
    kind: 'door' | 'window' | 'opening';
    position: Vec3;
    widthM: number;
    heightM?: number;
  }[];
  objects: {
    objectId: ObjectId;
    displayName: string;
    transform: ObjectTransform;
    dimensionsM: ObjectDimensions;
    asset: ObjectAssetRef;
  }[];
}

export interface ObjectAsset {
  apiVersion: ApiVersion;
  sessionId: SessionId;
  objectId: ObjectId;
  source: PipelineSource;
  asset: { kind: AssetKind; url: string | null; scaleToDimensions: boolean };
  warnings: string[];
  modelRun: ModelRun;
}

export interface ErrorBody {
  code: string;
  message: string;
  retryable: boolean;
  fallbackAvailable: boolean;
  requestId: string;
}

export interface ErrorEnvelope {
  error: ErrorBody;
}

export interface ReconstructionJob {
  apiVersion: ApiVersion;
  jobId: string;
  sessionId: SessionId;
  status: 'queued' | 'running' | 'done' | 'failed';
  stage: 'queued' | 'detecting' | 'reconstructing' | 'placing' | 'done' | 'failed';
  /** 0..1 */
  progress: number;
  objectsTotal?: number;
  objectsDone?: number;
  source: PipelineSource;
  modelRun: ModelRun;
  result: RoomSession | null;
  error: ErrorBody | null;
  warnings?: string[];
}

// --- safety-module / module-list --------------------------------------------------------

export interface ProfileField {
  key: string;
  label: string;
  type: 'number' | 'integer' | 'boolean' | 'enum';
  min?: number;
  max?: number;
  unit?: string;
  options?: string[];
  required?: boolean;
}

export interface SafetyModuleSummary {
  id: ModuleId;
  version: string;
  title: string;
  status: 'available' | 'beta' | 'coming_soon';
  engine: Engine;
  checks: string[];
  doesNotCheck: string[];
  profileInputs: ProfileField[];
  scenarios?: Scenario[];
  interventions: InterventionType[];
  disclaimer: string;
}

export interface ModuleList {
  apiVersion: ApiVersion;
  modules: SafetyModuleSummary[];
}

// --- module-run-request / module-run-result / comparison-result -----------------------

export interface ModuleRunRequest {
  apiVersion: ApiVersion;
  sessionId: SessionId;
  profile: Profile;
  scenario?: Scenario;
  interventions: Intervention[];
}

export interface RunEvent {
  objectId: ObjectId;
  event: EventType;
  timeSec: number;
  severity: Severity;
  evidence: 'engine_observed';
  targetId?: OpeningId | ObjectId;
}

export interface Finding {
  objectId: ObjectId;
  rule: string;
  severity: Severity;
  evidence: 'rule_check';
  detail: string;
}

export interface Verification {
  objectId: ObjectId;
  engine: 'tip' | 'no_tip';
  analytic: 'tip' | 'no_tip';
  massSensitivity: 'stable' | 'flips_at_-20%' | 'flips_at_+20%' | 'flips_both' | 'not_run';
  status: VerificationStatus;
  note?: string;
}

export interface ModuleRunResult {
  runId: RunId;
  moduleId: ModuleId;
  engine: Engine;
  source: 'engine' | 'cached_run' | 'deterministic_demo';
  scenario: ScenarioRef | null;
  interventions: Intervention[];
  events: RunEvent[];
  findings: Finding[];
  verification?: Verification[];
  playback: {
    keyframesUrl: string | null;
    format?: 'scene.v1' | 'poses.v2';
    fps?: number;
    meshesUrl?: string | null;
    /** scene.v1 inline document (physics_shake runs). */
    scene?: ScenePlayback;
  };
  summary: {
    eventCount: number;
    findingCount: number;
    blockedRoutes: OpeningId[];
    limitations: string[];
  };
}

export interface ComparisonResult {
  apiVersion: ApiVersion;
  moduleId: ModuleId;
  scenario: ScenarioRef | null;
  baseline: ModuleRunResult;
  withInterventions: ModuleRunResult;
  diff: {
    removedEvents: RunEvent[];
    addedEvents: RunEvent[];
    removedFindings: Finding[];
    addedFindings: Finding[];
    blockedRoutesBefore: OpeningId[];
    blockedRoutesAfter: OpeningId[];
    verificationChanges?: {
      objectId: ObjectId;
      before: VerificationStatus;
      after: VerificationStatus;
    }[];
  };
  assumptions: string[];
}

// --- agent ------------------------------------------------------------------------------

export type AgentSource = 'muse_glimmer' | 'rule_fallback' | 'demo';

export interface AgentAnalyzeRequest {
  apiVersion: ApiVersion;
  sessionId: SessionId;
  moduleId: ModuleId;
  runId: RunId;
  profile: Profile;
}

export interface AgentAskRequest {
  apiVersion: ApiVersion;
  sessionId: SessionId;
  question: string;
  moduleId?: ModuleId | null;
}

export interface SourceRef {
  id: string;
  title: string;
  publisher: string;
  url: string | null;
  accessedAt: string | null;
}

export interface SafetyAnalysis {
  apiVersion: ApiVersion;
  moduleId: ModuleId;
  runId: RunId | null;
  source: AgentSource;
  headline: string;
  observations: {
    objectId: ObjectId | null;
    text: string;
    basis: 'simulation_event' | 'rule_finding' | 'user_confirmed';
    confidence: Level;
    verification?: VerificationStatus;
  }[];
  recommendations: {
    id: string;
    title: string;
    why: string;
    actionType: ActionType;
    targetObjectId: ObjectId | null;
    priority: Level;
    uncertainty: string;
    sourceRefs: string[];
  }[];
  sources: SourceRef[];
  followUpQuestion: string | null;
  disclaimer: string;
  modelRun: ModelRun;
}

export interface AgentAnswer {
  apiVersion: ApiVersion;
  source: AgentSource;
  answer: string;
  intent: {
    moduleId: ModuleId;
    scenarioId: string | null;
    profile: Profile;
    interventions: Intervention[];
  } | null;
  disclaimer: string;
  modelRun: ModelRun;
}

// --- contracts/scene ------------------------------------------------------------------

export interface ScenePlayback {
  version: 'scene.v1';
  runId: RunId;
  durationSec: number;
  keyframeRateHz: number;
  groundShake: {
    type: 'synthetic_sine';
    axis: Vec3;
    amplitudeM: number;
    frequencyHz: number;
    phaseRad: number;
    rampSec: number;
    seed: number;
  };
  tracks: {
    objectId: ObjectId;
    event: EventType;
    keyframes: { t: number; position: Vec3; quaternion: [number, number, number, number] }[];
  }[];
  markers: {
    objectId: ObjectId;
    event: EventType;
    timeSec: number;
    severity: Severity;
    targetId?: string;
  }[];
}

/** poses.v2: 60 fps pose keyframes for physics_mujoco runs (#66). */
export interface PosesDocument {
  version: 'poses.v2';
  runId: RunId;
  engine: Engine;
  fps: number;
  frameCount: number;
  durationSec: number;
  frame: {
    units: 'm';
    up: '+y';
    origin: 'room floor centre';
    quaternion: 'xyzw';
    objectOrigin: 'base-footprint centre';
  };
  /** Floor offset per frame, 3 numbers per frame. */
  floor: { positions: number[] };
  tracks: { objectId: ObjectId; positions: number[]; quaternions: number[] }[];
  markers: {
    timeSec: number;
    objectId: ObjectId;
    event: EventType;
    severity: Severity;
    targetId?: string;
  }[];
}
