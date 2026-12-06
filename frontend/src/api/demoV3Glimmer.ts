// Muse Glimmer's recorded advice for the demo room (#160, #161), bundled for offline use:
// contracts/fixtures/demo-v3/agent, copied by `npm run sync:fixtures`. Six runs have one
// (the Moderate, Very strong, Severe and Violent baselines, and Violent's two fixes). The
// backend serves the same recordings online; this wraps each one exactly as it does
// (backend/app/agent/runtime.py `envelope`): source muse_glimmer, modelRun cached.

import index from '../../assets/demo/demo-v3/agent/index.json';
import rec_2394e5d05b58 from '../../assets/demo/demo-v3/agent/run_earthquake_mj_2394e5d05b58.analysis.json';
import rec_691427f27668 from '../../assets/demo/demo-v3/agent/run_earthquake_mj_691427f27668.analysis.json';
import rec_6cd5451158ce from '../../assets/demo/demo-v3/agent/run_earthquake_mj_6cd5451158ce.analysis.json';
import rec_467a2d4d31fd from '../../assets/demo/demo-v3/agent/run_earthquake_mj_467a2d4d31fd.analysis.json';
import rec_f856fa22d9ea from '../../assets/demo/demo-v3/agent/run_earthquake_mj_f856fa22d9ea.analysis.json';
import rec_6c0c44c436d4 from '../../assets/demo/demo-v3/agent/run_earthquake_mj_6c0c44c436d4.analysis.json';
import { fixtures } from './fixtures';
import type { SafetyAnalysis } from './types';

type Payload = Pick<SafetyAnalysis, 'headline' | 'observations' | 'recommendations' | 'followUpQuestion'>;
type Recording = { runId: string; moduleId: string; latencyMs?: number | null; payload: Payload };

const recordings = [rec_2394e5d05b58, rec_691427f27668, rec_6cd5451158ce, rec_467a2d4d31fd, rec_f856fa22d9ea, rec_6c0c44c436d4] as unknown as Recording[];

/** Every runId in index.json has its recording bundled (checked in the tests). */
export const recordedRunIds: string[] = index.recordings.map((r) => r.runId);

const DEFAULT_DISCLAIMER = 'Prevention awareness tool, not a professional safety or structural assessment.';

/** Glimmer's recorded analysis of exactly this run, or null when it has none. */
export function recordedAnalysis(runId: string | null | undefined): SafetyAnalysis | null {
  const rec = recordings.find((r) => r.runId === runId);
  if (!rec) return null;
  const used = new Set(rec.payload.recommendations.flatMap((r) => r.sourceRefs));
  const module = fixtures.modules.modules.find((m) => m.id === rec.moduleId);
  return {
    apiVersion: 'v1',
    moduleId: rec.moduleId,
    runId: rec.runId,
    source: 'muse_glimmer',
    headline: rec.payload.headline,
    observations: rec.payload.observations,
    recommendations: rec.payload.recommendations,
    followUpQuestion: rec.payload.followUpQuestion ?? null,
    sources: fixtures.analysis.sources.filter((s) => used.has(s.id)),
    disclaimer: module?.disclaimer ?? DEFAULT_DISCLAIMER,
    modelRun: { provider: 'muse-glimmer', status: 'cached', latencyMs: rec.latencyMs ?? null },
  } as SafetyAnalysis;
}
