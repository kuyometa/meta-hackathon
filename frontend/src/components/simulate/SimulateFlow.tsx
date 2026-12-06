import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ApiError } from '../../api/errors';
import { ACCESSIBILITY, accessibilityRequest } from '../../api/accessibility';
import { CHILD_AGE_MAX, CHILD_AGE_MIN, CHILD_AGE_YEARS, CHILD_SAFETY, childSafetyRequest } from '../../api/childSafety';
import { demoRoomFor } from '../../api/demoRooms';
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
import { rememberedLocation, RoomLocationPicker } from './RoomLocation';
import { playedLevel } from './siteLevel';
import { IdeasAfterPlayback } from './IdeasAfterPlayback';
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
import { ModulePicker } from './ModulePicker';
import { DotHeadline, Overline } from '../deck/Deck';
import { NumberedSteps } from '../deck/NumberedSteps';
import { levelOf } from './scenarios';

export const simulateCopy = {
  run: 'Run the shake',
  running: 'Running…',
  retry: 'Try again',
  useDemo: 'Use the recorded run',
  demoNote: 'Showing the recorded run (Strong training shake on the recorded bedroom).',
  seeWhatHelps: 'See what helps',
  childAge: 'How old is the child?',
  checkRoom: 'Check room',
  checking: 'Checking…',
  another: 'Choose another check',
  checkingTitle: 'Checking your room',
  doneTitle: 'Here is what happened',
  nothingFlagged: 'Nothing flagged after the fixes.',
  noProblems: 'No problems found.',
};

/** A module's label: words only, with "Beta" for beta modules (#168). */
export { moduleLabel } from './ModulePicker';

/** The recorded room's request (the bedroom unless the session is the lobby, #195). */
function demoRequest(sessionId: string): ModuleRunRequest {
  return (demoRoomFor(sessionId) ?? demoRoomFor(null)!).earthquake.requests.baseline;
}

/** The recorded demo run, with its own labels (never relabelled as the user's run). */
function demoRun(sessionId: string): Promise<ModuleRunResult> {
  return new MockSafeTwinApi({ latencyMs: 0 }).runModule('earthquake', demoRequest(sessionId));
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
  const [age, setAge] = useState(CHILD_AGE_YEARS);
  const [step, setStep] = useState<number | null>(null);
  /** pick a module → its questions → the check (#190). */
  const [stage, setStage] = useState<'pick' | 'questions' | 'check'>('pick');
  const [checkSteps, setCheckSteps] = useState<string[]>([]);
  const rule = RULE_MODULES[moduleId];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; retry: boolean; demo: boolean } | null>(null);
  const [result, setResult] = useState<{ request: ModuleRunRequest; run: ModuleRunResult; demo: boolean } | null>(null);
  /** #203: the Earthquake shake has played to the end (replay sets it back). */
  const [ended, setEnded] = useState(false);
  const onPlayback = useCallback((state: 'playing' | 'ended') => setEnded(state === 'ended'), []);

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
  const runnable = rule ? !!modules?.some((m) => m.id === moduleId && m.status !== 'coming_soon') : !!earthquake;

  const { recordRun } = useSession();
  const show = (request: ModuleRunRequest, run: ModuleRunResult, demo: boolean) => {
    setEnded(false);
    setResult({ request, run, demo });
    recordRun(request, run);
    onResult?.(run);
  };

  const pick = (id: string) => {
    if (busy) return;
    setModuleId(id);
    setResult(null);
    setError(null);
    // Wheelchair Accessibility has no questions: straight to the check (#190).
    if (RULE_MODULES[id] && !RULE_MODULES[id].age) void run(id);
    else setStage('questions');
  };

  const run = async (id: string = moduleId) => {
    const ruleOf = RULE_MODULES[id];
    // Earthquake: the district and floor may move the shake a stop (#204, never shown).
    const played = playedLevel(level, rememberedLocation());
    const request = ruleOf ? ruleOf.request(sessionId, age) : buildRunRequest(earthquake, played, sessionId);
    const steps = ruleOf ? ruleOf.steps(age) : earthquakeSteps(levelOf(played).words);
    setStage('check');
    setCheckSteps(steps);
    setResult(null);
    setBusy(true);
    setError(null);
    try {
      const pending = api.runModule(ruleOf ? id : 'earthquake', request);
      // The check plays as it happens (#168, #178, #190): each step, then the result.
      for (let i = 0; i < steps.length; i += 1) {
        setStep(i);
        await wait(childCheckTiming.stepMs);
      }
      setStep(steps.length);
      show(request, await pending, false);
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

  const restart = () => {
    if (busy) return;
    setStage('pick');
    setResult(null);
    setError(null);
    setStep(null);
  };
  const shownModule = modules?.find((m) => m.id === moduleId);
  const title = plainDashes(shownModule?.title ?? 'Earthquake');

  const useDemo = async () => {
    setError(null);
    show(demoRequest(sessionId), await demoRun(sessionId), true);
  };

  const link = (label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={busy} style={styles.link}>
      <Text style={[typography.body, { color: busy ? colors.textMuted : colors.primary }]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.block}>
      {stage === 'pick' ? (
        modules === null ? (
          <ActivityIndicator color={colors.primary} accessibilityLabel="Loading modules" />
        ) : (
          <ModulePicker modules={modules} selectedId={moduleId} onPick={pick} />
        )
      ) : null}

      {stage === 'questions' ? (
        <View style={styles.block} testID="questions">
          <Overline parts={['04', title]} />
          <DotHeadline>{title}</DotHeadline>
          {rule ? (
            <>
              {rule.age ? (
                <>
                  <Text accessibilityRole="header" style={[typography.overline, styles.label, { color: colors.textMuted }]}>
                    {simulateCopy.childAge}
                  </Text>
                  <AgeStepper value={age} onChange={setAge} disabled={busy} />
                </>
              ) : null}
              <Text style={[typography.caption, { color: colors.textMuted }]}>{rule.note}</Text>
            </>
          ) : (
            <>
              {/* Where the room is (#184); its ground and floor pick the played stop (#204). */}
              <RoomLocationPicker disabled={busy} />
              <Text accessibilityRole="header" style={[typography.overline, styles.label, { color: colors.textMuted }]}>
                Training shake
              </Text>
              <IntensitySlider value={level} onChange={setLevel} disabled={busy} />
              <Text style={[typography.caption, { color: colors.textMuted }]}>{trainingNote(level)}</Text>
            </>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy, disabled: busy || !runnable }}
            disabled={busy || !runnable}
            onPress={() => run()}
            style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: stateOpacity(pressed, busy || !runnable) }]}
          >
            <Text style={[typography.headline, { color: colors.onPrimary }]}>{rule ? simulateCopy.checkRoom : simulateCopy.run}</Text>
          </Pressable>
          {link(simulateCopy.another, restart)}
        </View>
      ) : null}

      {stage === 'check' ? (
        <View style={styles.block}>
          <Overline parts={['05', title]} />
          <DotHeadline>{result ? simulateCopy.doneTitle : simulateCopy.checkingTitle}</DotHeadline>
          {step !== null ? (
            <NumberedSteps
              testID={rule ? 'rule-steps' : 'check-steps'}
              steps={checkSteps.map((label, i) => ({ label, state: i < step ? 'done' : i === step ? 'active' : 'waiting' }))}
            />
          ) : null}
        </View>
      ) : null}

      {stage === 'check' && error ? (
        <View style={[styles.error, { borderColor: colors.riskHigh }]}>
          <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
            {plainDashes(error.text)}
          </Text>
          <View style={styles.chips}>
            {error.retry ? <Chip role="button" label={simulateCopy.retry} selected={false} onPress={() => run()} /> : null}
            {error.demo && !rule ? <Chip role="button" label={simulateCopy.useDemo} selected={false} onPress={useDemo} /> : null}
          </View>
        </View>
      ) : null}

      {stage === 'check' && result ? (
        <View style={styles.block} testID="run-result">
          {result.demo ? (
            <Text style={[typography.caption, { color: colors.textMuted }]}>{simulateCopy.demoNote}</Text>
          ) : null}
          <LazyPlayer
            api={api}
            sessionId={result.request.sessionId}
            run={result.run}
            onPlayback={onPlayback}
          />
          {RULE_MODULES[result.run.moduleId] ? (
            <>
              <RuleFindings
                run={result.run}
                nameOf={nameOf}
                title={RULE_MODULES[result.run.moduleId].title(result.request.profile?.childAgeYears as number | undefined)}
              />
              {/* The human: the thinking step and the ideas here too, once the check is done
                  (rule-based advice keeps its own title and note). Nothing found: nothing to fix. */}
              {result.run.findings.length > 0 ? (
                <IdeasAfterPlayback key={result.run.runId} api={api} request={result.request} run={result.run} nameOf={nameOf} />
              ) : null}
            </>
          ) : ended ? (
            // #203: the shake first, then Glimmer; "What happened" only after it.
            <>
              <IdeasAfterPlayback key={result.run.runId} api={api} request={result.request} run={result.run} nameOf={nameOf} />
              <RunResults run={result.run} nameOf={nameOf} title="What happened" showBadges={false} />
            </>
          ) : null}
          <CreditLine />
          {/* A rule check that found nothing has nothing to fix (#195: the lobby's wheelchair check). */}
          {RULE_MODULES[result.run.moduleId] && result.run.findings.length === 0 ? null : (
            <Pressable
              accessibilityRole="button"
              onPress={() => onSeeWhatHelps(result.request, result.run)}
              style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: stateOpacity(pressed) }]}
            >
              <Text style={[typography.headline, { color: colors.onPrimary }]}>{simulateCopy.seeWhatHelps}</Text>
            </Pressable>
          )}
        </View>
      ) : null}

      {stage === 'check' && !busy ? link(simulateCopy.another, restart) : null}
    </View>
  );
}

/** What the Earthquake check does, in order (#190). */
export function earthquakeSteps(levelWords: string): string[] {
  return ['Building the physics scene · MuJoCo', `Shaking the room · ${levelWords}`, 'Double-checking with the tipping model'];
}

/** A rule check's findings (#168, #178): severity, object name and the rule's detail, worst first. */
function RuleFindings({ run, nameOf, title }: { run: ModuleRunResult; nameOf: (id: string) => string; title: string }) {
  const { colors } = useTheme();
  const order: Record<string, number> = { high: 0, medium: 1, low: 2 };
  const findings = [...run.findings].sort((a, b) => (order[a.severity] ?? 3) - (order[b.severity] ?? 3));
  return (
    <View style={styles.block} testID="rule-findings">
      <Text style={[typography.headline, { color: colors.text }]} accessibilityRole="header">
        {title}
      </Text>
      {findings.length === 0 ? (
        <Text style={[typography.body, { color: colors.text }]}>
          {run.interventions.length ? simulateCopy.nothingFlagged : simulateCopy.noProblems}
        </Text>
      ) : (
        findings.map((f) => (
          <View key={`${f.objectId}:${f.rule}`} style={[styles.finding, { borderColor: colors.border }]}>
            <Text
              style={[
                typography.caption,
                {
                  color: f.severity === 'high' ? colors.riskHigh : f.severity === 'medium' ? colors.riskMedium : colors.textMuted,
                  fontWeight: '700',
                },
              ]}
            >
              {f.severity === 'high' ? '▲ High' : f.severity === 'medium' ? 'Medium' : 'Low'}
            </Text>
            <Text style={[typography.body, { color: colors.text, fontWeight: '600' }]}>{plainDashes(nameOf(f.objectId))}</Text>
            <Text style={[typography.body, { color: colors.text }]}>{plainDashes(f.detail ?? '')}</Text>
          </View>
        ))
      )}
    </View>
  );
}

/** A module checked by rules on the still room (#168, #178), with its own copy and steps. */
interface RuleModule {
  note: string;
  /** Asks the child's age (Child Safety). */
  age: boolean;
  steps: (age: number) => string[];
  title: (age?: number) => string;
  request: (sessionId: string, age: number) => ModuleRunRequest;
}

const RULE_MODULES: Record<string, RuleModule> = {
  [CHILD_SAFETY]: {
    note: 'Checks what a young child could pull over, reach or climb in this room.',
    age: true,
    steps: (age) => childSteps(age),
    title: (age) => childTitle(age),
    request: (sessionId, age) => childSafetyRequest(sessionId, [], age),
  },
  [ACCESSIBILITY]: {
    note: 'Checks how a wheelchair user can move through this room.',
    age: false,
    steps: () => accessibilitySteps,
    title: () => 'What to fix for a wheelchair user',
    request: (sessionId) => accessibilityRequest(sessionId),
  },
};

/** What the Accessibility check looks at, in order (#178). */
export const accessibilitySteps = [
  'Reading the confirmed furniture sizes',
  'Checking the door and the space in front of it',
  'Checking room to pull up to the desk and the bed',
  'Checking turning space',
  'Checking what is out of reach from a seat',
  'Finding a wheelchair route from the door',
  'Marking what to fix',
];

/** How long each step of the room check shows (#168); tests set 0. */
export const childCheckTiming = { stepMs: 700 };

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A child's age in words: "a 3-year-old", "a baby under 1". */
export function childWords(age: number): string {
  return age < 1 ? 'a baby under 1' : `a ${age}-year-old`;
}

export function childTitle(age: number | undefined): string {
  return age === undefined ? 'What to fix for a small child' : `What to fix for ${childWords(age)}`;
}

/** What the room check looks at, in order (#168). */
export function childSteps(age: number): string[] {
  return [
    'Reading the confirmed furniture sizes',
    `Checking what ${childWords(age)} could pull over`,
    'Checking what could fall from up high',
    'Checking climbing routes to the window',
    'Marking what to fix',
  ];
}

/** The child's age, 1 to 6 years (the leader, #174; within modules.json's 0 to 12): minus, the age, plus. */
function AgeStepper({ value, onChange, disabled }: { value: number; onChange: (v: number) => void; disabled: boolean }) {
  const { colors } = useTheme();
  const set = (v: number) => !disabled && onChange(Math.max(CHILD_AGE_MIN, Math.min(CHILD_AGE_MAX, v)));
  const words = value < 1 ? 'Under 1 year' : value === 1 ? '1 year' : `${value} years`;
  const button = (label: string, a11y: string, d: number, off: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: disabled || off }}
      disabled={disabled || off}
      onPress={() => set(value + d)}
      style={({ pressed }) => [styles.step, { borderColor: colors.primary, opacity: stateOpacity(pressed, disabled || off) }]}
    >
      <Text style={[typography.headline, { color: colors.primary }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Child age"
      accessibilityValue={{ text: words }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => set(value + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
      style={styles.stepper}
      testID="child-age"
    >
      {button('−', 'Younger', -1, value <= CHILD_AGE_MIN)}
      <Text style={[typography.headline, styles.age, { color: colors.text }]}>{words}</Text>
      {button('+', 'Older', 1, value >= CHILD_AGE_MAX)}
    </View>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  step: { minWidth: minTouchTarget, minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  age: { minWidth: 120, textAlign: 'center' },
  track: { height: 6, borderRadius: radius.sm, overflow: 'hidden' },
  fill: { height: 6 },
  finding: { borderTopWidth: 1, paddingTop: spacing.sm, gap: 2 },
  block: { gap: spacing.sm },
  label: { fontWeight: '600', marginTop: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  soon: { minHeight: minTouchTarget, justifyContent: 'center', paddingHorizontal: spacing.md, borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.lg },
  primary: { minHeight: minTouchTarget + 4, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm },
  error: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, gap: spacing.sm },
  link: { minHeight: minTouchTarget, alignItems: 'center', justifyContent: 'center' },
});
