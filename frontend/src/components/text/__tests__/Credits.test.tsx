import { render, screen } from '@testing-library/react-native';

import { CreditLine, RuleBasedNote, creditsCopy, isRuleBased } from '../Credits';

describe('credit line and Rule-based note (#141)', () => {
  it('shows the quiet credit line', async () => {
    await render(<CreditLine />);
    expect(screen.getByText('Muse Glimmer · SAM 3D · MuJoCo')).toBeOnTheScreen();
    expect(screen.getByLabelText(creditsCopy.creditA11y)).toBeOnTheScreen();
  });

  it('marks rule-fallback and demo agent text as Rule-based', async () => {
    expect(isRuleBased('rule_fallback')).toBe(true);
    expect(isRuleBased('demo')).toBe(true);
    await render(<RuleBasedNote source="rule_fallback" />);
    expect(screen.getByText('Rule-based')).toBeOnTheScreen();
  });

  it('shows nothing for Muse Glimmer text', async () => {
    expect(isRuleBased('muse_glimmer')).toBe(false);
    await render(<RuleBasedNote source="muse_glimmer" />);
    expect(screen.queryByText('Rule-based')).toBeNull();
  });
});
