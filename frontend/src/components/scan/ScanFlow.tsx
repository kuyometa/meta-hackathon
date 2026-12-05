import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { MockSafeTwinApi } from '../../api/MockSafeTwinApi';
import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ReconstructionJob, RoomAnalysis, RoomSession, TwinObject } from '../../api/types';
import { minTouchTarget, radius, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { SourceBadge } from '../badges';
import { Chip } from '../confirm/Chip';
import { PRIVACY_LINE, scanErrorKind, scanErrorText, stepViews, type ScanErrorKind } from './scanSteps';

export const scanCopy = {
  title: 'Scan a room',
  how: 'One photo → objects → a 3D room → you check the objects.',
  useDemo: 'Use the demo room',
  camera: 'Scan with camera (coming soon)',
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
}: {
  api: SafeTwinApi;
  onDone: (twin: RoomSession) => void;
}) {
  const { colors } = useTheme();
  const [analysis, setAnalysis] = useState<RoomAnalysis | null>(null);
  const [job, setJob] = useState<ReconstructionJob | null>(null);
  const [twin, setTwin] = useState<RoomSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ kind: ScanErrorKind; text: string } | null>(null);

  const start = async (client: SafeTwinApi = api) => {
    setBusy(true);
    setError(null);
    setAnalysis(null);
    setJob(null);
    setTwin(null);
    try {
      const a = await client.analyzeRoom({ useDemo: true });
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
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          onPress={() => start()}
          style={[styles.primary, { backgroundColor: colors.primary, opacity: busy ? 0.7 : 1 }]}
        >
          <Text style={[typography.headline, { color: colors.onPrimary }]}>{scanCopy.useDemo}</Text>
        </Pressable>
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={scanCopy.camera}
          accessibilityState={{ disabled: true }}
          style={[styles.secondary, { borderColor: colors.border }]}
        >
          <Text style={[typography.body, { color: colors.textMuted }]}>{scanCopy.camera}</Text>
        </View>
      </View>

      {steps ? (
        <View style={styles.block} testID="scan-progress">
          {steps.map((s) => (
            <View key={s.key} style={styles.step} accessible accessibilityLabel={`${s.label}: ${s.state}`}>
              <Text style={[typography.body, { color: s.state === 'waiting' ? colors.textMuted : colors.text }]}>
                {GLYPH[s.state]} {s.label}
              </Text>
              {s.source ? <SourceBadge source={s.source} /> : null}
            </View>
          ))}
          <View style={[styles.bar, { backgroundColor: colors.border }]}>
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
              {w}
            </Text>
          ))}
          {busy && !twin ? <ActivityIndicator color={colors.primary} /> : null}
        </View>
      ) : null}

      {error ? (
        <View style={[styles.error, { borderColor: colors.riskHigh }]}>
          <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
            {error.text}
          </Text>
          <View style={styles.objects}>
            {error.kind === 'no_photo' ? (
              <Chip role="button" label={scanCopy.useDemo} selected={false} onPress={() => start()} />
            ) : (
              <>
                <Chip role="button" label={scanCopy.retry} selected={false} onPress={() => start()} />
                <Chip
                  role="button"
                  label={scanCopy.offlineDemo}
                  selected={false}
                  onPress={() => start(new MockSafeTwinApi())}
                />
              </>
            )}
          </View>
        </View>
      ) : null}

      {twin ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onDone(twin)}
          style={[styles.primary, { backgroundColor: colors.primary }]}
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
  secondary: { minHeight: minTouchTarget, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, minHeight: 32 },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6 },
  objects: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  object: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  error: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, gap: spacing.sm },
});
