import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import type { RoomSession } from '../../api/types';
import { radius, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { Chip } from './Chip';

const MAX_HEIGHT = 320;

/** Room frame (x across, z down the plan) → plan pixels and back. */
export function planScale(roomW: number, roomL: number, boxW: number): number {
  return Math.min(boxW / roomW, MAX_HEIGHT / roomL);
}

export const WALL_TAPS: { label: string; at: (w: number, l: number) => [number, number] }[] = [
  { label: 'Back wall', at: (_w, l) => [0, -l / 2] },
  { label: 'Front wall', at: (_w, l) => [0, l / 2] },
  { label: 'Left wall', at: (w) => [-w / 2, 0] },
  { label: 'Right wall', at: (w) => [w / 2, 0] },
];

/**
 * Top-down plan of the twin. One tap marks the door (ADR-0005: no measuring); the wall
 * buttons below do the same for screen-reader users.
 */
export function RoomPlan({
  twin,
  onTap,
}: {
  twin: RoomSession;
  /** Room-frame point (metres). */
  onTap: (x: number, z: number) => void;
}) {
  const { colors } = useTheme();
  const [boxW, setBoxW] = useState(0);
  const { width: w, length: l } = twin.room.dimensionsM;
  const s = boxW > 0 ? planScale(w, l, boxW) : 0;

  const onLayout = (e: LayoutChangeEvent) => setBoxW(e.nativeEvent.layout.width);
  const onPress = (e: GestureResponderEvent) => {
    if (s <= 0) return;
    const { locationX, locationY } = e.nativeEvent;
    onTap(locationX / s - w / 2, locationY / s - l / 2);
  };

  return (
    <View style={styles.wrap}>
      <View testID="room-plan-area" onLayout={onLayout} style={styles.measure}>
        {s > 0 ? (
          <Pressable
            testID="room-plan"
            accessibilityLabel="Room plan. Tap where the door is."
            accessibilityHint="Or use the wall buttons below."
            onPress={onPress}
            style={[
              styles.room,
              { width: w * s, height: l * s, borderColor: colors.text, backgroundColor: colors.surface },
            ]}
          >
            {twin.objects.map((o) => {
              const fw = o.dimensionsM.width * s;
              const fd = o.dimensionsM.depth * s;
              const [x, , z] = o.transform.position;
              return (
                <View
                  key={o.id}
                  testID={`plan-${o.id}`}
                  pointerEvents="none"
                  style={[
                    styles.object,
                    {
                      left: (x + w / 2) * s - fw / 2,
                      top: (z + l / 2) * s - fd / 2,
                      width: Math.max(fw, 2),
                      height: Math.max(fd, 2),
                      borderColor: colors.textMuted,
                      // Thicker edge = the front (local +z), so a turn is visible.
                      borderBottomWidth: 3,
                      borderBottomColor: colors.text,
                      transform: [{ rotate: `${-o.transform.rotation[1]}rad` }],
                    },
                  ]}
                />
              );
            })}
            {twin.openings.map((op) => {
              const [x, , z] = op.position;
              const onSide = Math.abs(Math.abs(x) - w / 2) < Math.abs(Math.abs(z) - l / 2);
              const len = op.widthM * s;
              return (
                <View
                  key={op.id}
                  pointerEvents="none"
                  testID={`opening-${op.id}`}
                  style={[
                    styles.opening,
                    {
                      backgroundColor: op.kind === 'door' ? colors.primary : colors.textMuted,
                      left: (x + w / 2) * s - (onSide ? 3 : len / 2),
                      top: (z + l / 2) * s - (onSide ? len / 2 : 3),
                      width: onSide ? 6 : len,
                      height: onSide ? len : 6,
                    },
                  ]}
                />
              );
            })}
          </Pressable>
        ) : null}
      </View>
      <Text style={[typography.caption, { color: colors.textMuted }]}>
        Seen from above; the thick edge is each object’s front. Or pick the wall:
      </Text>
      <View style={styles.chips}>
        {WALL_TAPS.map((t) => (
          <Chip
            key={t.label}
            label={t.label}
            selected={false}
            role="button"
            onPress={() => onTap(...t.at(w, l))}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  measure: { alignItems: 'center', alignSelf: 'stretch' },
  room: { borderWidth: 3, borderRadius: radius.sm },
  object: { position: 'absolute', borderWidth: 1, borderRadius: radius.sm },
  opening: { position: 'absolute', borderRadius: radius.sm / 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
});
