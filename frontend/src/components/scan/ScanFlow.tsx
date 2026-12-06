import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ReconstructionJob, RoomAnalysis, RoomSession, TwinObject } from '../../api/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { Chip } from '../confirm/Chip';
import { pickerCopy, pickPhoto, type PhotoSource } from './photoPicker';
import { ScanReveal } from './ScanReveal';
import { PRIVACY_LINE, scanErrorKind, scanErrorText, stepViews, type ScanErrorKind } from './scanSteps';
import { plainDashes } from '../text/plainDashes';

export const scanCopy = {
  title: 'Scan a room',
  how: 'One photo of your room → objects → a 3D room → you check the objects.',
  useDemo: 'Use the demo room',
  check: 'Check the objects',
  retry: 'Try again',
  offlineDemo: 'Use the offline demo',
};

const GLYPH = { waiting: '○', active: '◐', done: '●' } as const;

function hasMesh(o: TwinObject): boolean {
  return (o.asset.kind === 'sam3d' || o.asset.kind === 'glb') && !!o.asset.url;
}

/** Scan (spec §5 steps 1–3, #110): demo photo → detection → 3D → life-size → Confirm. */
export function ScanFlow({
  api,
  onDone,
  autoPick,
}: {
  api: SafeTwinApi;
  onDone: (twin: RoomSession) => void;
  /** From Home (#188): open this source at once, once per tap (`at`). */
  autoPick?: { source: PhotoSource; at: number };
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

  /** With `imageUri` the photo is analysed; without it, the demo room. */
  const start = async (client: SafeTwinApi = api, imageUri?: string) => {
    setBusy(true);
    setError(null);
    setAnalysis(null);
    setJob(null);
    setTwin(null);
    try {
      const a = await client.analyzeRoom(imageUri ? { imageUri } : { useDemo: true });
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

  const useDemo = () => {
    setPhoto(null);
    return start();
  };

  const pick = async (source: PhotoSource) => {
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
    await start(api, r.uri);
  };

  useEffect(() => {
    if (!autoPick) return;
    // Opened after this render, and only for a new tap on Home (a new `at`).
    const timer = setTimeout(() => void pick(autoPick.source), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPick?.at]);

  // Once the twin is back, every step is done (the last job poll may lag behind).
  const shownJob: ReconstructionJob | null = twin && job ? { ...job, stage: 'done' } : job;
  const steps = analysis ? stepViews(analysis.source, shownJob) : null;
  const objects = twin?.objects ?? analysis?.objects ?? [];
  const pct = twin ? 100 : Math.round((job?.progress ?? 0) * 100);

  return (
    <View style={styles.block}>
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
              onPress={() => pick(src)}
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
        {photo ? (
          <View style={styles.photoRow}>
            <Image
              source={{ uri: photo.uri }}
              accessibilityLabel="Your room photo"
              style={[styles.thumb, { borderColor: colors.border }]}
            />
            <Text style={[typography.caption, styles.grow, { color: colors.textMuted }]}>
              {`Your photo, ${photo.width} × ${photo.height}. It is only used for this scan.`}
            </Text>
          </View>
        ) : null}
      </View>

      {steps ? (
        <View style={styles.block} testID="scan-progress">
          {steps.map((s) => (
            <View key={s.key} style={styles.step} accessible accessibilityLabel={`${s.label}: ${s.state}`}>
              <Text style={[typography.body, { color: s.state === 'waiting' ? colors.textMuted : colors.text }]}>
                {GLYPH[s.state]} {s.label}
              </Text>
            </View>
          ))}
          <View style={[styles.bar, { backgroundColor: colors.surfaceMuted }]}>
            <View style={[styles.fill, { backgroundColor: colors.primary, width: `${pct}%` }]} />
          </View>
          <Text style={[typography.caption, { color: colors.textMuted }]}>
            {twin
              ? `${objects.filter(hasMesh).length} of ${objects.length} objects have a 3D model`
              : job?.objectsTotal
                ? `${job.objectsDone ?? 0} of ${job.objectsTotal} 3D models`
                : 'Preparing…'}
          </Text>
          <View style={styles.objects}>
            {objects.map((o) => (
              <Text
                key={o.id}
                style={[typography.caption, styles.object, { color: colors.text, borderColor: colors.border }]}
              >
                {twin && hasMesh(o) ? '◆' : '▢'} {o.displayName}
              </Text>
            ))}
          </View>
          {analysis?.warnings.map((w) => (
            <Text key={w} style={[typography.caption, { color: colors.textMuted }]}>
              {plainDashes(w)}
            </Text>
          ))}
          {busy && !twin ? <ActivityIndicator color={colors.primary} /> : null}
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
                    start(new MockSafeTwinApi());
                  }}
                />
              </>
            )}
          </View>
        </View>
      ) : null}

      {twin && revealed !== twin ? (
        <ScanReveal
          photoUri={photo?.uri}
          aspect={photo && photo.height > 0 ? photo.width / photo.height : undefined}
          objects={twin.objects}
          onDone={() => setRevealed(twin)}
        />
      ) : null}

      {twin ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onDone(twin)}
          style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: stateOpacity(pressed) }]}
        >
          <Text style={[typography.headline, { color: colors.onPrimary }]}>{scanCopy.check}</Text>
        </Pressable>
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
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  thumb: { width: 72, height: 72, borderRadius: radius.md, borderWidth: 1 },
  grow: { flexGrow: 1, flexShrink: 1 },
  step: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, minHeight: 32 },
  bar: { height: 6, borderRadius: radius.sm, overflow: 'hidden' },
  fill: { height: 6 },
  objects: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  object: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  error: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, gap: spacing.sm },
});
