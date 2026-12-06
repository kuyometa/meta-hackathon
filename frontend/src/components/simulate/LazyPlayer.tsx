import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ModuleRunResult } from '../../api/types';

const SimulatePlayer = lazy(() =>
  import('./SimulatePlayer').then((m) => ({ default: m.SimulatePlayer })),
);

/** The 3D replay, loaded on first use. */
export function LazyPlayer(props: {
  api: SafeTwinApi;
  sessionId: string;
  run: ModuleRunResult;
  height?: number;
  /** #203: the shake ended (or cannot play) / started again. */
  onPlayback?: (state: 'playing' | 'ended') => void;
}) {
  return (
    <Suspense
      fallback={
        <View style={{ height: props.height ?? 320, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator accessibilityLabel="Loading 3D room" />
        </View>
      }
    >
      <SimulatePlayer {...props} />
    </Suspense>
  );
}
