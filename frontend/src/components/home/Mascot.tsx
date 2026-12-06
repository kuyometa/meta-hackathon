// The heart mascot on Home (#186): a small WebView with its own three.js page (ADR-0004),
// slowly turning. Loaded lazily, after Home has drawn, so app start-up is not slowed. If
// WebGL or the model fails (or takes too long), a still image shows instead.

import { lazy, Suspense, useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

const MASCOT_STILL = require('../../../assets/mascot/mascot-still.png');

// An inline require inside lazy(): Metro runs it only on first render of the 3D view.
const MascotView = lazy(async () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  default: (require('./MascotView') as typeof import('./MascotView')).MascotView,
}));

export const MASCOT_LABEL = 'SafeTwin mascot';
/** Mount the 3D view this long after Home first draws, so start-up is not slowed. */
export const MASCOT_DELAY_MS = 600;
/** Give up on the 3D view after this long and show the still image. */
export const MASCOT_TIMEOUT_MS = 8000;

type Phase = 'waiting' | 'loading' | 'shown' | 'still';

export function Mascot({ size = 150 }: { size?: number }) {
  const [phase, setPhase] = useState<Phase>('waiting');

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
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={MASCOT_LABEL}
      style={[styles.box, { width: size, height: size }]}
      testID="mascot"
    >
      {phase === 'still' ? (
        <Image source={MASCOT_STILL} style={styles.fill} resizeMode="contain" testID="mascot-still" />
      ) : phase === 'waiting' ? null : (
        <Suspense fallback={null}>
          <MascotView visible={phase === 'shown'} onLoaded={() => setPhase('shown')} onFail={() => setPhase('still')} />
        </Suspense>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'center' },
  fill: { flex: 1, width: '100%' },
});
