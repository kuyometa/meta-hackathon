import { useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { minTouchTarget, radius, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { LEVELS, levelOf, type LevelKey } from './scenarios';

const THUMB = 28;

/**
 * The shake intensity, a five-stop slider (#155): drag or tap the track; VoiceOver swipes
 * up and down. React Native core only (no slider package).
 */
export function IntensitySlider({
  value,
  onChange,
  disabled = false,
}: {
  value: LevelKey;
  onChange: (level: LevelKey) => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const index = LEVELS.findIndex((l) => l.key === value);
  const last = LEVELS.length - 1;
  const level = levelOf(value);

  const pick = (locationX: number) => {
    if (disabled || width <= 0) return;
    const i = Math.max(0, Math.min(last, Math.round((locationX / width) * last)));
    if (i !== index) onChange(LEVELS[i].key);
  };

  const step = (d: number) => {
    const i = Math.max(0, Math.min(last, index + d));
    if (i !== index) onChange(LEVELS[i].key);
  };
  const x = width > 0 ? (index / last) * width : 0;

  return (
    <View style={styles.block}>
      <Text style={[typography.headline, { color: colors.text }]}>
        {level.words} shaking
      </Text>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Shake intensity"
        accessibilityValue={{ text: level.words }}
        accessibilityState={{ disabled }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => !disabled && step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        style={[styles.hit, { opacity: disabled ? 0.5 : 1 }]}
        testID="intensity-slider"
        onStartShouldSetResponder={() => !disabled}
        onMoveShouldSetResponder={() => !disabled}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
      >
        <View pointerEvents="none" style={[styles.track, { backgroundColor: colors.surfaceMuted }]}>
          <View style={[styles.fill, { width: x, backgroundColor: colors.primary }]} />
        </View>
        {LEVELS.map((l, i) => (
          <View
            key={l.key}
            pointerEvents="none"
            style={[
              styles.tick,
              { left: width > 0 ? (i / last) * width - 1 : 0, backgroundColor: i <= index ? colors.primary : colors.border },
            ]}
          />
        ))}
        <View
          pointerEvents="none"
          style={[styles.thumb, { left: x - THUMB / 2, backgroundColor: colors.primary, borderColor: colors.background }]}
        />
      </View>
      <View style={styles.labels} pointerEvents="none">
        {LEVELS.map((l, i) => (
          <Text
            key={l.key}
            // One word never breaks mid-word ("Moderate" on a narrow phone): it stays on one
            // line and shrinks a little if needed; only "Very strong" wraps onto two.
            numberOfLines={l.words.includes(' ') ? 2 : 1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            style={[
              typography.caption,
              styles.label,
              { textAlign: i === 0 ? 'left' : i === last ? 'right' : 'center' },
              { color: l.key === value ? colors.text : colors.textMuted, fontWeight: l.key === value ? '700' : '400' },
            ]}
          >
            {l.words}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.xs },
  hit: { height: minTouchTarget, justifyContent: 'center', marginHorizontal: THUMB / 2 },
  track: { height: 6, borderRadius: radius.sm, overflow: 'hidden' },
  fill: { height: 6 },
  tick: { position: 'absolute', width: 2, height: 14, top: (minTouchTarget - 14) / 2 },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    top: (minTouchTarget - THUMB) / 2,
    borderRadius: radius.sm,
    borderWidth: 2,
  },
  labels: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.xs },
  label: { flex: 1 },
});
