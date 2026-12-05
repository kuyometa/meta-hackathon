import { StyleSheet, Text, View } from 'react-native';

import type { ComparisonResult } from '../../api/types';
import { spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { VerificationBadge } from '../badges';
import { idName, type NameOf } from './resultCopy';
import { RunResults } from './RunResults';
import { CreditLine } from '../text/Credits';
import { plainDashes } from '../text/plainDashes';

/** Before / after: both runs with their own verification, plus what changed. */
export function CompareRuns({
  comparison,
  nameOf = idName,
}: {
  comparison: ComparisonResult;
  nameOf?: NameOf;
}) {
  const { colors } = useTheme();
  const { diff } = comparison;
  const changes = diff.verificationChanges ?? [];
  const cleared = diff.blockedRoutesBefore.filter((r) => !diff.blockedRoutesAfter.includes(r));
  return (
    <View style={styles.block}>
      <RunResults run={comparison.baseline} nameOf={nameOf} title="Before" showBadges={false} />
      <RunResults run={comparison.withInterventions} nameOf={nameOf} title="After" showBadges={false} />
      <Text style={[typography.headline, { color: colors.text }]} accessibilityRole="header">
        What changed
      </Text>
      {cleared.map((r) => (
        <Text key={r} style={[typography.body, { color: colors.text }]}>
          {nameOf(r)} stays clear in this scenario.
        </Text>
      ))}
      <Text style={[typography.body, { color: colors.text }]}>
        {diff.removedEvents.length} event(s) no longer happen, {diff.addedEvents.length} new.
      </Text>
      {changes.map((c) => (
        <View key={c.objectId} style={styles.change}>
          <Text style={[typography.body, { color: colors.text }]}>{nameOf(c.objectId)}:</Text>
          <VerificationBadge status={c.before} />
          <Text style={{ color: colors.textMuted }} accessibilityLabel="changed to">
            →
          </Text>
          <VerificationBadge status={c.after} />
        </View>
      ))}
      {comparison.assumptions.map((a) => (
        <Text key={a} style={[typography.caption, { color: colors.textMuted }]}>
          Assumption: {plainDashes(a)}
        </Text>
      ))}
      <CreditLine />
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.md },
  change: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs },
});
