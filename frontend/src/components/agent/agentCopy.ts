// Recommendations logic (#92). Pure, so it is tested without UI.
// Interventions are counterfactual assumptions (contracts README): the wording is always
// "if … were …", never "installed" or "fixed".

import { ApiError } from '../../api/errors';
import type {
  ActionType,
  Intervention,
  InterventionType,
  ModuleRunResult,
  ModelRun,
  RoomSession,
  SafetyAnalysis,
  SourceRef,
  VerificationStatus,
} from '../../api/types';
import type { AnySource } from '../badges';

export type Recommendation = SafetyAnalysis['recommendations'][number];
export type NameOf = (id: string) => string;

export function nameOfTwin(twin: RoomSession): NameOf {
  const names = new Map<string, string>();
  for (const o of twin.objects) names.set(o.id, o.displayName);
  for (const o of twin.openings) names.set(o.id, o.kind === 'door' ? 'the door' : 'the window');
  return (id) => names.get(id) ?? id;
}

/** Recommendation action → the run intervention (README: anchor → anchor_assumed). */
export function interventionFor(rec: Recommendation): Intervention | null {
  if (rec.actionType === 'learn_source') return null;
  const type: InterventionType =
    rec.actionType === 'anchor' ? 'anchor_assumed' : (rec.actionType as Exclude<ActionType, 'anchor' | 'learn_source'>);
  return { type, objectId: rec.targetObjectId };
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** "if the bookshelf were anchored" — an assumption, never a claim. */
export function assumptionText(i: Intervention, nameOf: NameOf): string {
  const it = i.objectId ? `the ${lower(nameOf(i.objectId)).replace(/^the /, '')}` : 'the object';
  switch (i.type) {
    case 'anchor_assumed':
      return `if ${it} were anchored`;
    case 'move_object':
      return `if ${it} were moved`;
    case 'lower_heavy_items':
      return `if heavy items on ${it} were lower`;
    case 'keep_exit_clear':
      return 'if the exit were kept clear';
    case 'cover_socket':
      return `if ${it} were covered`;
    case 'guard_edge':
      return `if the edges of ${it} were guarded`;
    case 'remove_trip_hazard':
      return `if ${it} were removed`;
  }
}

const RANK: Record<VerificationStatus, number> = { not_checked: 0, uncertain: 1, agree: 2 };

/**
 * The verification shown for an object: the lowest of what the run's verifier said and
 * what the agent copied (README: agents must not upgrade it). Missing → not_checked.
 */
export function verificationOf(
  objectId: string | null,
  run: ModuleRunResult | null,
  analysis: SafetyAnalysis,
): VerificationStatus {
  if (!objectId) return 'not_checked';
  const fromRun = run?.verification?.find((v) => v.objectId === objectId)?.status;
  const fromAgent = analysis.observations.find((o) => o.objectId === objectId)?.verification;
  const all = [fromRun, fromAgent].filter((s): s is VerificationStatus => !!s);
  if (all.length === 0) return 'not_checked';
  return all.reduce((a, b) => (RANK[b] < RANK[a] ? b : a));
}

export function resolveSources(rec: Recommendation, analysis: SafetyAnalysis): SourceRef[] {
  return rec.sourceRefs
    .map((id) => analysis.sources.find((s) => s.id === id))
    .filter((s): s is SourceRef => !!s);
}

/** Badges for an agent result: who produced it, plus how (cached / mock / degraded). */
export function agentBadges(source: SafetyAnalysis['source'], run: ModelRun): AnySource[] {
  const out: AnySource[] = [source];
  if (run.status === 'cached') out.push('cached');
  else if (run.status === 'mock' && source !== 'demo') out.push('mock');
  else if (run.status === 'degraded' && source !== 'rule_fallback') out.push('fallback');
  return out;
}

/** User-facing text for a failed compare / analysis call. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'demo_run_unavailable') {
      // The mock and the backend say what *is* recorded; keep their words.
      return `There is no recorded run in demo mode for this. ${e.message}`;
    }
    return e.retryable ? `${e.message} Please try again.` : e.message;
  }
  return e instanceof Error ? e.message : String(e);
}
