// The pitch deck's page furniture (#188): faint vertical grid lines, the small blue square
// section mark, thin black rules, headlines ending in a blue dot, and UPPERCASE labels with
// "·" separators. Square corners, no shadows or gradients.

import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

/** Vertical grid lines across the page, behind everything. */
export const GRID_COLUMNS = 6;

export function GridBackdrop() {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="deck-grid">
      <View style={styles.gridRow}>
        {Array.from({ length: GRID_COLUMNS }, (_, i) => (
          <View key={i} style={[styles.gridCol, { borderLeftColor: colors.grid }]} />
        ))}
      </View>
    </View>
  );
}

/** The small blue square that marks a section. */
export function SectionMark({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return <View style={[styles.mark, { backgroundColor: colors.primary }, style]} testID="section-mark" />;
}

/** A thin black rule between sections. */
export function Rule({ accent = false, style }: { accent?: boolean; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return <View style={[styles.rule, { backgroundColor: accent ? colors.primary : colors.rule }, style]} />;
}

/** A headline that ends with the logo's blue dot ("Check your room."). */
export function DotHeadline({
  children,
  big = false,
  style,
}: {
  /** The words, without the final full stop. */
  children: string;
  big?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  const { colors } = useTheme();
  return (
    <Text accessibilityRole="header" style={[big ? typography.display : typography.title, { color: colors.text }, style]}>
      {children}
      <Text style={{ color: colors.primary }}>.</Text>
    </Text>
  );
}

/** A small UPPERCASE label; parts are joined with " · " ("02 · SCAN"). */
export function Overline({ parts, color, style }: { parts: string[]; color?: string; style?: StyleProp<TextStyle> }) {
  const { colors } = useTheme();
  return <Text style={[typography.overline, { color: color ?? colors.textMuted }, style]}>{parts.join(' · ')}</Text>;
}

const styles = StyleSheet.create({
  gridRow: { flex: 1, flexDirection: 'row', paddingHorizontal: 16 },
  gridCol: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth },
  mark: { width: 10, height: 10 },
  rule: { height: 2, alignSelf: 'stretch' },
});
