// Numbered steps in square boxes (#189, #190): 01, 02, 03 … The active one is filled blue,
// done ones are outlined in ink, waiting ones are grey.

import { StyleSheet, Text, View } from 'react-native';

import { spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

export type StepState = 'waiting' | 'active' | 'done';

export function NumberedSteps({ steps, testID }: { steps: { label: string; state: StepState }[]; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.list} testID={testID} accessibilityLiveRegion="polite">
      {steps.map((s, i) => {
        const active = s.state === 'active';
        const done = s.state === 'done';
        return (
          <View
            key={s.label}
            style={[styles.row, { borderTopColor: colors.rule }]}
            accessible
            accessibilityLabel={`${s.label}: ${s.state}`}
          >
            <View
              style={[
                styles.num,
                {
                  borderColor: active ? colors.primary : done ? colors.rule : colors.border,
                  backgroundColor: active ? colors.primary : 'transparent',
                },
              ]}
            >
              <Text style={[typography.label, { color: active ? colors.onPrimary : done ? colors.text : colors.textMuted }]}>
                {String(i + 1).padStart(2, '0')}
              </Text>
            </View>
            <Text style={[typography.body, styles.grow, { color: s.state === 'waiting' ? colors.textMuted : colors.text, fontWeight: active ? '700' : '400' }]}>
              {s.label}
            </Text>
            {done ? <Text style={[typography.label, { color: colors.safe }]}>✓</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1 },
  num: { width: 36, height: 36, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
});
