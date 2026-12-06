import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createSafeTwinApi } from '../api';
import type { RoomSession } from '../api/types';
import { ScanFlow, scanCopy } from '../components/scan/ScanFlow';
import type { RootTabScreenProps } from '../navigation/types';
import { spacing, typography } from '../theme/tokens';
import { useSession } from '../state/session';
import { useTheme } from '../theme/useTheme';
import { GridBackdrop } from '../components/deck/Deck';

export function ScanScreen({ navigation, route }: RootTabScreenProps<'Scan'>) {
  const { colors } = useTheme();
  const api = useMemo(() => createSafeTwinApi(), []);
  const { recordTwin } = useSession();
  /** "Looks right" (#189): save the twin as built and go straight to the module picker. */
  const confirm = async (twin: RoomSession) => {
    try {
      const saved = await api.saveTwin(twin);
      recordTwin(saved);
      navigation.navigate('Simulate', { sessionId: saved.sessionId });
    } catch {
      // Saving failed: the confirm screen shows the error and lets the user retry.
      navigation.navigate('Confirm', { twin });
    }
  };
  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <GridBackdrop />
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[typography.title, { color: colors.text }]}>
          {scanCopy.title}
        </Text>
        <ScanFlow
          api={api}
          autoPick={route.params}
          onDone={confirm}
          onEdit={(twin) => navigation.navigate('Confirm', { twin })}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
});
