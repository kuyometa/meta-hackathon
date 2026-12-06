import { render, screen } from '@testing-library/react-native';

import type { Verification } from '../../../api/types';
import {
  EngineBadge,
  SourceBadge,
  VerificationBadge,
  dependsOnText,
  engineCopy,
  sourceCopy,
  verificationCopy,
  type AnySource,
} from '..';

const v = (over: Partial<Verification>): Verification => ({
  objectId: 'obj_06',
  engine: 'no_tip',
  analytic: 'no_tip',
  massSensitivity: 'stable',
  status: 'agree',
  ...over,
});

describe('badge copy', () => {
  it('labels every verification status with a glyph and text, not colour alone', () => {
    for (const s of ['agree', 'uncertain', 'not_checked'] as const) {
      const c = verificationCopy(s);
      expect(c.glyph).not.toBe('');
      expect(c.label).not.toBe('');
    }
    expect(verificationCopy('uncertain').tone).toBe('caution');
  });

  it('names the engine: MuJoCo vs simplified fallback', () => {
    expect(engineCopy('physics_mujoco').label).toBe('MuJoCo');
    expect(engineCopy('physics_shake').label).toBe('Simplified fallback');
    expect(engineCopy('physics_shake').tone).toBe('caution');
  });

  it('has a label for every contract source', () => {
    const all: AnySource[] = [
      'live', 'cached', 'demo', 'fallback', 'engine', 'cached_run',
      'deterministic_demo', 'muse_glimmer', 'rule_fallback', 'mock',
    ];
    for (const s of all) expect(sourceCopy(s).label).not.toBe(s === 'mock' ? '' : s);
    expect(sourceCopy('fallback').tone).toBe('caution');
    expect(sourceCopy('cached_run').label).toBe('Saved run');
  });

  it('says which input matters', () => {
    expect(dependsOnText(v({ status: 'agree' }))).toBeNull();
    expect(dependsOnText(v({ note: 'Depends on drawers.', status: 'uncertain' }))).toBe(
      'Depends on drawers.',
    );
    expect(dependsOnText(v({ massSensitivity: 'flips_at_-20%', status: 'uncertain' }))).toMatch(
      /20% lighter/,
    );
    expect(dependsOnText(v({ massSensitivity: 'flips_both', status: 'uncertain' }))).toMatch(
      /±20%/,
    );
    expect(dependsOnText(v({ engine: 'tip', status: 'uncertain' }))).toMatch(/disagree/);
  });
});

describe('badge components', () => {
  it('render their label and an accessible description', async () => {
    await render(
      <>
        <VerificationBadge status="uncertain" />
        <VerificationBadge status="not_checked" />
        <VerificationBadge status="agree" />
        <EngineBadge engine="physics_shake" />
        <SourceBadge source="cached" />
      </>,
    );
    // The human: only a real check shows; "Uncertain" and "Not checked" show no badge.
    expect(screen.queryByText('? Uncertain')).toBeNull();
    expect(screen.queryByText('○ Not checked')).toBeNull();
    expect(screen.getByText('✓ Verified')).toBeOnTheScreen();
    expect(screen.getByText('≈ Simplified fallback')).toBeOnTheScreen();
    expect(screen.getByText('◐ Saved result')).toBeOnTheScreen();
    expect(screen.queryByLabelText(/Uncertain: the result depends on an estimated input/)).toBeNull();
  });
});
