import { lazy, Suspense, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createSafeTwinApi } from '../api';
import { DEMO_SESSION_ID } from '../api/demo';
import type { SafeTwinApi } from '../api/SafeTwinApi';
import type { ModuleRunRequest, ModuleRunResult } from '../api/types';
import { SimulateFlow } from '../components/simulate/SimulateFlow';
import type { RootTabScreenProps } from '../navigation/types';
import { minTouchTarget, radius, spacing, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { GridBackdrop } from '../components/deck/Deck';

// Both 3D stacks load on first use, so they stay out of app start-up (and tests).
// ADR-0004: the WebView viewer (#58, #36) is the primary path; the R3F spike (#38) stays
// a labelled fallback behind the debug toggle until #36 passes on the device.
const RoomPlayback = lazy(() =>
  import('../viewer/RoomPlayback').then((m) => ({ default: m.RoomPlayback })),
);
const RoomScene = lazy(() =>
  import('../scene/RoomScene').then((m) => ({ default: m.RoomScene })),
);

type Renderer = 'webview' | 'r3f';

const RENDERERS: { id: Renderer; label: string }[] = [
  { id: 'webview', label: 'WebView viewer' },
  { id: 'r3f', label: 'R3F (fallback)' },
];

export const simulateScreenCopy = { title: 'Simulate', debug: '3D view (debug)' };

function Debug3D() {
  const { colors } = useTheme();
  const [renderer, setRenderer] = useState<Renderer>('webview');
  return (
    <View style={styles.debug}>
      <View style={[styles.switcher, { borderColor: colors.border }]} accessibilityRole="tablist">
        {RENDERERS.map((r) => {
          const selected = r.id === renderer;
          return (
            <Pressable
              key={r.id}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setRenderer(r.id)}
              style={[styles.segment, selected && { backgroundColor: colors.primary }]}
            >
              <Text style={[typography.caption, { color: selected ? colors.onPrimary : colors.text, fontWeight: '600' }]}>
                {r.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Suspense
        fallback={
          <View style={styles.center}>
            <ActivityIndicator color={colors.primary} accessibilityLabel="Loading 3D room" />
          </View>
        }
      >
        {renderer === 'webview' ? <RoomPlayback /> : <RoomScene />}
      </Suspense>
    </View>
  );
}

/** Simulate (spec §5 steps 5–6, #91), testable without navigation. */
export function Simulate({
  api,
  sessionId = DEMO_SESSION_ID,
  onSeeWhatHelps,
  showDevTools = __DEV__,
}: {
  api: SafeTwinApi;
  sessionId?: string;
  onSeeWhatHelps: (request: ModuleRunRequest, run: ModuleRunResult) => void;
  /**
   * The 3D debug panel (renderer and scene switchers, FPS and load stats). Development
   * builds only: the release app (#120) shows the clean flow (#141).
   */
  showDevTools?: boolean;
}) {
  const { colors } = useTheme();
  const [show3d, setShow3d] = useState(false);
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
        {simulateScreenCopy.title}
      </Text>
      <SimulateFlow api={api} sessionId={sessionId} onSeeWhatHelps={onSeeWhatHelps} />
      {showDevTools ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: show3d }}
          onPress={() => setShow3d((v) => !v)}
          style={[styles.debugToggle, { borderColor: colors.border }]}
        >
          <Text style={[typography.caption, { color: colors.textMuted }]}>
            {show3d ? 'Hide ' : 'Show '}
            {simulateScreenCopy.debug}
          </Text>
        </Pressable>
      ) : null}
      {showDevTools && show3d ? <Debug3D /> : null}
    </ScrollView>
  );
}

export function SimulateScreen({ route, navigation }: RootTabScreenProps<'Simulate'>) {
  const { colors } = useTheme();
  const api = useMemo(() => createSafeTwinApi(), []);
  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <GridBackdrop />
      <Simulate
        api={api}
        sessionId={route.params?.sessionId}
        onSeeWhatHelps={(request, run) => navigation.navigate('Agent', { request, run })}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  debugToggle: { minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  debug: { height: 560, gap: spacing.sm },
  switcher: { flexDirection: 'row', borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
});
