import { useMemo, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { VerificationBadge } from '../components/badges';
import { creditsCopy } from '../components/text/Credits';
import {
  dataSources,
  fixLines,
  hazardGroups,
  nameOfTwin,
  progress,
  reportCopy,
  roomSummary,
  twinFor,
} from '../components/reports/reportModel';
import type { RootTabScreenProps } from '../navigation/types';
import { useSession, type SessionState } from '../state/session';
import { minTouchTarget, radius, spacing, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { plainDashes } from '../components/text/plainDashes';
import { GridBackdrop } from '../components/deck/Deck';

const SEVERITY_TITLE = { high: 'High', medium: 'Medium', low: 'Low' } as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[typography.headline, { color: colors.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

/** Reports (spec §5 step 8, #111): room, hazards, fixes tried, data sources. */
export function Reports({ session, onSimulate }: { session: SessionState; onSimulate: () => void }) {
  const { colors } = useTheme();
  const { run, analysis, compares } = session;
  const twin = useMemo(
    () => twinFor(session.twin, session.request?.sessionId),
    [session.twin, session.request],
  );
  const nameOf = useMemo(() => nameOfTwin(twin), [twin]);

  if (!run) {
    return (
      <View style={styles.empty}>
        <Text accessibilityRole="header" style={[typography.headline, { color: colors.text }]}>
          {reportCopy.empty}
        </Text>
        <Text style={[typography.body, { color: colors.textMuted, textAlign: 'center' }]}>{reportCopy.emptyHint}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={onSimulate}
          style={[styles.primary, { backgroundColor: colors.primary }]}
        >
          <Text style={[typography.headline, { color: colors.onPrimary }]}>{reportCopy.toSimulate}</Text>
        </Pressable>
      </View>
    );
  }

  const room = roomSummary(twin);
  const groups = hazardGroups(run, analysis, nameOf);
  const fixes = fixLines(compares, nameOf);
  const sources = dataSources(twin, run, analysis);
  const mine = progress(analysis, session.done);
  const muted = [typography.caption, { color: colors.textMuted }];
  const body = [typography.body, { color: colors.text }];

  return (
    <View style={styles.block}>
      <Section title="Room">
        <Text style={body}>{room.name}</Text>
        <Text style={muted}>{`${room.objectCount} objects`}</Text>
        <Text style={muted}>{`Size: ${room.sizeText}`}</Text>
        <Text style={muted}>{room.door}</Text>
      </Section>

      <Section title="Hazards found">
        {groups.length === 0 ? <Text style={muted}>{reportCopy.noHazards}</Text> : null}
        {groups.map((g) => (
          <View key={g.severity} style={styles.block} testID={`hazards-${g.severity}`}>
            <Text style={[typography.caption, { color: g.severity === 'high' ? colors.riskHigh : colors.textMuted, fontWeight: '700' }]}>
              {SEVERITY_TITLE[g.severity]}
            </Text>
            {g.items.map((h) => (
              <View key={h.key} style={styles.row}>
                <Text style={[...body, styles.grow]}>{plainDashes(h.text)}</Text>
                <VerificationBadge status={h.verification} />
              </View>
            ))}
          </View>
        ))}
      </Section>

      <Section title="Fixes tried">
        {fixes.length === 0 ? <Text style={muted}>{reportCopy.noFixes}</Text> : null}
        {fixes.map((f) => (
          <View key={f.key} style={[styles.fix, { borderColor: colors.border }]} testID="fix">
            <Text style={body}>{f.assumption}</Text>
            {f.exits.map((x) => (
              <Text key={x} style={[typography.body, { color: colors.text, fontWeight: '600' }]}>
                {x}
              </Text>
            ))}
            {f.removed.map((x) => (
              <Text key={`r${x}`} style={muted}>{`No longer: ${x}`}</Text>
            ))}
            {f.added.map((x) => (
              <Text key={`a${x}`} style={muted}>{`New: ${x}`}</Text>
            ))}
            {f.exits.length + f.removed.length + f.added.length === 0 ? (
              <Text style={muted}>No change in this scenario.</Text>
            ) : null}
            <Text style={muted}>An assumption in the simulation, not a fix that was installed.</Text>
          </View>
        ))}
      </Section>

      {mine ? (
        <Section title="Your progress">
          <Text style={[typography.body, { color: colors.text, fontWeight: '600' }]}>{plainDashes(mine.text)}</Text>
          {mine.items.map((i) => (
            <Text
              key={i.id}
              accessibilityLabel={`${i.title}: ${i.done ? 'marked as done' : 'not done yet'}`}
              style={[typography.body, { color: i.done ? colors.text : colors.textMuted }]}
            >
              {i.done ? '✓' : '○'} {plainDashes(i.title)}
            </Text>
          ))}
          <Text style={muted}>{reportCopy.progressNote}</Text>
        </Section>
      ) : null}

      <Section title="Data sources">
        {sources.map((s) => (
          <View key={s.key} style={styles.row} testID={`report-source-${s.key}`}>
            <Text style={[...body, styles.grow]}>{s.label}</Text>
            {s.ruleBased ? <Text style={muted} testID="rule-based">{creditsCopy.ruleBased}</Text> : null}
            {s.note ? <Text style={muted}>{plainDashes(s.note)}</Text> : null}
          </View>
        ))}
        <Text style={muted}>{reportCopy.training}</Text>
      </Section>
    </View>
  );
}

export function ReportsScreen({ navigation }: RootTabScreenProps<'Reports'>) {
  const { colors } = useTheme();
  const session = useSession();
  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <GridBackdrop />
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
          {reportCopy.title}
        </Text>
        <Reports
          session={session}
          onSimulate={() =>
            navigation.navigate('Simulate', session.twin ? { sessionId: session.twin.sessionId } : undefined)
          }
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  block: { gap: spacing.sm },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs },
  grow: { flexGrow: 1, flexShrink: 1 },
  fix: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.xs },
  empty: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xl },
  primary: {
    minHeight: minTouchTarget + 4,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
