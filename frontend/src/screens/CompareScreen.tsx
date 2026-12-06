import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createSafeTwinApi } from '../api';
import { DEMO_SESSION_ID } from '../api/demo';
import type { SafeTwinApi } from '../api/SafeTwinApi';
import type { ComparisonResult, RoomSession } from '../api/types';
import { assumptionText, nameOfTwin } from '../components/agent/agentCopy';
import { Chip } from '../components/confirm/Chip';
import { CompareRuns } from '../components/results/CompareRuns';
import { exitRows } from '../components/results/exitStrip';
import { LazyPlayer } from '../components/simulate/LazyPlayer';
import type { RootTabScreenProps } from '../navigation/types';
import { minTouchTarget, radius, spacing, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { useTwin } from '../state/useTwin';
import { GridBackdrop } from '../components/deck/Deck';

/** Before / after (spec §5 step 8, #92), testable without navigation. */
export function Compare({
  comparison,
  twin: givenTwin,
  api,
  sessionId,
  onBack,
}: {
  comparison: ComparisonResult;
  twin?: RoomSession;
  /** With both, the screen replays before / after in 3D (#91). */
  api?: SafeTwinApi;
  sessionId?: string;
  onBack?: () => void;
}) {
  const { colors } = useTheme();
  // The fix moment (#129): open on the assumed fix, so the same shake replays with the door green.
  const [side, setSide] = useState<'before' | 'after'>('after');
  const twin = useTwin(sessionId ?? DEMO_SESSION_ID, givenTwin);
  const nameOf = useMemo(() => nameOfTwin(twin), [twin]);
  const assumed = comparison.withInterventions.interventions.map((i) => assumptionText(i, nameOf));
  const exits = exitRows(comparison, nameOf);
  const stateColor = (st: 'blocked' | 'clear') => (st === 'blocked' ? colors.riskHigh : colors.safe);
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
        Before and after
      </Text>
      <Text style={[typography.body, { color: colors.textMuted }]}>
        The same shake, run again {assumed.join(' and ')}. This is an assumption, not a
        confirmed fix.
      </Text>
      {exits.length > 0 ? (
        <View style={styles.strip} testID="exit-strip">
          {exits.map((e) => (
            <View
              key={e.id}
              accessible
              accessibilityLabel={`${e.label}: ${e.before} before, ${e.after} with the assumed fix`}
              style={[styles.pill, { borderColor: colors.border, backgroundColor: colors.surface }]}
            >
              <Text style={[typography.body, { color: colors.text, fontWeight: '600' }]}>{e.label}: </Text>
              <Text style={[typography.body, { color: stateColor(e.before), fontWeight: '600' }]}>{e.before}</Text>
              <Text style={[typography.body, { color: colors.textMuted }]}> → </Text>
              <Text style={[typography.body, { color: stateColor(e.after), fontWeight: '600' }]}>{e.after}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {api && sessionId ? (
        <View style={styles.replay}>
          <View style={styles.toggle} accessibilityRole="radiogroup" accessibilityLabel="Replay">
            <Chip label="Before" selected={side === 'before'} onPress={() => setSide('before')} />
            <Chip label="After (assumed fix)" selected={side === 'after'} onPress={() => setSide('after')} />
          </View>
          <LazyPlayer
            api={api}
            sessionId={sessionId}
            run={side === 'before' ? comparison.baseline : comparison.withInterventions}
          />
        </View>
      ) : null}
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
  const api = useMemo(() => createSafeTwinApi(), []);
  const comparison = route.params?.comparison;
  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <GridBackdrop />
      {comparison ? (
        <Compare
          comparison={comparison}
          api={api}
          sessionId={route.params?.sessionId}
          onBack={() => navigation.navigate('Agent')}
        />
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
  replay: { gap: spacing.sm },
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  toggle: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  button: { minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
