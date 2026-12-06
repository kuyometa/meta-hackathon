import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Mascot } from '../components/home/Mascot';
import type { RootTabScreenProps } from '../navigation/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

// Copy from spec §5.1 and §12.
export const homeCopy = {
  name: 'SafeTwin AI',
  tagline: 'One scan. Endless scenarios. A safer tomorrow.',
  headline: 'Scan your space. See the risk. Prevent the injury.',
  sub: 'Scan a room or try the demo. SafeTwin finds what could hurt you or your family, and helps you fix it.',
  boundary:
    'SafeTwin is a prevention awareness tool. It is not a medical, structural or professional safety assessment.',
  scanCta: 'Scan a room',
  demoCta: 'Try the demo room',
} as const;

export function HomeScreen({ navigation }: RootTabScreenProps<'Home'>) {
  const { colors } = useTheme();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Mascot />
        <Text style={[typography.caption, styles.name, { color: colors.primary }]}>
          {homeCopy.name}
        </Text>
        <Text style={[typography.body, { color: colors.textMuted }]}>{homeCopy.tagline}</Text>

        <Text accessibilityRole="header" style={[typography.title, styles.headline, { color: colors.text }]}>
          {homeCopy.headline}
        </Text>
        <Text style={[typography.body, { color: colors.textMuted }]}>{homeCopy.sub}</Text>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('Scan')}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: colors.primary, opacity: stateOpacity(pressed) },
            ]}
          >
            <Text style={[typography.headline, { color: colors.onPrimary }]}>{homeCopy.scanCta}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('Confirm')}
            style={({ pressed }) => [
              styles.button,
              styles.secondary,
              { borderColor: colors.primary, opacity: stateOpacity(pressed) },
            ]}
          >
            <Text style={[typography.headline, { color: colors.primary }]}>{homeCopy.demoCta}</Text>
          </Pressable>
        </View>

        <View style={[styles.note, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[typography.caption, { color: colors.textMuted }]}>{homeCopy.boundary}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: spacing.lg, paddingTop: spacing.xl },
  name: { fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  headline: { marginTop: spacing.xl, marginBottom: spacing.sm },
  actions: { marginTop: spacing.xl, gap: spacing.md },
  button: {
    minHeight: minTouchTarget + 8,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  secondary: { borderWidth: 2 },
  note: { marginTop: spacing.xl, padding: spacing.md, borderRadius: radius.md, borderWidth: 1 },
});
