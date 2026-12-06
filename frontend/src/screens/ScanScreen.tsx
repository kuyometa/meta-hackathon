import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createSafeTwinApi } from '../api';
import { ScanFlow, scanCopy } from '../components/scan/ScanFlow';
import type { RootTabScreenProps } from '../navigation/types';
import { spacing, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { GridBackdrop } from '../components/deck/Deck';

export function ScanScreen({ navigation, route }: RootTabScreenProps<'Scan'>) {
  const { colors } = useTheme();
  const api = useMemo(() => createSafeTwinApi(), []);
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
          onDone={(twin) => navigation.navigate('Confirm', { twin })}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
});
