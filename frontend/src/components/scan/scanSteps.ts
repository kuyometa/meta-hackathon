// Scan progress (#110): the reconstruction job's stage → the steps the user sees.
// Pure, so it is tested without UI.

import { ApiError } from '../../api/errors';
import type { PipelineSource, ReconstructionJob } from '../../api/types';

export type StepKey = 'detect' | 'meshes' | 'scale';
export type StepState = 'waiting' | 'active' | 'done';

export const STEPS: { key: StepKey; label: string }[] = [
  { key: 'detect', label: 'Detecting objects (SAM 3.1)' },
  { key: 'meshes', label: 'Building 3D models (SAM 3D)' },
  { key: 'scale', label: 'Making it life-size' },
];

export const PRIVACY_LINE =
  'Your photo stays in the server’s memory for this session only. It is sent to fal.ai ' +
  'for detection and 3D models and is never stored; only the 3D results are cached.';

export interface StepView {
  key: StepKey;
  label: string;
  state: StepState;
  source: PipelineSource | null;
}

/** Detection is done once analyzeRoom returned; the job's stage drives the rest. */
export function stepViews(
  analysisSource: PipelineSource | null,
  job: ReconstructionJob | null,
): StepView[] {
  const stage = job?.stage ?? (analysisSource ? 'queued' : null);
  const order: Record<StepKey, number> = { detect: 0, meshes: 1, scale: 2 };
  const active =
    stage === null || stage === 'detecting'
      ? 0
      : stage === 'queued' || stage === 'reconstructing'
        ? 1
        : stage === 'placing'
          ? 2
          : 3; // done
  return STEPS.map((s) => {
    const i = order[s.key];
    const state: StepState = i < active ? 'done' : i === active ? 'active' : 'waiting';
    const source = s.key === 'detect' ? analysisSource : state === 'waiting' ? null : (job?.source ?? null);
    return { ...s, state, source };
  });
}

export type ScanErrorKind = 'no_photo' | 'offline' | 'other';

/** 422 = no photo in memory (offer the demo room); network / timeout = retry or offline demo. */
export function scanErrorKind(e: unknown): ScanErrorKind {
  if (e instanceof ApiError) {
    if (e.status === 422) return 'no_photo';
    if (e.code === 'network_error' || e.code === 'timeout' || e.retryable) return 'offline';
    return 'other';
  }
  return 'offline';
}

export function scanErrorText(kind: ScanErrorKind, e: unknown): string {
  if (kind === 'no_photo') {
    return 'The photo is no longer in the server’s memory (for example after a restart). You can continue with the demo room.';
  }
  if (kind === 'offline') return 'Cannot reach the SafeTwin server right now.';
  return e instanceof Error ? e.message : String(e);
}
