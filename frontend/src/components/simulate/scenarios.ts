// Simulate logic (#91). Pure, so it is tested without UI.
// Levels are training shakes labelled by intensity (MMI) and peak floor acceleration,
// never magnitudes (spec §5), and never a prediction (spec §2).

import { isDemoSession } from '../../api/demo';
import { demoV2 } from '../../api/demoV2';
import { fixtures } from '../../api/fixtures';
import type { ModuleRunRequest, Scenario, SafetyModuleSummary } from '../../api/types';

export type LevelKey = 'mmi5' | 'mmi6' | 'mmi7' | 'mmi8' | 'mmi9';

export interface Level {
  key: LevelKey;
  /** Modified Mercalli intensity, as a Roman numeral. */
  roman: string;
  words: string;
  /** Peak floor acceleration of the synthetic sine, in g. */
  g: number;
  /** Sine amplitude (1.5 Hz): g · 9.81 / (2π · 1.5)². */
  amplitudeM: number;
  scenarioId: string;
}

/**
 * The slider's five stops (#155, #153): Modified Mercalli intensity V to IX (Wald et al.
 * 1999 / USGS ShakeMap), each a recorded training shake for the demo room. VIII is the
 * demo room's existing Strong recording (#152), so it keeps that scenario id.
 */
export const LEVELS: Level[] = [
  { key: 'mmi5', roman: 'V', words: 'Moderate', g: 0.06, amplitudeM: 0.0066, scenarioId: 'shake_training_mmi5_v1' },
  { key: 'mmi6', roman: 'VI', words: 'Strong', g: 0.13, amplitudeM: 0.0144, scenarioId: 'shake_training_mmi6_v1' },
  { key: 'mmi7', roman: 'VII', words: 'Very strong', g: 0.25, amplitudeM: 0.0276, scenarioId: 'shake_training_mmi7_v1' },
  { key: 'mmi8', roman: 'VIII', words: 'Severe', g: 0.36, amplitudeM: 0.04, scenarioId: 'shake_training_strong_v1' },
  { key: 'mmi9', roman: 'IX', words: 'Violent', g: 0.8, amplitudeM: 0.0884, scenarioId: 'shake_training_mmi9_v1' },
];

export const DEFAULT_LEVEL: LevelKey = 'mmi8';

export function levelOf(key: LevelKey): Level {
  return LEVELS.find((l) => l.key === key)!;
}

/** Every room starts at VIII (#155). */
export function defaultLevel(_sessionId?: string): LevelKey {
  return DEFAULT_LEVEL;
}

/** The request the demo room's runs were recorded with; otherwise the MuJoCo contract request. */
export function baseRequestFor(sessionId: string): ModuleRunRequest {
  return isDemoSession(sessionId) ? demoV2.requests.baseline : fixtures.runRequestMujoco;
}

/** "Intensity VII · Very strong shaking (about 0.25 g at floor level). Training scenario, not an earthquake prediction." */
export function trainingNote(level: LevelKey): string {
  const l = levelOf(level);
  return `Intensity ${l.roman} · ${l.words} shaking (about ${l.g} g at floor level). Training scenario, not an earthquake prediction.`;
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
  const fromModule = module?.scenarios?.find((s) => s.id === l.scenarioId);
  const baseScenario = base.scenario;
  const same = fromModule ?? (baseScenario?.id === l.scenarioId ? baseScenario : undefined);
  const scenario: Scenario = {
    ...(fromModule ?? baseScenario ?? { id: l.scenarioId, label: '', durationSec: 5 }),
    id: l.scenarioId,
    // A recorded scenario keeps its own label, so its request matches the recording exactly.
    label: same?.label ?? `Intensity ${l.roman} training shake`,
  };
  const ground = fromModule?.groundMotion ?? baseScenario?.groundMotion;
  if (ground) scenario.groundMotion = { ...ground, amplitudeM: l.amplitudeM };
  if (baseScenario?.motion) scenario.motion = { ...baseScenario.motion, peakFloorAccelG: l.g };
  return { apiVersion: 'v1', sessionId, profile: base.profile, scenario, interventions: [] };
}

/** Modules in display order: available first, then beta, then coming soon. */
export function sortModules(modules: SafetyModuleSummary[]): SafetyModuleSummary[] {
  const rank = { available: 0, beta: 1, coming_soon: 2 } as const;
  return [...modules].sort((a, b) => rank[a.status] - rank[b.status]);
}
