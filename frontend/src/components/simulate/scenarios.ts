// Simulate logic (#91). Pure, so it is tested without UI.
// Levels are training shakes labelled by peak floor acceleration in g, never magnitudes
// (spec §5), and never a prediction (spec §2).

import { isDemoSession } from '../../api/demo';
import { demoV2 } from '../../api/demoV2';
import { fixtures } from '../../api/fixtures';
import type { ModuleRunRequest, Scenario, SafetyModuleSummary } from '../../api/types';

export type LevelKey = 'light' | 'moderate' | 'strong';

export const LEVELS: { key: LevelKey; label: string; g: number; scenarioId: string }[] = [
  { key: 'light', label: 'Light', g: 0.2, scenarioId: 'shake_training_light_v1' },
  { key: 'moderate', label: 'Moderate', g: 0.5, scenarioId: 'shake_training_medium_v1' },
  { key: 'strong', label: 'Strong', g: 0.8, scenarioId: 'shake_training_strong_v1' },
];

export const DEFAULT_LEVEL: LevelKey = 'moderate';

/** The demo room's recorded story is the Strong shake (#128); other rooms start at Moderate. */
export function defaultLevel(sessionId: string): LevelKey {
  return isDemoSession(sessionId) ? 'strong' : DEFAULT_LEVEL;
}

/** The request the demo room's runs were recorded with; otherwise the MuJoCo contract request. */
export function baseRequestFor(sessionId: string): ModuleRunRequest {
  return isDemoSession(sessionId) ? demoV2.requests.baseline : fixtures.runRequestMujoco;
}

export function trainingNote(level: LevelKey): string {
  const l = LEVELS.find((x) => x.key === level)!;
  return `Training scenario: ${l.g} g peak floor acceleration. Not an earthquake prediction.`;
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
  const l = LEVELS.find((x) => x.key === level)!;
  const fromModule = module?.scenarios?.find((s) => s.id === l.scenarioId);
  const baseScenario = base.scenario;
  const scenario: Scenario = {
    ...(fromModule ?? baseScenario ?? { id: l.scenarioId, label: `${l.label} training shake`, durationSec: 5 }),
    id: l.scenarioId,
  };
  if (baseScenario?.motion) scenario.motion = { ...baseScenario.motion, peakFloorAccelG: l.g };
  return { apiVersion: 'v1', sessionId, profile: base.profile, scenario, interventions: [] };
}

/** Modules in display order: available first, then beta, then coming soon. */
export function sortModules(modules: SafetyModuleSummary[]): SafetyModuleSummary[] {
  const rank = { available: 0, beta: 1, coming_soon: 2 } as const;
  return [...modules].sort((a, b) => rank[a.status] - rank[b.status]);
}
