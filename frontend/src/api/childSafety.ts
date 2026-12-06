// Child Safety (beta) on the demo room (#165, #168): the static_rules engine's recorded
// result for a 3-year-old, and rule-based advice for it (labelled demo, "Rule-based").
// Copied from contracts/fixtures/demo-v3 by `npm run sync:fixtures`.

import requestBaseline from '../../assets/demo/child-safety/child_safety.run-request.baseline.json';
import requestFixed from '../../assets/demo/child-safety/child_safety.run-request.fixed.json';
import runBaseline from '../../assets/demo/child-safety/child_safety.run.baseline.json';
import runFixed from '../../assets/demo/child-safety/child_safety.run.fixed.json';
import lobbyRequestBaseline from '../../assets/demo/demo-lobby/child_safety.run-request.baseline.json';
import lobbyRequestFixed from '../../assets/demo/demo-lobby/child_safety.run-request.fixed.json';
import lobbyRunBaseline from '../../assets/demo/demo-lobby/child_safety.run.baseline.json';
import lobbyRunFixed from '../../assets/demo/demo-lobby/child_safety.run.fixed.json';
import type { Intervention, ModuleRunRequest, ModuleRunResult, SafetyAnalysis } from './types';

export const CHILD_SAFETY = 'child_safety';
export const CHILD_AGE_YEARS = 3;
/** The ages the app offers: 1 to 6 (the leader, #174), within modules.json's 0 to 12. */
export const CHILD_AGE_MIN = 1;
export const CHILD_AGE_MAX = 6;

/** The request for a room check: no scenario, a 3-year-old. */
export function childSafetyRequest(
  sessionId: string,
  interventions: Intervention[] = [],
  childAgeYears: number = CHILD_AGE_YEARS,
): ModuleRunRequest {
  return { apiVersion: 'v1', sessionId, profile: { childAgeYears }, interventions };
}

export const childSafety = {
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

/** Rule-based advice for the demo room's Child Safety check (never shown as Glimmer). */
export const childSafetyAdvice = {
  apiVersion: 'v1',
  moduleId: CHILD_SAFETY,
  runId: runBaseline.runId,
  source: 'demo',
  headline: 'Anchor the bookshelf and keep climbable things away from the window',
  observations: runBaseline.findings.map((f) => ({
    objectId: f.objectId,
    text: f.detail,
    basis: 'rule_check',
    confidence: f.severity === 'high' ? 'high' : 'medium',
  })),
  recommendations: [
    rec('rec_01', 'Anchor the bookshelf to the wall', 'It is 1.74 m tall and not anchored, so a child pulling on it or climbing it can tip it over.', 'anchor', 'obj_01', 'high', 'Wall type and existing anchoring could not be determined from the photo.'),
    rec('rec_02', 'Take the skateboard down from the bookshelf', 'It sits on top at 1.74 m and can fall if a child pulls on the shelf.', 'move_object', 'obj_10', 'medium', 'Its weight is a typical value, not measured.'),
    rec('rec_03', 'Move the wooden chair away from the window', 'A child can climb on it to reach the window.', 'move_object', 'obj_04', 'medium', 'The window position is taken from the curtain.'),
    rec('rec_04', 'Move the armchair away from the window', 'A child can climb on it to reach the window.', 'move_object', 'obj_05', 'medium', 'The window position is taken from the curtain.'),
  ],
  sources: [],
  followUpQuestion: null,
  disclaimer: 'Prevention awareness tool, not a professional safety or structural assessment.',
  modelRun: { provider: 'fixture', status: 'mock', latencyMs: null },
} as unknown as SafetyAnalysis;

/* The office lobby (#195): contracts/fixtures/demo-lobby, the same check for a 3-year-old. */

export const childSafetyLobby = {
  requests: { baseline: lobbyRequestBaseline as unknown as ModuleRunRequest, fixed: lobbyRequestFixed as unknown as ModuleRunRequest },
  runs: { baseline: lobbyRunBaseline as unknown as ModuleRunResult, fixed: lobbyRunFixed as unknown as ModuleRunResult },
};

/** Rule-based advice for the lobby's Child Safety check (never shown as Glimmer). */
export const childSafetyLobbyAdvice = {
  ...childSafetyAdvice,
  runId: lobbyRunBaseline.runId,
  headline: 'Anchor the phone booth and the two tall plants',
  observations: lobbyRunBaseline.findings.map((f) => ({
    objectId: f.objectId,
    text: f.detail,
    basis: 'rule_check',
    confidence: f.severity === 'high' ? 'high' : 'medium',
  })),
  recommendations: [
    rec('rec_01', 'Anchor the phone booth', 'It is 2.18 m tall and not anchored, so a child pulling on it or climbing it can tip it over.', 'anchor', 'obj_03', 'high', 'How the booth is fixed to the building could not be seen in the photo.'),
    rec('rec_02', 'Anchor the tall potted plant by the booth', 'It is 1.73 m tall and not anchored, so a child pulling on it can tip it over.', 'anchor', 'obj_04', 'high', 'Its weight is an estimate, not measured.'),
    rec('rec_03', 'Anchor the other tall potted plant', 'It is 1.59 m tall and not anchored, so a child pulling on it can tip it over.', 'anchor', 'obj_05', 'high', 'Its weight is an estimate, not measured.'),
  ],
} as unknown as SafetyAnalysis;
