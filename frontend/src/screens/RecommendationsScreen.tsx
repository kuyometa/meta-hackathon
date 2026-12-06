import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createSafeTwinApi } from '../api';
import type { SafeTwinApi } from '../api/SafeTwinApi';
import type {
  ComparisonResult,
  Intervention,
  ModuleRunRequest,
  ModuleRunResult,
  RoomSession,
  SafetyAnalysis,
} from '../api/types';
import { AskAgent } from '../components/agent/AskAgent';
import { RecommendationCard } from '../components/agent/RecommendationCard';
import {
  errorText,
  assumptionText,
  interventionFor,
  nameOfTwin,
  verificationOf,
} from '../components/agent/agentCopy';
import { VerificationBadge } from '../components/badges';
import type { RootTabScreenProps } from '../navigation/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { useSession } from '../state/session';
import { useTwin } from '../state/useTwin';
import { ACCESSIBILITY } from '../api/accessibility';
import { CHILD_SAFETY } from '../api/childSafety';
import { demoV3 } from '../api/demoV3';
import { demoRoomFor } from '../api/demoRooms';
import { plainDashes } from '../components/text/plainDashes';
import { CreditLine, RuleBasedNote } from '../components/text/Credits';
import { DotHeadline, GridBackdrop, Overline, Rule } from '../components/deck/Deck';
import { Mascot } from '../components/home/Mascot';

export const recCopy = {
  /** Titles without the final full stop: the headline adds a blue dot (#190). Glimmer's
   *  name only on Glimmer's advice; rule-based advice keeps the plain title (honesty). */
  title: "Glimmer's ideas",
  ruleTitle: 'What to fix first',
  mascot: 'Here is what I would fix first.',
  loading: 'Asking the safety agent…',
  observations: 'What happened',
  retry: 'Try again',
  tryAll: 'Try all fixes',
};

const ALL = '__all__';

/** At most three recommendations (spec §5 step 7). */
const MAX_RECS = 3;

/** Recommendations (spec §5 step 7, #92), testable without navigation. */
export function Recommendations({
  api,
  twin: givenTwin,
  request = demoV3.requests.baseline,
  run: givenRun,
  onCompare,
}: {
  api: SafeTwinApi;
  twin?: RoomSession;
  /** The baseline run request (the Simulate hand-off, #91). */
  request?: ModuleRunRequest;
  /** The run from Simulate; when given it is explained as is, not re-run. */
  run?: ModuleRunResult;
  onCompare: (c: ComparisonResult, sessionId: string) => void;
}) {
  const { colors } = useTheme();
  const twin = useTwin(request.sessionId, givenTwin);
  const nameOf = useMemo(() => nameOfTwin(twin), [twin]);
  const [run, setRun] = useState<ModuleRunResult | null>(null);
  const [analysis, setAnalysis] = useState<SafetyAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busyRec, setBusyRec] = useState<string | null>(null);
  const [recError, setRecError] = useState<{ id: string; text: string } | null>(null);
  const { recordRun, recordAnalysis, recordCompare, setDone, done, run: storedRun } = useSession();

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const r = givenRun ?? (await api.runModule('earthquake', request));
        const a = await api.getAgentAnalysis({
          apiVersion: 'v1',
          sessionId: request.sessionId,
          moduleId: r.moduleId ?? 'earthquake',
          runId: r.runId,
          profile: request.profile,
        });
        if (live) {
          setRun(r);
          setAnalysis(a);
          recordRun(request, r);
          recordAnalysis(a, r.runId);
        }
      } catch (e) {
        if (live) setError(errorText(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [api, request, givenRun, attempt, recordRun, recordAnalysis]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((n) => n + 1);
  }, []);

  if (error) {
    return (
      <View style={styles.center}>
        <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh, textAlign: 'center' }]}>
          {error}
        </Text>
        <Pressable accessibilityRole="button" onPress={retry} style={[styles.retry, { borderColor: colors.primary }]}>
          <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>{recCopy.retry}</Text>
        </Pressable>
      </View>
    );
  }
  if (!run || !analysis) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
        <Text style={[typography.body, { color: colors.textMuted }]}>{recCopy.loading}</Text>
      </View>
    );
  }

  // Worst first (#190): high, then medium, then low; the agent's order within a level.
  const rank = { high: 0, medium: 1, low: 2 } as const;
  const shown = [...analysis.recommendations]
    .sort((a, b) => (rank[a.priority] ?? 3) - (rank[b.priority] ?? 3))
    .slice(0, MAX_RECS);
  // All fixes at once (#128). The demo room uses its recorded set (the skateboard's new
  // spot included); elsewhere each recommendation's own assumption.
  // Rule-check modules (Child Safety, Accessibility) have no compare yet (#168, #178).
  const child = run.moduleId === CHILD_SAFETY || run.moduleId === ACCESSIBILITY;
  const demoRoom = demoRoomFor(request.sessionId);
  const allFixes: Intervention[] = child
    ? []
    : demoRoom
    ? demoRoom.earthquake.requests.fixed.interventions
    : shown.map(interventionFor).filter((i): i is Intervention => !!i);

  // In the demo room only the recorded fixes can be compared (#155): the anchored bookshelf,
  // and all fixes together. Other recommendations offer no "Try this fix".
  const canTry = (rec: SafetyAnalysis['recommendations'][number]) => {
    const i = interventionFor(rec);
    // Child Safety (beta) has no compare yet (#168).
    return !child && !!i && (!demoRoom || demoRoom.earthquake.fixOf([i]) !== null);
  };

  const tryFix = async (recId: string) => {
    let interventions: Intervention[];
    if (recId === ALL) {
      interventions = allFixes;
    } else {
      const rec = analysis.recommendations.find((r) => r.id === recId);
      const intervention = rec && interventionFor(rec);
      if (!intervention) return;
      interventions = [intervention];
    }
    setBusyRec(recId);
    setRecError(null);
    try {
      const comparison = await api.compare('earthquake', { ...request, interventions });
      recordCompare(comparison);
      onCompare(comparison, request.sessionId);
    } catch (e) {
      setRecError({ id: recId, text: errorText(e) });
    } finally {
      setBusyRec(null);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Overline parts={['06', 'Advice']} />
      <Mascot size={90} message={recCopy.mascot} />
      <DotHeadline>{analysis.source === 'muse_glimmer' ? recCopy.title : recCopy.ruleTitle}</DotHeadline>
      <Text style={[typography.headline, { color: colors.text }]}>{plainDashes(analysis.headline)}</Text>
      {analysis.source === 'muse_glimmer' ? (
        <Text style={[typography.overline, { color: colors.textMuted }]} testID="glimmer-credit">
          Muse Glimmer
        </Text>
      ) : null}
      <RuleBasedNote source={analysis.source} />
      <Rule />

      {shown.map((rec) => (
        <RecommendationCard
          key={rec.id}
          rec={rec}
          analysis={analysis}
          verification={verificationOf(rec.targetObjectId, run, analysis)}
          detail={run.verification?.find((v) => v.objectId === rec.targetObjectId)}
          nameOf={nameOf}
          busy={busyRec === rec.id}
          error={recError?.id === rec.id ? plainDashes(recError.text) : null}
          onTryFix={canTry(rec) ? () => tryFix(rec.id) : undefined}
          done={storedRun?.runId === run.runId && done.includes(rec.id)}
          onToggleDone={(d) => setDone(rec.id, run.runId, d)}
        />
      ))}

      {allFixes.length > 1 ? (
        <View style={styles.all}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${recCopy.tryAll}: compare ${allFixes.map((i) => assumptionText(i, nameOf)).join(', ')}`}
            accessibilityState={{ busy: busyRec === ALL, disabled: busyRec !== null }}
            disabled={busyRec !== null}
            onPress={() => tryFix(ALL)}
            style={({ pressed }) => [styles.allButton, { borderColor: colors.primary, opacity: stateOpacity(pressed, busyRec !== null) }]}
          >
            <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>
              {busyRec === ALL ? 'Comparing…' : recCopy.tryAll}
            </Text>
          </Pressable>
          <Text style={[typography.caption, { color: colors.textMuted }]}>
            Runs the same shake again {allFixes.map((i) => assumptionText(i, nameOf)).join(', ')}.
          </Text>
          {recError?.id === ALL ? (
            <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
              {plainDashes(recError.text)}
            </Text>
          ) : null}
        </View>
      ) : null}

      <Text accessibilityRole="header" style={[typography.overline, { color: colors.textMuted }]}>
        {recCopy.observations}
      </Text>
      {analysis.observations.map((o, i) => (
        <View key={`${o.objectId}-${i}`} style={styles.obs}>
          <Text style={[typography.body, styles.grow, { color: colors.text }]}>{plainDashes(o.text)}</Text>
          <VerificationBadge status={verificationOf(o.objectId, run, analysis)} />
        </View>
      ))}

      {analysis.followUpQuestion ? (
        <Text style={[typography.body, { color: colors.textMuted }]}>{analysis.followUpQuestion}</Text>
      ) : null}
      <AskAgent api={api} sessionId={request.sessionId} />
      <CreditLine />
      <Text style={[typography.caption, styles.disclaimer, { color: colors.textMuted }]}>{plainDashes(analysis.disclaimer)}</Text>
    </ScrollView>
  );
}

export function RecommendationsScreen({ navigation, route }: RootTabScreenProps<'Agent'>) {
  const { colors } = useTheme();
  const api = useMemo(() => createSafeTwinApi(), []);
  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <GridBackdrop />
      <Recommendations
        key={route.params?.run.runId ?? 'demo'}
        api={api}
        request={route.params?.request}
        run={route.params?.run}
        onCompare={(comparison, sessionId) => navigation.navigate('Compare', { comparison, sessionId })} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  all: { gap: spacing.xs },
  allButton: {
    minHeight: minTouchTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
  content: { padding: spacing.md, gap: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  obs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  grow: { flexShrink: 1, flexGrow: 1 },
  retry: { minHeight: minTouchTarget, paddingHorizontal: spacing.lg, borderWidth: 1, borderRadius: radius.md, justifyContent: 'center' },
  disclaimer: { marginBottom: spacing.xl },
});
