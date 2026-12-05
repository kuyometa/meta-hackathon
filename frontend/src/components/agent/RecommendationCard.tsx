import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import type { SafetyAnalysis, Verification, VerificationStatus } from '../../api/types';
import { minTouchTarget, radius, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { VerificationBadge, dependsOnText } from '../badges';
import {
  assumptionText,
  interventionFor,
  resolveSources,
  type NameOf,
  type Recommendation,
} from './agentCopy';

const PRIORITY: Record<Recommendation['priority'], string> = {
  high: 'High priority',
  medium: 'Medium priority',
  low: 'Low priority',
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
}) {
  const { colors } = useTheme();
  const intervention = interventionFor(rec);
  const sources = resolveSources(rec, analysis);
  const depends = verification !== 'agree' && detail ? dependsOnText(detail) : null;
  return (
    <View
      testID={`rec-${rec.id}`}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Text style={[typography.caption, { color: rec.priority === 'high' ? colors.riskHigh : colors.textMuted, fontWeight: '600' }]}>
        {rec.priority === 'high' ? '▲ ' : ''}
        {PRIORITY[rec.priority]}
      </Text>
      <Text style={[typography.headline, { color: colors.text }]}>{rec.title}</Text>
      <Text style={[typography.body, { color: colors.text }]}>
        <Text style={{ fontWeight: '600' }}>Why: </Text>
        {rec.why}
      </Text>
      <View style={styles.row}>
        <VerificationBadge status={verification} />
      </View>
      {depends ? <Text style={[typography.caption, { color: colors.textMuted }]}>{depends}</Text> : null}
      <Text style={[typography.caption, { color: colors.textMuted }]}>
        <Text style={{ fontWeight: '600' }}>Uncertainty: </Text>
        {rec.uncertainty}
      </Text>
      {sources.map((s) =>
        s.url ? (
          <Pressable
            key={s.id}
            accessibilityRole="link"
            accessibilityLabel={`Source: ${s.title}, ${s.publisher}`}
            onPress={() => Linking.openURL(s.url!)}
            style={styles.link}
          >
            <Text style={[typography.caption, { color: colors.primary, textDecorationLine: 'underline' }]}>
              {s.title} ({s.publisher})
            </Text>
          </Pressable>
        ) : (
          <Text key={s.id} style={[typography.caption, { color: colors.textMuted }]}>
            Source: {s.title} ({s.publisher}), link not verified yet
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
            style={[styles.button, { backgroundColor: colors.primary, opacity: busy ? 0.7 : 1 }]}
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
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  link: { minHeight: minTouchTarget, justifyContent: 'center' },
  button: {
    marginTop: spacing.sm,
    minHeight: minTouchTarget,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
