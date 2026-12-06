// #203: once the shake has played, "Glimmer is thinking…", then a few seconds later (or when
// the advice arrives, if later) the advice on the same screen: "Glimmer's ideas" for Muse
// Glimmer's advice, the plain title with the Rule-based note otherwise (never Glimmer's name).

import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { demoRoomFor } from '../../api/demoRooms';
import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ModuleRunRequest, ModuleRunResult, SafetyAnalysis } from '../../api/types';
import { spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { errorText, type NameOf, verificationOf } from '../agent/agentCopy';
import { RecommendationCard } from '../agent/RecommendationCard';
import { DotHeadline } from '../deck/Deck';
import { plainDashes } from '../text/plainDashes';
import { RuleBasedNote } from '../text/Credits';

export const ideasCopy = {
  thinking: 'Glimmer is thinking…',
  /** When no Glimmer advice is expected (the lobby): no Glimmer name (#203). */
  thinkingRules: 'Finding what to fix…',
  title: "Glimmer's ideas",
  ruleTitle: 'What to fix first',
};

/** How long "thinking" shows at least (#203: ≈2–3 s); tests set 0. */
export const ideasTiming = { thinkMs: 2500 };

const MAX_IDEAS = 3;

export function IdeasAfterPlayback({
  api,
  request,
  run,
  nameOf,
}: {
  api: SafeTwinApi;
  request: ModuleRunRequest;
  run: ModuleRunResult;
  nameOf: NameOf;
}) {
  const { colors } = useTheme();
  const [analysis, setAnalysis] = useState<SafetyAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [waited, setWaited] = useState(ideasTiming.thinkMs <= 0);

  useEffect(() => {
    let live = true;
    api
      .getAgentAnalysis({
        apiVersion: 'v1',
        sessionId: request.sessionId,
        moduleId: run.moduleId ?? 'earthquake',
        runId: run.runId,
        profile: request.profile,
      })
      .then(
        (a) => live && setAnalysis(a),
        (e: unknown) => live && setError(errorText(e)),
      );
    const timer = ideasTiming.thinkMs > 0 ? setTimeout(() => live && setWaited(true), ideasTiming.thinkMs) : null;
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [api, request, run]);

  // A recorded room with no Glimmer recording for this run gets rule-based advice.
  const room = demoRoomFor(request.sessionId);
  const expectsGlimmer = !(room && room.glimmer(run.runId) === null);

  const shown = useMemo(() => {
    const rank = { high: 0, medium: 1, low: 2 } as const;
    return analysis
      ? [...analysis.recommendations].sort((a, b) => (rank[a.priority] ?? 3) - (rank[b.priority] ?? 3)).slice(0, MAX_IDEAS)
      : [];
  }, [analysis]);

  if (!waited || (!analysis && !error)) {
    return (
      <View style={styles.thinking} testID="ideas-thinking" accessibilityLiveRegion="polite">
        <ActivityIndicator color={colors.primary} />
        <Text style={[typography.body, { color: colors.textMuted }]}>
          {expectsGlimmer ? ideasCopy.thinking : ideasCopy.thinkingRules}
        </Text>
      </View>
    );
  }
  if (!analysis) {
    return (
      <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
        {plainDashes(error ?? '')}
      </Text>
    );
  }
  const glimmer = analysis.source === 'muse_glimmer';
  return (
    <View style={styles.block} testID="ideas">
      <DotHeadline>{glimmer ? ideasCopy.title : ideasCopy.ruleTitle}</DotHeadline>
      <Text style={[typography.headline, { color: colors.text }]}>{plainDashes(analysis.headline)}</Text>
      {glimmer ? (
        <Text style={[typography.overline, { color: colors.textMuted }]} testID="glimmer-credit">
          Muse Glimmer
        </Text>
      ) : null}
      <RuleBasedNote source={analysis.source} />
      {shown.map((rec) => (
        <RecommendationCard
          key={rec.id}
          rec={rec}
          analysis={analysis}
          verification={verificationOf(rec.targetObjectId, run, analysis)}
          detail={run.verification?.find((v) => v.objectId === rec.targetObjectId)}
          nameOf={nameOf}
          busy={false}
          error={null}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
});
