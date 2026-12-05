// Wording for run results (#60). Uncertain outcomes say "observed in this scenario"
// (spec §10: the verifier can only lower confidence, never raise it).

import type {
  EventType,
  ModuleRunResult,
  RunEvent,
  Verification,
  VerificationStatus,
} from '../../api/types';

const VERB: Record<EventType, string> = {
  wobble: 'wobbled',
  slide: 'slid',
  tip: 'tipped over',
  fall: 'fell',
  path_obstructed: 'blocked the path',
  collide: 'hit another object',
  on_bed: 'landed on the bed',
};

export type NameOf = (id: string) => string;

export const idName: NameOf = (id) => id;

export function eventSentence(e: RunEvent, nameOf: NameOf, status?: VerificationStatus): string {
  const who = nameOf(e.objectId);
  let what = VERB[e.event] ?? e.event.replace(/_/g, ' ');
  if (e.event === 'path_obstructed' && e.targetId) what = `blocked ${nameOf(e.targetId)}`;
  if (e.event === 'collide' && e.targetId) what = `hit ${nameOf(e.targetId)}`;
  const base = `${who} ${what} at ${e.timeSec.toFixed(1)} s`;
  return status === 'uncertain' ? `${base}, observed in this scenario` : base;
}

/** Sentence for a verified object that has no event (e.g. it stayed upright). */
export function outcomeSentence(v: Verification, nameOf: NameOf): string {
  const who = nameOf(v.objectId);
  const what = v.engine === 'tip' ? 'tipped over' : 'stayed upright';
  return v.status === 'uncertain'
    ? `${who} ${what}, observed in this scenario`
    : `${who} ${what}`;
}

export function verificationFor(
  run: ModuleRunResult,
  objectId: string,
): Verification | undefined {
  return run.verification?.find((v) => v.objectId === objectId);
}

/** Verified objects that have no event in this run. */
export function quietVerifications(run: ModuleRunResult): Verification[] {
  const withEvents = new Set(run.events.map((e) => e.objectId));
  return (run.verification ?? []).filter((v) => !withEvents.has(v.objectId));
}
