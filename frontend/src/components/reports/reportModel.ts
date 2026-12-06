// Reports (#111): the session store → what the report shows. Pure, tested without UI.

import { bundledTwin } from '../../api/demo';
import type {
  ComparisonResult,
  ModuleRunResult,
  RoomSession,
  SafetyAnalysis,
  Severity,
  VerificationStatus,
} from '../../api/types';
import { agentBadges, assumptionText, nameOfTwin, verificationOf } from '../agent/agentCopy';
import type { AnySource } from '../badges';
import { engineCopy } from '../badges/badgeCopy';
import { isRuleBased } from '../text/Credits';
import { eventSentence, type NameOf } from '../results/resultCopy';

export const reportCopy = {
  title: 'Report',
  empty: 'Run a simulation first',
  emptyHint: 'The report lists what the simulation found, the fixes you tried and where each result came from.',
  toSimulate: 'Go to Simulate',
  training: 'A training scenario, not a prediction of a real earthquake.',
  noFixes: 'No fixes tried yet. On the Agent tab, pick “Try this fix”.',
  noHazards: 'Nothing happened in this scenario.',
  progressNote: 'Marked by you. The hazards above are the simulation’s results and do not change.',
};

const SIZE_SOURCE: Record<RoomSession['room']['dimensionsM']['source'], string> = {
  model_estimate: 'estimated automatically',
  user_estimate: 'your estimate',
  user_confirmed: 'confirmed by you',
  demo: 'recorded values',
};

export interface RoomSummary {
  name: string;
  objectCount: number;
  sizeText: string;
  door: string;
}

export function roomSummary(twin: RoomSession): RoomSummary {
  const d = twin.room.dimensionsM;
  const doors = twin.openings.filter((o) => o.kind === 'door');
  const placed = doors.filter((o) => o.id.startsWith('door_user_')).length;
  const door =
    doors.length === 0
      ? 'No door marked'
      : placed === doors.length
        ? 'Door placed by you'
        : placed > 0
          ? 'Doors found in the photo and placed by you'
          : 'Door found in the photo';
  return {
    name: twin.room.name,
    objectCount: twin.objects.length,
    sizeText: `${d.width.toFixed(1)} × ${d.length.toFixed(1)} × ${d.height.toFixed(1)} m, ${SIZE_SOURCE[d.source] ?? d.source}`,
    door,
  };
}

export interface HazardLine {
  key: string;
  severity: Severity;
  text: string;
  verification: VerificationStatus;
}

const ORDER: Severity[] = ['high', 'medium', 'low'];

/** The run's verifier, lowered (never raised) by what the agent copied. */
function statusOf(run: ModuleRunResult, analysis: SafetyAnalysis | null, objectId: string): VerificationStatus {
  if (analysis) return verificationOf(objectId, run, analysis);
  return run.verification?.find((v) => v.objectId === objectId)?.status ?? 'not_checked';
}

/** Events and rule findings, high → low; each carries the run's verification (never upgraded). */
export function hazardGroups(
  run: ModuleRunResult,
  analysis: SafetyAnalysis | null,
  nameOf: NameOf,
): { severity: Severity; items: HazardLine[] }[] {
  const lines: HazardLine[] = [];
  run.events.forEach((e, i) => {
    const v = statusOf(run, analysis, e.objectId);
    lines.push({ key: `e${i}`, severity: e.severity, text: eventSentence(e, nameOf, v), verification: v });
  });
  run.findings.forEach((f, i) => {
    lines.push({
      key: `f${i}`,
      severity: f.severity,
      text: `${nameOf(f.objectId)}: ${f.detail}`,
      verification: statusOf(run, analysis, f.objectId),
    });
  });
  return ORDER.map((severity) => ({ severity, items: lines.filter((l) => l.severity === severity) })).filter(
    (g) => g.items.length > 0,
  );
}

export interface FixLine {
  key: string;
  assumption: string;
  /** "The door: blocked → clear" per exit that changed. */
  exits: string[];
  removed: string[];
  added: string[];
  engine: ModuleRunResult['engine'];
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function fixLines(compares: ComparisonResult[], nameOf: NameOf): FixLine[] {
  return compares.map((c) => {
    const before = new Set(c.diff.blockedRoutesBefore);
    const after = new Set(c.diff.blockedRoutesAfter);
    const exits = [
      ...[...before].filter((r) => !after.has(r)).map((r) => `${cap(nameOf(r))}: blocked → clear`),
      ...[...after].filter((r) => !before.has(r)).map((r) => `${cap(nameOf(r))}: clear → blocked`),
    ];
    const assumption = c.withInterventions.interventions.map((i) => assumptionText(i, nameOf)).join(' and ');
    return {
      key: JSON.stringify(c.withInterventions.interventions),
      assumption: cap(assumption || 'with no change'),
      exits,
      removed: c.diff.removedEvents.map((e) => eventSentence(e, nameOf)),
      added: c.diff.addedEvents.map((e) => eventSentence(e, nameOf)),
      engine: c.withInterventions.engine,
    };
  });
}

export interface SourceLine {
  key: string;
  label: string;
  badges: AnySource[];
  engine?: ModuleRunResult['engine'];
  /** Agent advice not from Muse Glimmer: shown as "Rule-based" (#141). */
  ruleBased?: boolean;
  note?: string;
}

const DETECTOR: Record<RoomSession['objects'][number]['source'], string> = {
  sam31: 'SAM 3.1',
  sam3: 'SAM 3',
  user: 'added by you',
  demo: 'recorded values',
};

/** "SAM 3 (8), added by you (1)": the detector named from each object's own `source`. */
export function detectorText(twin: RoomSession): string {
  const counts = new Map<string, number>();
  for (const o of twin.objects) {
    const k = DETECTOR[o.source] ?? o.source;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  if (counts.size === 0) return 'none';
  if (counts.size === 1) return [...counts.keys()][0];
  return [...counts].map(([k, n]) => `${k} (${n})`).join(', ');
}

/** Every model and engine behind the report, each with its own label. */
export function dataSources(
  twin: RoomSession,
  run: ModuleRunResult,
  analysis: SafetyAnalysis | null,
): SourceLine[] {
  const meshes = twin.objects.filter((o) => o.asset.kind === 'sam3d' || o.asset.kind === 'glb').length;
  const pipeline: AnySource = twin.provenance.pipelineSource === 'user' ? 'demo' : twin.provenance.pipelineSource;
  return [
    { key: 'detect', label: `Objects: ${detectorText(twin)}`, badges: [pipeline] },
    {
      key: 'meshes',
      label: meshes > 0 ? `3D models: SAM 3D (${meshes} of ${twin.objects.length})` : '3D models: simple boxes (no SAM 3D meshes)',
      badges: meshes > 0 ? [pipeline] : ['fallback'],
    },
    { key: 'engine', label: `Physics: ${engineCopy(run.engine).label}`, badges: [run.source], engine: run.engine },
    analysis
      ? {
          key: 'agent',
          label: 'Advice',
          badges: agentBadges(analysis.source, analysis.modelRun),
          ruleBased: isRuleBased(analysis.source),
        }
      : { key: 'agent', label: 'Advice', badges: [], note: 'Not asked yet (Agent tab).' },
  ];
}

export interface Progress {
  text: string;
  items: { id: string; title: string; done: boolean }[];
}

/** "Your progress: 2 of 3 done" from the user's own marks (#119); null without advice. */
export function progress(analysis: SafetyAnalysis | null, done: string[]): Progress | null {
  if (!analysis || analysis.recommendations.length === 0) return null;
  const items = analysis.recommendations.map((r) => ({ id: r.id, title: r.title, done: done.includes(r.id) }));
  const n = items.filter((i) => i.done).length;
  return { text: `Your progress: ${n} of ${items.length} done`, items };
}

/** The twin to report on: the stored one, else that session's bundled room. */
export function twinFor(stored: RoomSession | null, sessionId: string | undefined): RoomSession {
  if (stored && (!sessionId || stored.sessionId === sessionId)) return stored;
  return bundledTwin(sessionId);
}

export { nameOfTwin };
