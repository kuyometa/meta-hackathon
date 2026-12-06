import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createSafeTwinApi } from '../api';
import type { SafeTwinApi } from '../api/SafeTwinApi';
import type { Opening, RoomSession } from '../api/types';
import { ObjectCard } from '../components/confirm/ObjectCard';
import { RoomPlan } from '../components/confirm/RoomPlan';
import { addDoor, applyEdit, doorFromTap, hasDoor } from '../components/confirm/twinEdits';
import type { RootTabScreenProps } from '../navigation/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { useSession } from '../state/session';
import { demoTwin } from '../api/demo';
import { GridBackdrop } from '../components/deck/Deck';

export const confirmCopy = {
  title: 'Check the objects',
  intro:
    'Sizes and weights are estimated from typical objects. Adjust only what looks wrong.',
  doorTitle: 'Where is the door?',
  doorBody: 'We could not find a door. Tap where it is, so the simulation can check the way out.',
  confirm: 'Looks right',
  saving: 'Saving…',
};

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const loadDemoTwin = () => Promise.resolve(demoTwin());

function wallName(twin: RoomSession, d: Opening): string {
  const [x, , z] = d.position;
  const w = twin.room.dimensionsM.width;
  if (Math.abs(Math.abs(x) - w / 2) < 1e-6) return x > 0 ? 'right wall' : 'left wall';
  return z > 0 ? 'front wall' : 'back wall';
}

/** Confirm objects (spec §5, #59, ADR-0005), testable without navigation. */
export function ConfirmObjects({
  api,
  loadTwin = loadDemoTwin,
  onConfirmed,
}: {
  api: SafeTwinApi;
  loadTwin?: () => Promise<RoomSession>;
  onConfirmed: (twin: RoomSession) => void;
}) {
  const { colors } = useTheme();
  const [twin, setTwin] = useState<RoomSession | null>(null);
  const [markedDoor, setMarkedDoor] = useState<Opening | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsDoor, setNeedsDoor] = useState(false);
  const { recordTwin } = useSession();

  useEffect(() => {
    let live = true;
    loadTwin().then(
      (t) => {
        if (!live) return;
        setTwin(t);
        setNeedsDoor(!hasDoor(t));
      },
      (e: unknown) => live && setError(String((e as Error)?.message ?? e)),
    );
    return () => {
      live = false;
    };
  }, [loadTwin]);

  const shown = useMemo(
    () => (twin && markedDoor ? addDoor(twin, markedDoor) : twin),
    [twin, markedDoor],
  );

  if (!twin || !shown) {
    return (
      <View style={styles.center}>
        {error ? (
          <Text style={[typography.body, { color: colors.riskHigh }]}>{error}</Text>
        ) : (
          <ActivityIndicator color={colors.primary} accessibilityLabel="Loading objects" />
        )}
      </View>
    );
  }

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await api.saveTwin(shown);
      recordTwin(saved);
      onConfirmed(saved);
    } catch (e) {
      setError(`Could not save: ${String((e as Error)?.message ?? e)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
        {confirmCopy.title}
      </Text>
      <Text style={[typography.body, { color: colors.textMuted }]}>{confirmCopy.intro}</Text>
      <Text style={[typography.caption, { color: colors.textMuted }]}>
        {twin.room.name} · {twin.objects.length} objects · source: {twin.provenance.pipelineSource}
      </Text>

      {needsDoor ? (
        <View style={[styles.section, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Text accessibilityRole="header" style={[typography.headline, { color: colors.text }]}>
            {confirmCopy.doorTitle}
          </Text>
          <Text style={[typography.body, { color: colors.textMuted }]}>
            {markedDoor
              ? `Door marked on the ${wallName(twin, markedDoor)}. Tap again to move it.`
              : confirmCopy.doorBody}
          </Text>
          <RoomPlan twin={shown} onTap={(x, z) => setMarkedDoor(doorFromTap(twin, x, z))} />
        </View>
      ) : null}

      {shown.objects.map((o) => (
        <ObjectCard
          key={o.id}
          object={o}
          onEdit={(edit) => setTwin((t) => (t ? applyEdit(t, o.id, edit) : t))}
        />
      ))}

      {error ? (
        <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
          {error}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy: saving, disabled: saving }}
        disabled={saving}
        onPress={save}
        style={({ pressed }) => [
          styles.primary,
          { backgroundColor: colors.primary, opacity: stateOpacity(pressed, saving) },
        ]}
      >
        <Text style={[typography.headline, { color: colors.onPrimary }]}>
          {saving ? confirmCopy.saving : confirmCopy.confirm}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

export function ConfirmObjectsScreen({ navigation, route }: RootTabScreenProps<'Confirm'>) {
  const { colors } = useTheme();
  const api = useMemo(() => createSafeTwinApi(), []);
  const given = route.params?.twin;
  const loadTwin = useMemo(() => (given ? () => Promise.resolve(clone(given)) : loadDemoTwin), [given]);
  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <GridBackdrop />
      <ConfirmObjects
        key={given?.sessionId ?? 'demo'}
        api={api}
        loadTwin={loadTwin}
        onConfirmed={(t) => navigation.navigate('Simulate', { sessionId: t.sessionId })} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  content: { padding: spacing.md, gap: spacing.md },
  section: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  primary: {
    minHeight: minTouchTarget + 8,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xl,
  },
});
