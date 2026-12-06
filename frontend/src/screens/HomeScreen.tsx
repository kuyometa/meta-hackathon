// Home (#188, #202): the mascot with its greeting, a big headline, and three choices. The
// human: "Use the demo room" first and filled; "Scan a room" and "Upload a photo" under it,
// slightly greyed, because a real scan takes 5 to 10 minutes (Scan says so before it starts).

import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DotHeadline, GridBackdrop, Overline, Rule, SectionMark } from '../components/deck/Deck';
import { Mascot } from '../components/home/Mascot';
import type { RootTabScreenProps } from '../navigation/types';
import { minTouchTarget, spacing, stateOpacity, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';

export const homeCopy = {
  name: 'SafeTwin AI',
  /** Without the final full stop: the headline adds a blue dot. */
  headline: 'Feel safer at home',
  scanCta: 'Scan a room',
  uploadCta: 'Upload a photo',
  /** The one place "demo" stays (#202): the human's own label for the bedroom. */
  demoCta: 'Use the demo room',
} as const;

export function HomeScreen({ navigation }: RootTabScreenProps<'Home'>) {
  const { colors } = useTheme();
  const go = (source: 'camera' | 'library' | 'demo') => navigation.navigate('Scan', { source, at: Date.now() });

  return (
    <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: colors.background }]}>
      <GridBackdrop />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.top}>
          <SectionMark />
          <Overline parts={[homeCopy.name]} color={colors.text} />
        </View>

        <View style={styles.mascot}>
          <Mascot />
        </View>

        <DotHeadline big>{homeCopy.headline}</DotHeadline>
        <Rule style={styles.rule} />

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => go('demo')}
            style={({ pressed }) => [styles.button, { backgroundColor: colors.primary, opacity: stateOpacity(pressed) }]}
          >
            <Text style={[typography.headline, { color: colors.onPrimary }]}>{homeCopy.demoCta}</Text>
          </Pressable>
          {/* Still tappable; greyed a little because a real scan takes 5 to 10 minutes. */}
          <View style={styles.pair}>
            {(
              [
                ['camera', homeCopy.scanCta],
                ['library', homeCopy.uploadCta],
              ] as const
            ).map(([source, label]) => (
              <Pressable
                key={source}
                accessibilityRole="button"
                onPress={() => go(source)}
                style={({ pressed }) => [
                  styles.button,
                  styles.secondary,
                  styles.half,
                  { borderColor: colors.textMuted, opacity: pressed ? 0.4 : 0.6 },
                ]}
              >
                <Text style={[typography.headline, { color: colors.textMuted }]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg, paddingTop: spacing.lg },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  mascot: { marginTop: spacing.xl, marginBottom: spacing.lg },
  rule: { marginTop: spacing.lg },
  actions: { marginTop: spacing.lg, gap: spacing.md },
  button: {
    minHeight: minTouchTarget + 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  secondary: { borderWidth: 1 },
  pair: { flexDirection: 'row', gap: spacing.sm },
  half: { flex: 1 },
});
