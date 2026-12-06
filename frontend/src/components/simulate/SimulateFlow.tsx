import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ApiError } from '../../api/errors';
import { CHILD_SAFETY, childSafetyRequest } from '../../api/childSafety';
import { demoV3 } from '../../api/demoV3';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ModuleRunRequest, ModuleRunResult, RoomSession, SafetyModuleSummary } from '../../api/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { errorText, nameOfTwin } from '../agent/agentCopy';
import { Chip } from '../confirm/Chip';
import { useSession } from '../../state/session';
import { useTwin } from '../../state/useTwin';
import { IntensitySlider } from './IntensitySlider';
import { LazyPlayer } from './LazyPlayer';
import { RunResults } from '../results/RunResults';
import {
  defaultLevel,
  buildRunRequest,
  sortModules,
  trainingNote,
  type LevelKey,
} from './scenarios';
import { plainDashes } from '../text/plainDashes';
import { CreditLine } from '../text/Credits';

export const simulateCopy = {
  run: 'Run the shake',
  running: 'Running…',
  retry: 'Try again',
  useDemo: 'Use the demo run',
  demoNote: 'Showing the recorded demo run (Strong training shake on the demo room).',
  seeWhatHelps: 'See what helps',
  childNote: 'Checks the room for a 3-year-old. Rule checks, no simulation.',
  checkRoom: 'Check room',
  checking: 'Checking…',
  childTitle: 'What to fix for a small child',
  nothingFlagged: 'Nothing flagged after the fixes.',
};

/** A module chip's label: words only, with "Beta" for beta modules (#168). */
export function moduleLabel(m: SafetyModuleSummary): string {
  return m.status === 'beta' ? `${plainDashes(m.title)} · Beta` : plainDashes(m.title);
}

/** The recorded demo run, with its own labels (never relabelled as the user's run). */
function demoRun(): Promise<ModuleRunResult> {
  return new MockSafeTwinApi({ latencyMs: 0 }).runModule('earthquake', demoV3.requests.baseline);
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
  const [moduleId, setModuleId] = useState<string>('earthquake');
  const child = moduleId === CHILD_SAFETY;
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

  const earthquake = modules?.find((m) => m.id === 'earthquake' && m.status !== 'coming_soon');
  const runnable = child ? !!modules?.some((m) => m.id === CHILD_SAFETY && m.status !== 'coming_soon') : !!earthquake;

  const { recordRun } = useSession();
  const show = (request: ModuleRunRequest, run: ModuleRunResult, demo: boolean) => {
    setResult({ request, run, demo });
    recordRun(request, run);
    onResult?.(run);
  };

  const pick = (id: string) => {
    if (busy || id === moduleId) return;
    setModuleId(id);
    setResult(null);
    setError(null);
  };

  const run = async () => {
    const request = child ? childSafetyRequest(sessionId) : buildRunRequest(earthquake, level, sessionId);
    setBusy(true);
    setError(null);
    try {
      show(request, await api.runModule(child ? CHILD_SAFETY : 'earthquake', request), false);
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
    show(demoV3.requests.baseline, await demoRun(), true);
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
                <Text style={[typography.body, { color: colors.textMuted }]}>{plainDashes(m.title)}</Text>
                <Text style={[typography.caption, { color: colors.textMuted }]}>Coming soon</Text>
              </View>
            ) : (
              <Chip key={m.id} label={moduleLabel(m)} selected={m.id === moduleId} onPress={() => pick(m.id)} />
            ),
          )}
        </View>
      )}

      {child ? (
        <Text style={[typography.body, { color: colors.text }]}>{simulateCopy.childNote}</Text>
      ) : (
        <>
          <Text accessibilityRole="header" style={[typography.caption, styles.label, { color: colors.textMuted }]}>
            TRAINING SHAKE
          </Text>
          <IntensitySlider value={level} onChange={setLevel} disabled={busy} />
          <Text style={[typography.caption, { color: colors.textMuted }]}>{trainingNote(level)}</Text>
        </>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy, disabled: busy || !runnable }}
        disabled={busy || !runnable}
        onPress={run}
        style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: stateOpacity(pressed, busy || !runnable) }]}
      >
        <Text style={[typography.headline, { color: colors.onPrimary }]}>
          {child ? (busy ? simulateCopy.checking : simulateCopy.checkRoom) : busy ? simulateCopy.running : simulateCopy.run}
        </Text>
      </Pressable>

      {error ? (
        <View style={[styles.error, { borderColor: colors.riskHigh }]}>
          <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
            {plainDashes(error.text)}
          </Text>
          <View style={styles.chips}>
            {error.retry ? <Chip role="button" label={simulateCopy.retry} selected={false} onPress={run} /> : null}
            {error.demo && !child ? <Chip role="button" label={simulateCopy.useDemo} selected={false} onPress={useDemo} /> : null}
          </View>
        </View>
      ) : null}

      {result ? (
        <View style={styles.block} testID="run-result">
          {result.demo ? (
            <Text style={[typography.caption, { color: colors.textMuted }]}>{simulateCopy.demoNote}</Text>
          ) : null}
          <LazyPlayer api={api} sessionId={result.request.sessionId} run={result.run} />
          {result.run.moduleId === CHILD_SAFETY ? (
            <ChildFindings run={result.run} nameOf={nameOf} />
          ) : (
            <RunResults run={result.run} nameOf={nameOf} title="What happened" showBadges={false} />
          )}
          <CreditLine />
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

/** The Child Safety findings (#168): object name and the rule's detail, worst first. */
function ChildFindings({ run, nameOf }: { run: ModuleRunResult; nameOf: (id: string) => string }) {
  const { colors } = useTheme();
  const order: Record<string, number> = { high: 0, medium: 1, low: 2 };
  const findings = [...run.findings].sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));
  return (
    <View style={styles.block} testID="child-findings">
      <Text style={[typography.headline, { color: colors.text }]} accessibilityRole="header">
        {simulateCopy.childTitle}
      </Text>
      {findings.length === 0 ? (
        <Text style={[typography.body, { color: colors.text }]}>{simulateCopy.nothingFlagged}</Text>
      ) : (
        findings.map((f) => (
          <View key={`${f.objectId}:${f.rule}`} style={[styles.finding, { borderColor: colors.border }]}>
            <Text
              style={[
                typography.caption,
                { color: f.severity === 'high' ? colors.riskHigh : colors.riskMedium, fontWeight: '700' },
              ]}
            >
              {f.severity === 'high' ? '▲ High' : 'Medium'}
            </Text>
            <Text style={[typography.body, { color: colors.text, fontWeight: '600' }]}>{plainDashes(nameOf(f.objectId))}</Text>
            <Text style={[typography.body, { color: colors.text }]}>{plainDashes(f.detail ?? '')}</Text>
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  finding: { borderTopWidth: 1, paddingTop: spacing.sm, gap: 2 },
  block: { gap: spacing.sm },
  label: { fontWeight: '600', marginTop: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  soon: { minHeight: minTouchTarget, justifyContent: 'center', paddingHorizontal: spacing.md, borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.lg },
  primary: { minHeight: minTouchTarget + 4, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm },
  error: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, gap: spacing.sm },
});
