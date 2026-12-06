import { lazy, Suspense, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { BEDROOM_PHOTO } from '../../api/bedroomPhoto';
import type { DemoRoomId } from '../../api/demoRooms';
import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ReconstructionJob, RoomAnalysis, RoomSession, TwinObject } from '../../api/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { Chip } from '../confirm/Chip';
import { Overline } from '../deck/Deck';
import { Mascot } from '../home/Mascot';
import { pickerCopy, pickPhoto, type PhotoSource } from './photoPicker';
import { ProcessingPhoto } from './ProcessingPhoto';
import { RoomChoice } from './RoomChoice';
import { ScanReveal } from './ScanReveal';
import { PRIVACY_LINE, scanErrorKind, scanErrorText, stepViews, type ScanErrorKind } from './scanSteps';
import { plainDashes } from '../text/plainDashes';

export const scanCopy = {
  title: 'Scan a room',
  how: 'One photo of your room → objects → a 3D room → you check the objects.',
  useDemo: 'Use the demo room',
  check: 'Looks right',
  edit: 'Fix an object',
  ready: 'Ready.',
  retry: 'Try again',
  offlineDemo: 'Continue offline',
  /** #202, the human: before the camera or the picker opens, online or offline. */
  waitNote:
    'Scanning your own room runs SAM 3.1 and SAM 3D on our GPU server and can take 5 to 10 minutes. For a quick look, use the demo room.',
  continue: 'Continue anyway',
  back: 'Back',
};

/** The processing steps fill in one by one (#189); tests set 0 to skip the pacing. */
export const processingTiming = { stepMs: 1700 };

/** What the mascot says while each step runs (#189). */
const MASCOT_SAYS = [
  'Looking at your photo.',
  'Building each object in 3D.',
  'Measuring the room.',
  'Here is your room in 3D!',
];

// The WebView preview loads only when shown (inline require inside lazy()).
const RoomPreview = lazy(async () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  default: (require('./RoomPreview') as typeof import('./RoomPreview')).RoomPreview,
}));

function hasMesh(o: TwinObject): boolean {
  return (o.asset.kind === 'sam3d' || o.asset.kind === 'glb') && !!o.asset.url;
}

/** Scan (spec §5 steps 1–3, #110): photo → detection → 3D → life-size → Confirm. */
export function ScanFlow({
  api,
  onDone,
  onEdit,
  autoPick,
}: {
  api: SafeTwinApi;
  /** "Looks right": the twin as built. */
  onDone: (twin: RoomSession) => void;
  /** "Fix an object": open the confirm screen to change the twin. */
  onEdit?: (twin: RoomSession) => void;
  /** From Home (#188, #202): open this source (or the bedroom) at once, once per tap (`at`). */
  autoPick?: { source: PhotoSource | 'demo'; at: number };
}) {
  const { colors } = useTheme();
  const [analysis, setAnalysis] = useState<RoomAnalysis | null>(null);
  const [job, setJob] = useState<ReconstructionJob | null>(null);
  const [twin, setTwin] = useState<RoomSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ kind: ScanErrorKind; text: string } | null>(null);
  const [photo, setPhoto] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [denied, setDenied] = useState(false);
  /** The twin whose reveal (#129) has played or been skipped. */
  const [revealed, setRevealed] = useState<RoomSession | null>(null);
  /** Steps shown as done so far (paced, #189). */
  const [tick, setTick] = useState(0);
  /** Offline (#195): waiting for the user to pick the recorded room. */
  const [choosing, setChoosing] = useState<{ client: SafeTwinApi; imageUri?: string } | null>(null);
  const [room, setRoom] = useState<DemoRoomId | undefined>(undefined);
  /** Live only (#202): the long-wait note shown before this source opens. */
  const [waitNote, setWaitNote] = useState<PhotoSource | null>(null);

  /** With `imageUri` the photo is analysed; without it, the demo room (offline: `demoRoom`). */
  const start = async (client: SafeTwinApi = api, imageUri?: string, demoRoom: DemoRoomId | undefined = room) => {
    setChoosing(null);
    setTick(0);
    setBusy(true);
    setError(null);
    setAnalysis(null);
    setJob(null);
    setTwin(null);
    try {
      const a = await client.analyzeRoom(imageUri ? { imageUri, demoRoom } : { useDemo: true, demoRoom });
      setAnalysis(a);
      const t = await client.reconstructObjects({ sessionId: a.sessionId, onProgress: setJob });
      setTwin(t);
    } catch (e) {
      const kind = scanErrorKind(e);
      setError({ kind, text: scanErrorText(kind, e) });
    } finally {
      setBusy(false);
    }
  };

  /** Offline, the user first picks the recorded room (#195); live, the backend decides. */
  const begin = (client: SafeTwinApi, imageUri?: string) => {
    if (client.mode === 'mock') {
      setError(null);
      setChoosing({ client, imageUri });
      return Promise.resolve();
    }
    return start(client, imageUri);
  };
  const chooseRoom = (id: DemoRoomId) => {
    if (!choosing) return;
    setRoom(id);
    void start(choosing.client, choosing.imageUri, id);
  };

  const useDemo = () => {
    setPhoto(null);
    return begin(api);
  };

  /** Home's "Use the demo room" (#202): straight to the bedroom, photo first, no room choice. */
  const startBedroom = () => {
    setWaitNote(null);
    setPhoto(null);
    if (api.mode === 'mock') {
      setRoom('bedroom');
      return start(api, undefined, 'bedroom');
    }
    return start(api);
  };

  /** The long-wait note comes first (#202), online and offline (the human). */
  const requestPick = (source: PhotoSource) => {
    setError(null);
    setWaitNote(source);
    return Promise.resolve();
  };

  const pick = async (source: PhotoSource) => {
    setWaitNote(null);
    setDenied(false);
    let r;
    try {
      r = await pickPhoto(source);
    } catch (e) {
      setError({ kind: 'other', text: `Could not open the ${source === 'camera' ? 'camera' : 'gallery'}: ${String((e as Error)?.message ?? e)}` });
      return;
    }
    if (r.kind === 'cancel') return;
    if (r.kind === 'denied') {
      setDenied(true);
      return;
    }
    setPhoto(r);
    await begin(api, r.uri);
  };

  useEffect(() => {
    if (!autoPick) return;
    // Opened after this render, and only for a new tap on Home (a new `at`).
    const { source } = autoPick;
    const timer = setTimeout(() => void (source === 'demo' ? startBedroom() : requestPick(source)), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPick?.at]);

  const scanning = analysis !== null;
  useEffect(() => {
    if (!scanning || processingTiming.stepMs <= 0) return;
    const timer = setInterval(() => setTick((t) => Math.min(3, t + 1)), processingTiming.stepMs);
    return () => clearInterval(timer);
  }, [scanning]);

  // Once the twin is back, every step is done (the last job poll may lag behind).
  const shownJob: ReconstructionJob | null = twin && job ? { ...job, stage: 'done' } : job;
  const real = analysis ? stepViews(analysis.source, shownJob) : null;
  const realDone = real ? real.filter((s) => s.state === 'done').length : 0;
  const shownDone = processingTiming.stepMs > 0 ? Math.min(tick, realDone) : realDone;
  const steps = real
    ? real.map((s, i) => ({
        ...s,
        state: (i < shownDone ? 'done' : i === shownDone ? 'active' : 'waiting') as typeof s.state,
      }))
    : null;
  const ready = !!twin && shownDone >= 3;
  const started = busy || !!analysis || !!twin;
  const objects = twin?.objects ?? analysis?.objects ?? [];

  // Photo first (#197): the user's own photo when it was really analysed (live); whenever
  // the recorded bedroom is shown instead (offline), its own photo with its boxes, never a
  // grey box (the human). The lobby has no photo. Boxes only on the photo they belong to.
  const recordedResult = analysis ? analysis.source !== 'live' : api.mode === 'mock';
  const userPhotoShown = !!photo && !recordedResult;
  const bedroom = !userPhotoShown && (room ? room === 'bedroom' : true);
  const frame = userPhotoShown && photo
    ? { source: { uri: photo.uri }, aspect: photo.height > 0 ? photo.width / photo.height : undefined, label: 'Your room photo', own: analysis?.source === 'live' }
    : bedroom
      ? { source: BEDROOM_PHOTO?.source ?? null, aspect: BEDROOM_PHOTO ? BEDROOM_PHOTO.width / BEDROOM_PHOTO.height : undefined, label: 'The bedroom photo', own: true }
      : photo && !bedroom
        ? { source: { uri: photo.uri }, aspect: photo.height > 0 ? photo.width / photo.height : undefined, label: 'Your room photo', own: false }
        : null;
  const frameBoxes = frame?.own && shownDone >= 1 ? objects : [];

  return (
    <View style={styles.block}>
      {choosing && !started ? <RoomChoice onPick={chooseRoom} /> : null}

      {waitNote && !started ? (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="wait-note">
          <Text style={[typography.body, { color: colors.text }]}>{scanCopy.waitNote}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={startBedroom}
            style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: stateOpacity(pressed) }]}
          >
            <Text style={[typography.headline, { color: colors.onPrimary }]}>{scanCopy.useDemo}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => pick(waitNote)}
            style={({ pressed }) => [styles.secondary, { borderColor: colors.primary, opacity: stateOpacity(pressed) }]}
          >
            <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>{scanCopy.continue}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setWaitNote(null)} style={styles.link}>
            <Text style={[typography.body, { color: colors.primary }]}>{scanCopy.back}</Text>
          </Pressable>
        </View>
      ) : null}

      {(!started && !choosing && !waitNote) || error ? (
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[typography.body, { color: colors.text }]}>{scanCopy.how}</Text>
        <Text style={[typography.caption, { color: colors.textMuted }]}>{PRIVACY_LINE}</Text>
        <Text style={[typography.caption, { color: colors.textMuted }]}>{pickerCopy.tip}</Text>
        <View style={styles.pair}>
          {(['camera', 'library'] as const).map((src) => (
            <Pressable
              key={src}
              accessibilityRole="button"
              accessibilityState={{ busy, disabled: busy }}
              disabled={busy}
              onPress={() => requestPick(src)}
              style={({ pressed }) => [styles.primary, styles.half, { backgroundColor: colors.primary, opacity: stateOpacity(pressed, busy) }]}
            >
              <Text style={[typography.headline, { color: colors.onPrimary }]}>{pickerCopy[src]}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          onPress={useDemo}
          style={({ pressed }) => [styles.secondary, { borderColor: colors.primary, opacity: stateOpacity(pressed, busy) }]}
        >
          <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>{scanCopy.useDemo}</Text>
        </Pressable>
        {denied ? (
          <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
            {pickerCopy.denied}
          </Text>
        ) : null}
      </View>
      ) : null}

      {steps ? (
        <View style={styles.block} testID="scan-progress">
          {frame ? <ProcessingPhoto source={frame.source} aspect={frame.aspect} label={frame.label} boxes={frameBoxes} /> : null}
          {photo && frame?.label === 'Your room photo' ? (
            <Text style={[typography.caption, { color: colors.textMuted }]}>
              {`Your photo, ${photo.width} × ${photo.height}. It is only used for this scan.`}
            </Text>
          ) : null}
          <Overline parts={['02', 'Scan']} />
          <Mascot size={96} message={MASCOT_SAYS[Math.min(3, ready ? 3 : shownDone)]} />
          {photo ? <Text style={[typography.caption, { color: colors.textMuted }]}>{PRIVACY_LINE}</Text> : null}
          {[...steps, { key: 'ready', label: scanCopy.ready, state: ready ? 'done' : 'waiting' } as const].map((s, i) => {
            const active = s.state === 'active';
            const done = s.state === 'done';
            const detail =
              s.key === 'detect' && done
                ? `${objects.length} objects found`
                : s.key === 'meshes' && (done || active)
                  ? twin && done
                    ? `${objects.filter(hasMesh).length} of ${objects.length} objects have a 3D model`
                    : job?.objectsTotal
                      ? `${job.objectsDone ?? 0} of ${job.objectsTotal} 3D models`
                      : 'Preparing…'
                  : null;
            return (
              <View
                key={s.key}
                style={[styles.step, { borderTopColor: colors.rule }]}
                accessible
                accessibilityLabel={`${s.label}: ${s.state}`}
              >
                <View
                  style={[
                    styles.num,
                    {
                      borderColor: active ? colors.primary : done ? colors.rule : colors.border,
                      backgroundColor: active ? colors.primary : 'transparent',
                    },
                  ]}
                >
                  <Text style={[typography.label, { color: active ? colors.onPrimary : done ? colors.text : colors.textMuted }]}>
                    {String(i + 1).padStart(2, '0')}
                  </Text>
                </View>
                <View style={styles.grow}>
                  <Text style={[typography.headline, { color: s.state === 'waiting' ? colors.textMuted : colors.text }]}>
                    {s.label}
                  </Text>
                  {detail ? <Text style={[typography.caption, { color: done ? colors.safe : colors.textMuted }]}>{detail}</Text> : null}
                </View>
                {active && busy ? <ActivityIndicator color={colors.primary} /> : null}
              </View>
            );
          })}
          {analysis?.warnings.map((w) => (
            <Text key={w} style={[typography.caption, { color: colors.textMuted }]}>
              {plainDashes(w)}
            </Text>
          ))}
        </View>
      ) : null}

      {error ? (
        <View style={[styles.error, { borderColor: colors.riskHigh }]}>
          <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
            {plainDashes(error.text)}
          </Text>
          <View style={styles.objects}>
            {error.kind === 'no_photo' ? (
              <Chip role="button" label={scanCopy.useDemo} selected={false} onPress={useDemo} />
            ) : (
              <>
                <Chip role="button" label={scanCopy.retry} selected={false} onPress={() => start(api, photo?.uri)} />
                <Chip
                  role="button"
                  label={scanCopy.offlineDemo}
                  selected={false}
                  onPress={() => {
                    setPhoto(null);
                    void begin(new MockSafeTwinApi());
                  }}
                />
              </>
            )}
          </View>
        </View>
      ) : null}

      {twin && revealed !== twin && !frame?.own ? (
        <ScanReveal
          objects={twin.objects}
          onDone={() => setRevealed(twin)}
        />
      ) : null}

      {twin && ready ? (
        <View style={styles.block}>
          <Suspense fallback={<ActivityIndicator color={colors.primary} />}>
            <RoomPreview api={api} sessionId={twin.sessionId} />
          </Suspense>
          <Pressable
            accessibilityRole="button"
            onPress={() => onDone(twin)}
            style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: stateOpacity(pressed) }]}
          >
            <Text style={[typography.headline, { color: colors.onPrimary }]}>{scanCopy.check}</Text>
          </Pressable>
          {onEdit ? (
            <Pressable accessibilityRole="button" onPress={() => onEdit(twin)} style={styles.link}>
              <Text style={[typography.body, { color: colors.primary }]}>{scanCopy.edit}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  primary: { minHeight: minTouchTarget + 4, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  secondary: { minHeight: minTouchTarget, borderRadius: radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pair: { flexDirection: 'row', gap: spacing.sm },
  half: { flex: 1, paddingHorizontal: spacing.sm },
  grow: { flexGrow: 1, flexShrink: 1 },
  step: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1 },
  num: { width: 40, height: 40, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: minTouchTarget, alignItems: 'center', justifyContent: 'center' },
  objects: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  object: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  error: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, gap: spacing.sm },
});
