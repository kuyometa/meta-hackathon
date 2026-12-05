import { StyleSheet, Text } from 'react-native';

import type { AgentSource } from '../../api/types';
import { spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

// The human's decision (#141, recorded by the leader on #144): no "Cached" or "Demo"
// labels in the app. Instead, one quiet credit line on the result screens, and an honest
// "Rule-based" note whenever agent text is not from Muse Glimmer.

export const creditsCopy = {
  credit: 'Muse Glimmer · SAM 3D · MuJoCo',
  creditA11y: 'Built with Muse Glimmer, SAM 3D and MuJoCo',
  ruleBased: 'Rule-based',
  ruleBasedA11y: 'Rule-based advice, not from Muse Glimmer',
};

/** True when agent text did not come from Muse Glimmer (rule fallback or demo rules). */
export function isRuleBased(source: AgentSource): boolean {
  return source !== 'muse_glimmer';
}

/** Caption-size, muted, no badge styling. On Simulate results, Compare and Agent. */
export function CreditLine() {
  const { colors } = useTheme();
  return (
    <Text
      accessibilityLabel={creditsCopy.creditA11y}
      style={[typography.caption, styles.credit, { color: colors.textMuted }]}
      testID="credit-line"
    >
      {creditsCopy.credit}
    </Text>
  );
}

/** A small muted note next to agent text that is not from Glimmer; nothing otherwise. */
export function RuleBasedNote({ source }: { source: AgentSource }) {
  const { colors } = useTheme();
  if (!isRuleBased(source)) return null;
  return (
    <Text
      accessibilityLabel={creditsCopy.ruleBasedA11y}
      style={[typography.caption, { color: colors.textMuted }]}
      testID="rule-based"
    >
      {creditsCopy.ruleBased}
    </Text>
  );
}

const styles = StyleSheet.create({
  credit: { marginTop: spacing.xs },
});
