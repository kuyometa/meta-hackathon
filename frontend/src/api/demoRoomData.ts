// One recorded demo room (#155, #195): its twin and its physics_mujoco runs at every slider
// stop (levels.json): baseline, one anchor fix and all fixes, with comparisons and poses.v2.
// demoV3.ts (the bedroom) and demoLobby.ts (the office lobby) build theirs with this.

import type {
  ComparisonResult,
  Intervention,
  ModuleRunRequest,
  ModuleRunResult,
  PosesDocument,
  RoomSession,
  SafetyAnalysis,
} from './types';

/** The recorded fixes: one anchor (the bookshelf, the phone booth) or all fixes. */
export type DemoFix = 'anchorOne' | 'fixed';

export interface DemoLevel {
  scenarioId: string;
  requests: { baseline: ModuleRunRequest; anchorOne: ModuleRunRequest; fixed: ModuleRunRequest };
  runs: { baseline: ModuleRunResult; anchorOne: ModuleRunResult; fixed: ModuleRunResult };
  compares: Record<DemoFix, ComparisonResult>;
}

/** A level as imported: JSON modules, typed here. */
export interface RawLevel {
  scenarioId: string;
  requests: Record<'baseline' | DemoFix, unknown>;
  runs: Record<'baseline' | DemoFix, unknown>;
  compares: Record<DemoFix, unknown>;
}

const VIOLENT = 'shake_training_strong_v1';

function sameInterventions(a: Intervention[], b: Intervention[]): boolean {
  const key = (i: Intervention) => JSON.stringify([i.type, i.objectId, i.params ?? null]);
  return a.length === b.length && a.map(key).sort().join('|') === b.map(key).sort().join('|');
}

export function buildDemoRoom({
  room: roomJson,
  levels: raw,
  poses,
  analysisByScenario,
}: {
  room: unknown;
  /** In slider order (Moderate to Violent). */
  levels: RawLevel[];
  poses: unknown[];
  /** Offline rule-based advice by the baseline run's scenario id (labelled demo). */
  analysisByScenario: Record<string, SafetyAnalysis>;
}) {
  const room = roomJson as RoomSession;
  const levels = raw as unknown as DemoLevel[];
  const posesList = poses as PosesDocument[];
  const allRuns = levels.flatMap((l) => [
    ...Object.values(l.runs),
    ...Object.values(l.compares).flatMap((c) => [c.baseline, c.withInterventions]),
  ]);
  /** The Violent stop: the full story, and where the slider opens. */
  const violent = levels.find((l) => l.scenarioId === VIOLENT)!;

  const levelFor = (scenarioId: string | undefined): DemoLevel | undefined =>
    levels.find((l) => l.scenarioId === scenarioId);

  /** Which recorded fix these interventions are, if any (the same at every level). */
  const fixOf = (interventions: Intervention[]): DemoFix | null => {
    if (sameInterventions(interventions, violent.requests.anchorOne.interventions)) return 'anchorOne';
    if (sameInterventions(interventions, violent.requests.fixed.interventions)) return 'fixed';
    return null;
  };

  return {
    room,
    sessionId: room.sessionId,
    levels,
    levelFor,
    fixOf,
    /** The Violent stop's set, where the slider opens. */
    requests: violent.requests,
    runs: violent.runs,
    compares: violent.compares,
    /** poses.v2 by the run's `playback.keyframesUrl`. */
    posesByUrl: Object.fromEntries(
      posesList.map((p) => {
        const run = allRuns.find((r) => r.runId === p.runId)!;
        return [run.playback.keyframesUrl!, p];
      }),
    ) as Record<string, PosesDocument>,
    /** Offline advice for a level's baseline run (labelled demo, never Glimmer). */
    analysisFor(scenarioId: string | undefined): SafetyAnalysis {
      return analysisByScenario[scenarioId ?? ''] ?? analysisByScenario[violent.scenarioId];
    },
    /** The run with this id, at any level. */
    runById(runId: string | null | undefined): ModuleRunResult | undefined {
      return allRuns.find((r) => r.runId === runId);
    },
  };
}

export type DemoRoomData = ReturnType<typeof buildDemoRoom>;
