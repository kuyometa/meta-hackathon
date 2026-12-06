import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Image, Pressable, StyleSheet, Text } from 'react-native';

import type { TwinObject } from '../../api/types';
import { radius, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { revealTimings } from './revealTimings';

export const revealCopy = {
  noPhoto: 'These are the objects found.',
  skip: 'Tap to skip',
};

/**
 * The scanning moment (#129): the photo with each detected object's box fading in,
 * labelled, then a fade out. ≤ 3 s, tap to skip, instant with Reduce Motion.
 */
export function ScanReveal({
  photoUri,
  aspect = 4 / 3,
  objects,
  onDone,
}: {
  photoUri?: string;
  /** Photo width / height (bbox2d is normalised to the photo). */
  aspect?: number;
  objects: TwinObject[];
  onDone: () => void;
}) {
  const { colors } = useTheme();
  const boxes = objects.filter((o) => o.bbox2d);
  // Animated values live as long as the reveal (lazy state, not refs read in render).
  const [fades] = useState(() => boxes.map(() => new Animated.Value(0)));
  const [whole] = useState(() => new Animated.Value(1));
  const finished = useRef(false);
  // Sized in points from the frame (an absolute-fill image drew photos at their own size).
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    onDone();
  };

  useEffect(() => {
    let anim: Animated.CompositeAnimation | null = null;
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (!live) return;
        const t = revealTimings(boxes.length, reduce);
        if (reduce) {
          fades.forEach((f) => f.setValue(1));
          anim = Animated.delay(t.holdMs);
        } else {
          anim = Animated.sequence([
            Animated.stagger(
              t.stepMs,
              fades.map((f) => Animated.timing(f, { toValue: 1, duration: t.fadeInMs, useNativeDriver: true })),
            ),
            Animated.delay(t.holdMs),
            Animated.timing(whole, { toValue: 0, duration: t.fadeOutMs, useNativeDriver: true }),
          ]);
        }
        anim.start(({ finished: ok }) => ok && finish());
      });
    return () => {
      live = false;
      anim?.stop();
    };
    // Runs once per reveal; `finish` reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Detected ${boxes.length} objects. ${revealCopy.skip}`}
      onPress={finish}
      testID="scan-reveal"
    >
      <Animated.View
        style={[styles.frame, { aspectRatio: aspect, borderColor: colors.border, backgroundColor: colors.surface, opacity: whole }]}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setSize((v) => (v && v.width === width && v.height === height ? v : { width, height }));
        }}
      >
        {photoUri ? (
          size ? (
            <Image
              source={{ uri: photoUri }}
              style={{ position: 'absolute', top: 0, left: 0, width: size.width, height: size.height }}
              resizeMode="stretch"
            />
          ) : null
        ) : (
          <Text style={[typography.caption, styles.note, { color: colors.textMuted }]}>{revealCopy.noPhoto}</Text>
        )}
        {boxes.map((o, i) => {
          const b = o.bbox2d!;
          return (
            <Animated.View
              key={o.id}
              pointerEvents="none"
              style={[
                styles.box,
                {
                  left: `${b.x * 100}%`,
                  top: `${b.y * 100}%`,
                  width: `${b.width * 100}%`,
                  height: `${b.height * 100}%`,
                  borderColor: colors.primary,
                  opacity: fades[i],
                },
              ]}
            >
              <Text numberOfLines={1} style={[styles.label, { backgroundColor: colors.primary, color: colors.onPrimary }]}>
                {o.displayName}
              </Text>
            </Animated.View>
          );
        })}
      </Animated.View>
      <Text style={[typography.caption, { color: colors.textMuted, textAlign: 'right' }]}>{revealCopy.skip}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  note: { position: 'absolute', bottom: spacing.xs, left: spacing.sm, right: spacing.sm },
  box: { position: 'absolute', borderWidth: 2, borderRadius: radius.sm },
  label: { alignSelf: 'flex-start', fontSize: 11, fontWeight: '600', paddingHorizontal: 4, overflow: 'hidden' },
});
