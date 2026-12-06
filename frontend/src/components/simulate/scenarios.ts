// Simulate logic (#91). Pure, so it is tested without UI.
// Levels are training shakes named in words (intensity V to IX) with their peak floor
// acceleration, never magnitudes (spec §5), and never a prediction (spec §2).

import { demoRoomFor } from '../../api/demoRooms';
import { fixtures } from '../../api/fixtures';
import type { FloorMotion, ModuleRunRequest, Scenario, SafetyModuleSummary } from '../../api/types';

export type LevelKey = 'moderate' | 'strong' | 'very_strong' | 'severe' | 'violent';

export interface Level {
  key: LevelKey;
  /** What the app shows (no numerals, #155). */
  words: string;
  /** Peak floor acceleration, `scenario.motion.peakFloorAccelG` (what physics_mujoco uses). */
  g: number;
  scenarioId: string;
}

/**
 * The slider's five stops (#155, #153), Modified Mercalli intensity V to IX in words.
 * Violent is the demo room's existing Strong recording (0.8 g, #156), so it keeps that
 * scenario id; the others are recorded in #153.
 */
export const LEVELS: Level[] = [
  { key: 'moderate', words: 'Moderate', g: 0.06, scenarioId: 'shake_training_mmi5_v1' },
  { key: 'strong', words: 'Strong', g: 0.13, scenarioId: 'shake_training_mmi6_v1' },
  { key: 'very_strong', words: 'Very strong', g: 0.25, scenarioId: 'shake_training_mmi7_v1' },
  { key: 'severe', words: 'Severe', g: 0.36, scenarioId: 'shake_training_mmi8_v1' },
  { key: 'violent', words: 'Violent', g: 0.8, scenarioId: 'shake_training_strong_v1' },
];

/** The slider opens on Violent (#155): the bookshelf tips and the door is blocked. */
export const DEFAULT_LEVEL: LevelKey = 'violent';

/** physics_mujoco's floor motion (#153): 0.75 Hz, azimuth 40°, seed 42. */
export const FLOOR_MOTION: FloorMotion = {
  type: 'synthetic_floor',
  peakFloorAccelG: 0.8,
  frequencyHz: 0.75,
  azimuthDeg: 40,
  seed: 42,
  record: null,
};

export function levelOf(key: LevelKey): Level {
  return LEVELS.find((l) => l.key === key)!;
}

export function defaultLevel(_sessionId?: string): LevelKey {
  return DEFAULT_LEVEL;
}

/** The request the demo room's runs were recorded with; otherwise the MuJoCo contract request. */
export function baseRequestFor(sessionId: string): ModuleRunRequest {
  return demoRoomFor(sessionId)?.earthquake.requests.baseline ?? fixtures.runRequestMujoco;
}

/** "Violent shaking, about 0.8 g at floor level. Training scenario, not an earthquake prediction." */
export function trainingNote(level: LevelKey): string {
  const l = levelOf(level);
  return `${l.words} shaking, about ${l.g} g at floor level. Training scenario, not an earthquake prediction.`;
}

/**
 * The run request for a level: the module's scenario (its ground motion drives the
 * physics_shake fallback) plus the MuJoCo floor motion at that level, same seed.
 */
export function buildRunRequest(
  module: SafetyModuleSummary | undefined,
  level: LevelKey,
  sessionId: string,
  base: ModuleRunRequest = baseRequestFor(sessionId),
): ModuleRunRequest {
  const l = levelOf(level);
  // The demo room is recorded at every stop (#155): send that recording's request exactly,
  // so offline and the backend's cache both serve it.
  const recorded = demoRoomFor(sessionId)?.earthquake.levelFor(l.scenarioId);
  if (recorded) return { ...recorded.requests.baseline, sessionId, interventions: [] };
  const fromModule = module?.scenarios?.find((s) => s.id === l.scenarioId);
  const baseScenario = base.scenario;
  // A recorded scenario (Violent = the demo room's Strong runs) is sent exactly as recorded.
  if (baseScenario?.id === l.scenarioId) {
    return { apiVersion: 'v1', sessionId, profile: base.profile, scenario: { ...baseScenario }, interventions: [] };
  }
  const scenario: Scenario = {
    ...(fromModule ?? baseScenario ?? { id: l.scenarioId, label: '', durationSec: 5 }),
    id: l.scenarioId,
    label: fromModule?.label ?? `${l.words} training shake`,
    motion: { ...(fromModule?.motion ?? baseScenario?.motion ?? FLOOR_MOTION), peakFloorAccelG: l.g },
  };
  return { apiVersion: 'v1', sessionId, profile: base.profile, scenario, interventions: [] };
}

/** Modules in display order: available first, then beta, then coming soon. */
/** The three checks the app leads with, as equal choices (#202). */
export const LEAD_MODULES = ['earthquake', 'child_safety', 'accessibility'] as const;

export function sortModules(modules: SafetyModuleSummary[]): SafetyModuleSummary[] {
  // #202: Earthquake, Child Safety, Accessibility first (beta or not), then any other open
  // module, then coming soon; otherwise the server's order.
  const lead = LEAD_MODULES as readonly string[];
  const rank = (m: SafetyModuleSummary) => {
    if (m.status === 'coming_soon') return lead.length + 1;
    const i = lead.indexOf(m.id);
    return i >= 0 ? i : lead.length;
  };
  return [...modules].sort((a, b) => rank(a) - rank(b));
}
