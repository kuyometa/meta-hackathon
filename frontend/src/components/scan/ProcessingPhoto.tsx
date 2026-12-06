import { useState } from 'react';
import { Image, type ImageSourcePropType, StyleSheet, Text, View } from 'react-native';

import type { TwinObject } from '../../api/types';
import { radius, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

export const processingPhotoCopy = {
  placeholder: 'Bedroom photo',
};

/**
 * The first thing on the processing screen (#197): the room's photo, large, with SAM 3.1's
 * boxes over it once detection is done (only when the boxes belong to this photo).
 * Without a photo it is a plain frame (the bedroom until its copy is bundled).
 */
export function ProcessingPhoto({
  source,
  aspect = 4 / 3,
  label,
  boxes,
}: {
  source: ImageSourcePropType | null;
  /** Photo width / height (bbox2d is normalised to the photo). */
  aspect?: number;
  label: string;
  /** Objects whose bbox2d is drawn over the photo; none drawn when empty. */
  boxes: TwinObject[];
}) {
  const { colors } = useTheme();
  const shown = boxes.filter((o) => o.bbox2d);
  // The frame's measured size, given to the image in points: on the phone an absolute-fill
  // image drew the bundled photo at its own 1280 × 720 size (only a corner of wall showed).
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  return (
    <View
      testID="processing-photo"
      accessible
      accessibilityRole="image"
      accessibilityLabel={shown.length ? `${label}, ${shown.length} objects marked` : label}
      style={[styles.frame, { aspectRatio: aspect, borderColor: colors.border, backgroundColor: colors.surface }]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((s) => (s && s.width === width && s.height === height ? s : { width, height }));
      }}
    >
      {source ? (
        size ? (
          <Image
            source={source}
            style={[styles.photo, { width: size.width, height: size.height }]}
            resizeMode="stretch"
            testID="processing-photo-image"
          />
        ) : null
      ) : (
        <Text style={[typography.caption, styles.note, { color: colors.textMuted }]}>{processingPhotoCopy.placeholder}</Text>
      )}
      {shown.map((o) => {
        const b = o.bbox2d!;
        return (
          <View
            key={o.id}
            pointerEvents="none"
            style={[
              styles.box,
              { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%`, borderColor: colors.primary },
            ]}
          >
            <Text numberOfLines={1} style={[styles.tag, { backgroundColor: colors.primary, color: colors.onPrimary }]}>
              {o.displayName}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  photo: { position: 'absolute', top: 0, left: 0 },
  note: { position: 'absolute', bottom: spacing.xs, left: spacing.sm, right: spacing.sm },
  box: { position: 'absolute', borderWidth: 2, borderRadius: radius.sm },
  tag: { alignSelf: 'flex-start', fontSize: 11, fontWeight: '600', paddingHorizontal: 4, overflow: 'hidden' },
});
