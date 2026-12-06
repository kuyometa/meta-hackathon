// "What do you want to check?" (#189): Earthquake as the biggest card, Child Safety and
// Wheelchair Accessibility medium, the coming-soon modules small and grey. Each available
// module has a small line logo (ModuleLogo).

import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SafetyModuleSummary } from '../../api/types';
import { spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { DotHeadline, Overline } from '../deck/Deck';
import { plainDashes } from '../text/plainDashes';
import { ModuleLogo } from './ModuleLogo';

export const pickerCopy = { title: 'What do you want to check' } as const;

export function moduleLabel(m: SafetyModuleSummary): string {
  return m.status === 'beta' ? `${plainDashes(m.title)} · Beta` : plainDashes(m.title);
}

function ModuleCard({
  m,
  selected,
  big,
  onPress,
}: {
  m: SafetyModuleSummary;
  selected: boolean;
  big: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={moduleLabel(m)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        big ? styles.big : styles.half,
        {
          borderColor: selected ? colors.primary : colors.rule,
          borderWidth: selected ? 2 : 1,
          backgroundColor: selected ? colors.primarySoft : colors.background,
          opacity: stateOpacity(pressed),
        },
      ]}
    >
      <ModuleLogo id={m.id} size={big ? 56 : 44} />
      <View style={styles.words}>
        {m.status === 'beta' ? <Overline parts={['Beta']} /> : null}
        <Text style={[big ? typography.title : typography.headline, { color: colors.text }]}>{plainDashes(m.title)}</Text>
      </View>
    </Pressable>
  );
}

export function ModulePicker({
  modules,
  selectedId,
  onPick,
}: {
  modules: SafetyModuleSummary[];
  selectedId: string;
  onPick: (id: SafetyModuleSummary['id']) => void;
}) {
  const { colors } = useTheme();
  const open = modules.filter((m) => m.status !== 'coming_soon');
  const [first, ...rest] = open;
  const soon = modules.filter((m) => m.status === 'coming_soon');
  return (
    <View style={styles.block} testID="module-picker">
      <Overline parts={['03', 'Modules']} />
      <DotHeadline>{pickerCopy.title}</DotHeadline>
      {first ? <ModuleCard m={first} big selected={first.id === selectedId} onPress={() => onPick(first.id)} /> : null}
      <View style={styles.row}>
        {rest.map((m) => (
          <ModuleCard key={m.id} m={m} big={false} selected={m.id === selectedId} onPress={() => onPick(m.id)} />
        ))}
      </View>
      {soon.length ? (
        <View style={styles.soonGrid}>
          {soon.map((m) => (
            <View
              key={m.id}
              accessible
              accessibilityLabel={`${m.title}, coming soon`}
              accessibilityState={{ disabled: true }}
              style={[styles.soon, { borderColor: colors.border, backgroundColor: colors.surfaceMuted }]}
            >
              <Text style={[typography.caption, { color: colors.textMuted }]} numberOfLines={2}>
                {plainDashes(m.title)}
              </Text>
              <Text style={[typography.overline, styles.soonTag, { color: colors.textMuted }]}>Coming soon</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.md },
  card: { padding: spacing.md, gap: spacing.sm },
  big: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.lg },
  half: { flex: 1 },
  words: { flexShrink: 1, gap: 2 },
  row: { flexDirection: 'row', gap: spacing.sm },
  soonGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  soon: { width: '32%', minHeight: 56, padding: spacing.xs, borderWidth: 1, justifyContent: 'space-between' },
  soonTag: { fontSize: 9, letterSpacing: 1 },
});
