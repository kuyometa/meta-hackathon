import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fixtures } from '../api';
import type { ComparisonResult, RoomSession } from '../api/types';
import { assumptionText, nameOfTwin } from '../components/agent/agentCopy';
import { CompareRuns } from '../components/results/CompareRuns';
import type { RootTabScreenProps } from '../navigation/types';
import { minTouchTarget, radius, spacing, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

/** Before / after (spec §5 step 8, #92), testable without navigation. */
export function Compare({
  comparison,
  twin = fixtures.demoRoom,
  onBack,
}: {
  comparison: ComparisonResult;
  twin?: RoomSession;
  onBack?: () => void;
}) {
  const { colors } = useTheme();
  const nameOf = useMemo(() => nameOfTwin(twin), [twin]);
  const assumed = comparison.withInterventions.interventions.map((i) => assumptionText(i, nameOf));
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
        Before and after
      </Text>
      <Text style={[typography.body, { color: colors.textMuted }]}>
        The same shake, run again {assumed.join(' and ')}. This is an assumption, not a
        confirmed fix.
      </Text>
      <CompareRuns comparison={comparison} nameOf={nameOf} />
      {onBack ? (
        <Pressable accessibilityRole="button" onPress={onBack} style={[styles.button, { borderColor: colors.primary }]}>
          <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>Back to recommendations</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

export function CompareScreen({ route, navigation }: RootTabScreenProps<'Compare'>) {
  const { colors } = useTheme();
  const comparison = route.params?.comparison;
  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      {comparison ? (
        <Compare comparison={comparison} onBack={() => navigation.navigate('Agent')} />
      ) : (
        <View style={styles.center}>
          <Text style={[typography.body, { color: colors.textMuted }]}>
            Pick a fix on the recommendations screen to compare.
          </Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  button: { minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
