// Labels and tones for the provenance badges (#60, spec P0 #14). Pure, so the wording is
// tested once and every screen says the same thing. Colour is never the only signal:
// each badge carries a glyph and a text label (tokens.ts rule).

import type {
  AgentSource,
  Engine,
  PipelineSource,
  Verification,
  VerificationStatus,
} from '../../api/types';

export type BadgeTone = 'ok' | 'caution' | 'neutral' | 'info';

export interface BadgeCopy {
  glyph: string;
  label: string;
  tone: BadgeTone;
  /** Screen-reader text; fuller than the visible label. */
  a11y: string;
}

const VERIFICATION: Record<VerificationStatus, BadgeCopy> = {
  agree: {
    glyph: '✓',
    label: 'Verified',
    tone: 'ok',
    a11y: 'Verified: the independent check agrees with the simulation',
  },
  uncertain: {
    glyph: '?',
    label: 'Uncertain',
    tone: 'caution',
    a11y: 'Uncertain: the result depends on an estimated input',
  },
  not_checked: {
    glyph: '○',
    label: 'Not checked',
    tone: 'neutral',
    a11y: 'Not checked by the independent verifier',
  },
};

export function verificationCopy(status: VerificationStatus): BadgeCopy {
  return VERIFICATION[status];
}

const ENGINE_LABEL: Record<Engine, string> = {
  physics_mujoco: 'MuJoCo',
  physics_shake: 'Simplified fallback',
  static_rules: 'Rule check',
  reach_and_path: 'Reach & path',
  smoke_visibility: 'Smoke visibility',
  water_level: 'Water level',
};

export function engineCopy(engine: Engine): BadgeCopy {
  const fallback = engine === 'physics_shake';
  return {
    glyph: fallback ? '≈' : '⚙',
    label: ENGINE_LABEL[engine] ?? engine,
    tone: fallback ? 'caution' : 'info',
    a11y: fallback
      ? 'Engine: simplified fallback, not the full physics simulation'
      : `Engine: ${ENGINE_LABEL[engine] ?? engine}`,
  };
}

/** Every source label in the contracts (spec §9): model data, runs, agent, model runs. */
export type AnySource =
  | PipelineSource
  | 'engine'
  | 'cached_run'
  | 'deterministic_demo'
  | AgentSource
  | 'mock';

const SOURCE: Record<AnySource, Omit<BadgeCopy, 'a11y'>> = {
  live: { glyph: '●', label: 'Live', tone: 'ok' },
  engine: { glyph: '●', label: 'Live run', tone: 'ok' },
  muse_glimmer: { glyph: '●', label: 'Muse Glimmer', tone: 'ok' },
  cached: { glyph: '◐', label: 'Saved result', tone: 'info' },
  cached_run: { glyph: '◐', label: 'Saved run', tone: 'info' },
  demo: { glyph: '◇', label: 'Recorded', tone: 'neutral' },
  deterministic_demo: { glyph: '◇', label: 'Recorded run', tone: 'neutral' },
  mock: { glyph: '◇', label: 'Mock', tone: 'neutral' },
  fallback: { glyph: '↺', label: 'Fallback', tone: 'caution' },
  rule_fallback: { glyph: '↺', label: 'Rule fallback', tone: 'caution' },
};

export function sourceCopy(source: AnySource): BadgeCopy {
  const c = SOURCE[source] ?? { glyph: '?', label: String(source), tone: 'neutral' as const };
  return { ...c, a11y: `Source: ${c.label}` };
}

/**
 * "Which input matters" for a verification (#60). Uses the verifier's own note when it
 * has one, otherwise derives the text from the mass sensitivity. Null when nothing
 * needs saying (agree + stable).
 */
export function dependsOnText(v: Verification): string | null {
  if (v.note) return v.note;
  switch (v.massSensitivity) {
    case 'flips_at_-20%':
      return 'Depends on the mass estimate: a 20% lighter object gives a different result.';
    case 'flips_at_+20%':
      return 'Depends on the mass estimate: a 20% heavier object gives a different result.';
    case 'flips_both':
      return 'Depends strongly on the mass estimate: ±20% changes the result.';
    case 'not_run':
      return v.status === 'agree' ? null : 'The mass sensitivity check did not run.';
    default:
      return v.status === 'uncertain'
        ? 'The simulation and the independent check disagree.'
        : null;
  }
}
