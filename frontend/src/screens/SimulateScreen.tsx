import { lazy, Suspense } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '../theme/useTheme';

// Loaded on first visit, so the GL stack stays out of app start-up (and Home tests).
const RoomScene = lazy(() =>
  import('../scene/RoomScene').then((m) => ({ default: m.RoomScene })),
);

export function SimulateScreen() {
  const { colors } = useTheme();
  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <Suspense
        fallback={
          <View style={styles.center}>
            <ActivityIndicator color={colors.primary} accessibilityLabel="Loading 3D room" />
          </View>
        }
      >
        <RoomScene />
      </Suspense>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
