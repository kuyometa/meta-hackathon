import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ApiError } from '../../api/errors';
import { demoV2 } from '../../api/demoV2';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ModuleRunRequest, ModuleRunResult, PipelineSource, RoomSession, SafetyModuleSummary } from '../../api/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { errorText, nameOfTwin } from '../agent/agentCopy';
import { Chip } from '../confirm/Chip';
import { useSession } from '../../state/session';
import { useTwin } from '../../state/useTwin';
import { LazyPlayer } from './LazyPlayer';
import { SourceRow } from '../badges';
import { RunResults } from '../results/RunResults';
import {
  defaultLevel,
  LEVELS,
  buildRunRequest,
  sortModules,
  trainingNote,
  type LevelKey,
} from './scenarios';

export const simulateCopy = {
  run: 'Run the shake',
  running: 'Running…',
  retry: 'Try again',
  useDemo: 'Use the demo run',
  demoNote: 'Showing the recorded demo run (Strong training shake on the demo room).',
  seeWhatHelps: 'See what helps',
};

/** The recorded demo run, with its own labels (never relabelled as the user's run). */
function demoRun(): Promise<ModuleRunResult> {
  return new MockSafeTwinApi({ latencyMs: 0 }).runModule('earthquake', demoV2.requests.baseline);
}

/** Module + scenario → run → results (spec §5 steps 5–6, #91). */
export function SimulateFlow({
  api,
  sessionId,
  twin: givenTwin,
  onResult,
  onSeeWhatHelps,
}: {
  api: SafeTwinApi;
  sessionId: string;
  twin?: RoomSession;
  /** Called with each new result (the viewer plays it). */
  onResult?: (run: ModuleRunResult) => void;
  onSeeWhatHelps: (request: ModuleRunRequest, run: ModuleRunResult) => void;
}) {
  const { colors } = useTheme();
  const twin = useTwin(sessionId, givenTwin);
  const nameOf = useMemo(() => nameOfTwin(twin), [twin]);
  const [modules, setModules] = useState<SafetyModuleSummary[] | null>(null);
  const [level, setLevel] = useState<LevelKey>(() => defaultLevel(sessionId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; retry: boolean; demo: boolean } | null>(null);
  const [result, setResult] = useState<{ request: ModuleRunRequest; run: ModuleRunResult; demo: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    api.listModules().then(
      (m) => live && setModules(sortModules(m)),
      () => live && setModules([]),
    );
    return () => {
      live = false;
    };
  }, [api]);

  // The room's source for the source row (#141); the run carries its own.
  const [roomSource, setRoomSource] = useState<PipelineSource | null>(null);
  const resultSession = result?.request.sessionId;
  useEffect(() => {
    if (!resultSession) return;
    let live = true;
    api.getRoomAssets(resultSession).then(
      (a) => live && setRoomSource(a.source),
      () => live && setRoomSource(null),
    );
    return () => {
      live = false;
    };
  }, [api, resultSession]);

  const earthquake = modules?.find((m) => m.id === 'earthquake' && m.status !== 'coming_soon');

  const { recordRun } = useSession();
  const show = (request: ModuleRunRequest, run: ModuleRunResult, demo: boolean) => {
    setResult({ request, run, demo });
    recordRun(request, run);
    onResult?.(run);
  };

  const run = async () => {
    const request = buildRunRequest(earthquake, level, sessionId);
    setBusy(true);
    setError(null);
    try {
      show(request, await api.runModule('earthquake', request), false);
    } catch (e) {
      const err = e instanceof ApiError ? e : null;
      setError({
        text: errorText(e),
        retry: err ? err.retryable : true,
        demo: err ? err.fallbackAvailable || err.code === 'demo_run_unavailable' : true,
      });
    } finally {
      setBusy(false);
    }
  };

  const useDemo = async () => {
    setError(null);
    show(demoV2.requests.baseline, await demoRun(), true);
  };

  return (
    <View style={styles.block}>
      <Text accessibilityRole="header" style={[typography.caption, styles.label, { color: colors.textMuted }]}>
        SAFETY MODULE
      </Text>
      {modules === null ? (
        <ActivityIndicator color={colors.primary} accessibilityLabel="Loading modules" />
      ) : (
        <View style={styles.chips}>
          {modules.map((m) =>
            m.status === 'coming_soon' ? (
              <View
                key={m.id}
                accessible
                accessibilityLabel={`${m.title}, coming soon`}
                accessibilityState={{ disabled: true }}
                style={[styles.soon, { borderColor: colors.border }]}
              >
                <Text style={[typography.body, { color: colors.textMuted }]}>{m.title}</Text>
                <Text style={[typography.caption, { color: colors.textMuted }]}>Coming soon</Text>
              </View>
            ) : (
              <Chip key={m.id} label={m.title} selected={m.id === 'earthquake'} onPress={() => {}} />
            ),
          )}
        </View>
      )}

      <Text accessibilityRole="header" style={[typography.caption, styles.label, { color: colors.textMuted }]}>
        TRAINING SHAKE
      </Text>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Shake strength">
        {LEVELS.map((l) => (
          <Chip key={l.key} label={`${l.label} · ${l.g} g`} selected={level === l.key} onPress={() => setLevel(l.key)} />
        ))}
      </View>
      <Text style={[typography.caption, { color: colors.textMuted }]}>{trainingNote(level)}</Text>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy, disabled: busy || !earthquake }}
        disabled={busy || !earthquake}
        onPress={run}
        style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: stateOpacity(pressed, busy || !earthquake) }]}
      >
        <Text style={[typography.headline, { color: colors.onPrimary }]}>
          {busy ? simulateCopy.running : simulateCopy.run}
        </Text>
      </Pressable>

      {error ? (
        <View style={[styles.error, { borderColor: colors.riskHigh }]}>
          <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
            {error.text}
          </Text>
          <View style={styles.chips}>
            {error.retry ? <Chip role="button" label={simulateCopy.retry} selected={false} onPress={run} /> : null}
            {error.demo ? <Chip role="button" label={simulateCopy.useDemo} selected={false} onPress={useDemo} /> : null}
          </View>
        </View>
      ) : null}

      {result ? (
        <View style={styles.block} testID="run-result">
          {result.demo ? (
            <Text style={[typography.caption, { color: colors.textMuted }]}>{simulateCopy.demoNote}</Text>
          ) : null}
          <LazyPlayer api={api} sessionId={result.request.sessionId} run={result.run} />
          <SourceRow room={roomSource} run={result.run.source} engine={result.run.engine} />
          <RunResults run={result.run} nameOf={nameOf} title="What happened" showBadges={false} />
          <Pressable
            accessibilityRole="button"
            onPress={() => onSeeWhatHelps(result.request, result.run)}
            style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: stateOpacity(pressed) }]}
          >
            <Text style={[typography.headline, { color: colors.onPrimary }]}>{simulateCopy.seeWhatHelps}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  label: { fontWeight: '600', marginTop: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  soon: { minHeight: minTouchTarget, justifyContent: 'center', paddingHorizontal: spacing.md, borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.lg },
  primary: { minHeight: minTouchTarget + 4, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm },
  error: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, gap: spacing.sm },
});
