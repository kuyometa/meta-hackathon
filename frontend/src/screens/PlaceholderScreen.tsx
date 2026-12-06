import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { spacing, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { GridBackdrop } from '../components/deck/Deck';

interface Props {
  title: string;
  description: string;
}

export function PlaceholderScreen({ title, description }: Props) {
  const { colors } = useTheme();
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <GridBackdrop />
      <Text accessibilityRole="header" style={[typography.headline, { color: colors.text }]}>
        {title}
      </Text>
      <Text style={[typography.body, styles.body, { color: colors.textMuted }]}>
        {description}
      </Text>
      <Text style={[typography.caption, { color: colors.textMuted }]}>Coming soon.</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  body: { marginVertical: spacing.sm, textAlign: 'center' },
});
