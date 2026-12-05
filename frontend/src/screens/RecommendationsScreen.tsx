import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createSafeTwinApi, fixtures } from '../api';
import type { SafeTwinApi } from '../api/SafeTwinApi';
import type {
  ComparisonResult,
  ModuleRunRequest,
  ModuleRunResult,
  RoomSession,
  SafetyAnalysis,
} from '../api/types';
import { AskAgent } from '../components/agent/AskAgent';
import { RecommendationCard } from '../components/agent/RecommendationCard';
import {
  agentBadges,
  errorText,
  interventionFor,
  nameOfTwin,
  verificationOf,
} from '../components/agent/agentCopy';
import { EngineBadge, SourceBadge, VerificationBadge } from '../components/badges';
import type { RootTabScreenProps } from '../navigation/types';
import { minTouchTarget, radius, spacing, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { useSession } from '../state/session';

export const recCopy = {
  title: 'What to fix first',
  loading: 'Asking the safety agent…',
  observations: 'What happened',
  retry: 'Try again',
};

/** At most three recommendations (spec §5 step 7). */
const MAX_RECS = 3;

/** Recommendations (spec §5 step 7, #92), testable without navigation. */
export function Recommendations({
  api,
  twin = fixtures.demoRoom,
  request = fixtures.runRequestMujoco,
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
          moduleId: 'earthquake',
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

  const tryFix = async (recId: string) => {
    const rec = analysis.recommendations.find((r) => r.id === recId);
    const intervention = rec && interventionFor(rec);
    if (!intervention) return;
    setBusyRec(recId);
    setRecError(null);
    try {
      const comparison = await api.compare('earthquake', { ...request, interventions: [intervention] });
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
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
        {recCopy.title}
      </Text>
      <View style={styles.row} testID="agent-badges">
        {agentBadges(analysis.source, analysis.modelRun).map((s) => (
          <SourceBadge key={s} source={s} />
        ))}
        <EngineBadge engine={run.engine} />
        <SourceBadge source={run.source} />
      </View>
      <Text style={[typography.headline, { color: colors.text }]}>{analysis.headline}</Text>

      <Text accessibilityRole="header" style={[typography.caption, { color: colors.textMuted, fontWeight: '600' }]}>
        {recCopy.observations.toUpperCase()}
      </Text>
      {analysis.observations.map((o, i) => (
        <View key={`${o.objectId}-${i}`} style={styles.obs}>
          <Text style={[typography.body, styles.grow, { color: colors.text }]}>{o.text}</Text>
          <VerificationBadge status={verificationOf(o.objectId, run, analysis)} />
        </View>
      ))}

      {analysis.recommendations.slice(0, MAX_RECS).map((rec) => (
        <RecommendationCard
          key={rec.id}
          rec={rec}
          analysis={analysis}
          verification={verificationOf(rec.targetObjectId, run, analysis)}
          detail={run.verification?.find((v) => v.objectId === rec.targetObjectId)}
          nameOf={nameOf}
          busy={busyRec === rec.id}
          error={recError?.id === rec.id ? recError.text : null}
          onTryFix={() => tryFix(rec.id)}
          done={storedRun?.runId === run.runId && done.includes(rec.id)}
          onToggleDone={(d) => setDone(rec.id, run.runId, d)}
        />
      ))}

      {analysis.followUpQuestion ? (
        <Text style={[typography.body, { color: colors.textMuted }]}>{analysis.followUpQuestion}</Text>
      ) : null}
      <AskAgent api={api} sessionId={request.sessionId} />
      <Text style={[typography.caption, styles.disclaimer, { color: colors.textMuted }]}>{analysis.disclaimer}</Text>
    </ScrollView>
  );
}

export function RecommendationsScreen({ navigation, route }: RootTabScreenProps<'Agent'>) {
  const { colors } = useTheme();
  const api = useMemo(() => createSafeTwinApi(), []);
  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
  content: { padding: spacing.md, gap: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  obs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  grow: { flexShrink: 1, flexGrow: 1 },
  retry: { minHeight: minTouchTarget, paddingHorizontal: spacing.lg, borderWidth: 1, borderRadius: radius.md, justifyContent: 'center' },
  disclaimer: { marginBottom: spacing.xl },
});
