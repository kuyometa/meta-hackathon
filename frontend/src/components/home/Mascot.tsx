// The heart mascot on Home (#186): a small WebView with its own three.js page (ADR-0004),
// slowly turning. Loaded lazily, after Home has drawn, so app start-up is not slowed. If
// WebGL or the model fails (or takes too long), a still image shows instead.

import { lazy, Suspense, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

const MASCOT_STILL = require('../../../assets/mascot/mascot-still.png');

// An inline require inside lazy(): Metro runs it only on first render of the 3D view.
const MascotView = lazy(async () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  default: (require('./MascotView') as typeof import('./MascotView')).MascotView,
}));

export const MASCOT_LABEL = 'SafeTwin mascot';
export const MASCOT_HELLO = "Hi! I'm here to help keep your home safe.";
/** Mount the 3D view this long after Home first draws, so start-up is not slowed. */
export const MASCOT_DELAY_MS = 600;
/** Give up on the 3D view after this long and show the still image. */
export const MASCOT_TIMEOUT_MS = 8000;

type Phase = 'waiting' | 'loading' | 'shown' | 'still';

export function Mascot({ size = 150, message = MASCOT_HELLO }: { size?: number; message?: string }) {
  const { colors } = useTheme();
  const [phase, setPhase] = useState<Phase>('waiting');
  const [helloCount, setHelloCount] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setPhase((p) => (p === 'waiting' ? 'loading' : p)), MASCOT_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (phase !== 'loading') return;
    const timer = setTimeout(() => setPhase((p) => (p === 'loading' ? 'still' : p)), MASCOT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="image"
        accessibilityLabel={MASCOT_LABEL}
        accessibilityHint="Says hello"
        onPress={() => setHelloCount((n) => n + 1)}
        style={{ width: size, height: size }}
        testID="mascot"
      >
        {phase === 'still' ? (
          <Image source={MASCOT_STILL} style={styles.fill} resizeMode="contain" testID="mascot-still" />
        ) : phase === 'waiting' ? null : (
          <Suspense fallback={null}>
            <MascotView
              visible={phase === 'shown'}
              helloCount={helloCount}
              onLoaded={() => setPhase('shown')}
              onFail={() => setPhase('still')}
            />
          </Suspense>
        )}
      </Pressable>
      {phase === 'shown' || phase === 'still' ? (
        <View style={styles.bubbleWrap} testID="mascot-hello">
          <View style={[styles.tail, { backgroundColor: colors.surface, borderColor: colors.border }]} />
          <View style={[styles.bubble, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[typography.body, { color: colors.text }]}>{message}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  fill: { flex: 1, width: '100%' },
  bubbleWrap: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  bubble: { flex: 1, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  tail: { width: 12, height: 12, borderLeftWidth: 1, borderBottomWidth: 1, transform: [{ rotate: '45deg' }], marginRight: -7, zIndex: 1 },
});
