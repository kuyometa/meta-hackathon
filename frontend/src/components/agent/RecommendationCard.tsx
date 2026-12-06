import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import type { SafetyAnalysis, Verification, VerificationStatus } from '../../api/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { VerificationBadge, dependsOnText } from '../badges';
import {
  assumptionText,
  interventionFor,
  resolveSources,
  type NameOf,
  type Recommendation,
} from './agentCopy';
import { plainDashes, sourceLine, uncertaintyText } from '../text/plainDashes';

/** The level tag before each idea (#190): "HIGH · Anchor the bookshelf to the wall". */
const PRIORITY: Record<Recommendation['priority'], string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export function RecommendationCard({
  rec,
  analysis,
  verification,
  detail,
  nameOf,
  busy,
  error,
  onTryFix,
  done = false,
  onToggleDone,
}: {
  rec: Recommendation;
  analysis: SafetyAnalysis;
  verification: VerificationStatus;
  /** The run's verifier entry for the target, for the "depends on" text. */
  detail?: Verification;
  nameOf: NameOf;
  busy: boolean;
  error: string | null;
  onTryFix?: () => void;
  /** Marked as done by the user (#119): a claim of theirs, never of the app. */
  done?: boolean;
  onToggleDone?: (done: boolean) => void;
}) {
  const { colors } = useTheme();
  const intervention = interventionFor(rec);
  const effect = intervention && onTryFix ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`See the effect: compare ${assumptionText(intervention, nameOf)}`}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onTryFix}
      style={({ pressed }) => [styles.small, { borderColor: colors.primary, opacity: stateOpacity(pressed, busy) }]}
    >
      <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>
        {busy ? 'Comparing…' : 'See the effect'}
      </Text>
    </Pressable>
  ) : null;

  if (done) {
    return (
      <View
        testID={`rec-${rec.id}`}
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      >
        <View style={styles.doneRow}>
          <Text style={[typography.body, styles.grow, { color: colors.text, fontWeight: '600' }]}>✓ {plainDashes(rec.title)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Undo: ${rec.title} is not done`}
            onPress={() => onToggleDone?.(false)}
            style={[styles.small, { borderColor: colors.border }]}
          >
            <Text style={[typography.body, { color: colors.text, fontWeight: '600' }]}>Undo</Text>
          </Pressable>
        </View>
        <Text style={[typography.caption, { color: colors.textMuted }]}>{doneCopy.mine}</Text>
        {effect}
        {error ? (
          <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
            {error}
          </Text>
        ) : null}
      </View>
    );
  }

  const sources = resolveSources(rec, analysis);
  const depends = verification !== 'agree' && detail ? dependsOnText(detail) : null;
  const uncertainty = uncertaintyText(rec.uncertainty);
  return (
    <View
      testID={`rec-${rec.id}`}
      style={[styles.card, styles.idea, { borderTopColor: colors.rule }]}
    >
      <View style={styles.head}>
        <Text
          style={[
            typography.overline,
            styles.tag,
            { color: rec.priority === 'high' ? colors.riskHigh : rec.priority === 'medium' ? colors.riskMedium : colors.textMuted },
          ]}
        >
          {PRIORITY[rec.priority]} ·
        </Text>
        <Text style={[typography.headline, styles.grow, { color: colors.text }]}>{plainDashes(rec.title)}</Text>
      </View>
      <Text style={[typography.body, { color: colors.textMuted }]}>{plainDashes(rec.why)}</Text>
      <View style={styles.row}>
        <VerificationBadge status={verification} />
      </View>
      {depends ? <Text style={[typography.caption, { color: colors.textMuted }]}>{plainDashes(depends)}</Text> : null}
      {uncertainty ? (
        <Text style={[typography.caption, { color: colors.textMuted }]}>
          <Text style={{ fontWeight: '600' }}>Uncertainty: </Text>
          {uncertainty}
        </Text>
      ) : null}
      {sources.map((s) =>
        s.url ? (
          <Pressable
            key={s.id}
            accessibilityRole="link"
            accessibilityLabel={`Source: ${sourceLine(s.title, s.publisher)}`}
            onPress={() => Linking.openURL(s.url!)}
            style={styles.link}
          >
            <Text style={[typography.caption, { color: colors.primary, textDecorationLine: 'underline' }]}>
              {sourceLine(s.title, s.publisher)}
            </Text>
          </Pressable>
        ) : (
          <Text key={s.id} style={[typography.caption, { color: colors.textMuted }]}>
            Source: {sourceLine(s.title, s.publisher)}
          </Text>
        ),
      )}
      {intervention && onTryFix ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Try this fix: compare ${assumptionText(intervention, nameOf)}`}
            accessibilityState={{ busy, disabled: busy }}
            disabled={busy}
            onPress={onTryFix}
            style={({ pressed }) => [styles.button, { backgroundColor: colors.primary, opacity: stateOpacity(pressed, busy) }]}
          >
            <Text style={[typography.body, { color: colors.onPrimary, fontWeight: '600' }]}>
              {busy ? 'Comparing…' : 'Try this fix'}
            </Text>
          </Pressable>
          <Text style={[typography.caption, { color: colors.textMuted }]}>
            Runs the same shake again {assumptionText(intervention, nameOf)}.
          </Text>
        </>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
          {error}
        </Text>
      ) : null}
      {onToggleDone ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`Mark as done: ${rec.title}`}
          accessibilityState={{ checked: false }}
          onPress={() => onToggleDone(true)}
          style={styles.check}
        >
          <View style={[styles.box, { borderColor: colors.text }]} />
          <Text style={[typography.body, { color: colors.text }]}>Mark as done</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export const doneCopy = {
  mine: 'Marked as done by you. The app has not checked this; the simulation results above stay as they were.',
};

const styles = StyleSheet.create({
  idea: { borderWidth: 0, borderTopWidth: 2, paddingHorizontal: 0 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs },
  tag: { fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  link: { minHeight: minTouchTarget, justifyContent: 'center' },
  grow: { flexGrow: 1, flexShrink: 1 },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  small: {
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: { minHeight: minTouchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  box: { width: 22, height: 22, borderWidth: 2, borderRadius: radius.sm },
  button: {
    marginTop: spacing.sm,
    minHeight: minTouchTarget,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
