import { lazy, Suspense, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { radius, spacing, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

// Both 3D stacks load on first use, so they stay out of app start-up (and Home tests).
// ADR-0004: the WebView viewer (#58, #36) is the primary path; the R3F spike (#38) stays
// the labelled fallback until #36 passes on the device.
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

export function SimulateScreen() {
  const { colors } = useTheme();
  const [renderer, setRenderer] = useState<Renderer>('webview');
  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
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
              <Text
                style={[
                  typography.caption,
                  { color: selected ? colors.onPrimary : colors.text, fontWeight: '600' },
                ]}
              >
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  switcher: {
    flexDirection: 'row',
    margin: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
});
