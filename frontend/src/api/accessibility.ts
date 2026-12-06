// Accessibility (beta) on the demo room (#175, #178): the reach_and_path engine's recorded
// result for a wheelchair user, and rule-based advice for it (labelled demo, "Rule-based").
// Copied from contracts/fixtures/demo-v3 by `npm run sync:fixtures`.

import requestBaseline from '../../assets/demo/accessibility/accessibility.run-request.baseline.json';
import requestFixed from '../../assets/demo/accessibility/accessibility.run-request.fixed.json';
import runBaseline from '../../assets/demo/accessibility/accessibility.run.baseline.json';
import runFixed from '../../assets/demo/accessibility/accessibility.run.fixed.json';
import lobbyRequestBaseline from '../../assets/demo/demo-lobby/accessibility.run-request.baseline.json';
import lobbyRequestFixed from '../../assets/demo/demo-lobby/accessibility.run-request.fixed.json';
import lobbyRunBaseline from '../../assets/demo/demo-lobby/accessibility.run.baseline.json';
import lobbyRunFixed from '../../assets/demo/demo-lobby/accessibility.run.fixed.json';
import type { Intervention, ModuleRunRequest, ModuleRunResult, SafetyAnalysis } from './types';

export const ACCESSIBILITY = 'accessibility';

/** The request for a room check: no inputs. */
export function accessibilityRequest(sessionId: string, interventions: Intervention[] = []): ModuleRunRequest {
  return { apiVersion: 'v1', sessionId, profile: {}, interventions };
}

export const accessibility = {
  requests: { baseline: requestBaseline as unknown as ModuleRunRequest, fixed: requestFixed as unknown as ModuleRunRequest },
  runs: { baseline: runBaseline as unknown as ModuleRunResult, fixed: runFixed as unknown as ModuleRunResult },
};

const rec = (
  id: string,
  title: string,
  why: string,
  actionType: string,
  targetObjectId: string,
  priority: 'high' | 'medium' | 'low',
  uncertainty: string,
) => ({ id, title, why, actionType, targetObjectId, priority, uncertainty, sourceRefs: [] as string[] });

/** Rule-based advice for the demo room's Accessibility check (never shown as Glimmer). */
export const accessibilityAdvice = {
  apiVersion: 'v1',
  moduleId: ACCESSIBILITY,
  runId: runBaseline.runId,
  source: 'demo',
  headline: 'Clear the space in front of the door and along the desk',
  observations: runBaseline.findings.map((f) => ({
    objectId: f.objectId,
    text: f.detail,
    basis: 'rule_check',
    confidence: f.severity === 'low' ? 'low' : 'medium',
  })),
  recommendations: [
    rec('rec_01', 'Move the desk further from the door', 'Only 1.13 m of floor is clear in front of the door; a wheelchair needs about 1.2 m to come in and turn.', 'move_object', 'obj_03', 'medium', 'Sizes are estimates confirmed in the app, not measured.'),
    rec('rec_02', 'Keep the office chair away from the desk when not in use', 'It fills the space along the desk, so a wheelchair cannot pull up to it.', 'move_object', 'obj_06', 'medium', 'Sizes are estimates confirmed in the app, not measured.'),
    rec('rec_03', 'Keep everyday things on the lower shelves', 'Shelves above about 1.2 m are out of reach from a wheelchair.', 'move_object', 'obj_01', 'low', 'Reach depends on the person.'),
  ],
  sources: [],
  followUpQuestion: null,
  disclaimer: 'Prevention awareness tool, not a professional safety or structural assessment.',
  modelRun: { provider: 'fixture', status: 'mock', latencyMs: null },
} as unknown as SafetyAnalysis;

/* The office lobby (#195): contracts/fixtures/demo-lobby. Its reach and path check found
   nothing, so the baseline and the "fixed" run are the same recorded run. */

export const accessibilityLobby = {
  requests: { baseline: lobbyRequestBaseline as unknown as ModuleRunRequest, fixed: lobbyRequestFixed as unknown as ModuleRunRequest },
  runs: { baseline: lobbyRunBaseline as unknown as ModuleRunResult, fixed: lobbyRunFixed as unknown as ModuleRunResult },
};

/** The lobby's Accessibility advice: nothing to fix (rule-based, never Glimmer). */
export const accessibilityLobbyAdvice = {
  ...accessibilityAdvice,
  runId: lobbyRunBaseline.runId,
  headline: 'No problems found for a wheelchair user',
  observations: [],
  recommendations: [],
} as unknown as SafetyAnalysis;
