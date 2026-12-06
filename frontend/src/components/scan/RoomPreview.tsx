// The scan's "Ready." preview (#189): the twin's 3D room, slowly turning. Imported lazily by
// ScanFlow, so the WebView is not loaded before it is needed.

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import type { SafeTwinApi } from '../../api/SafeTwinApi';
import { useTheme } from '../../theme/useTheme';
import { bundledMeshLoadersFor } from '../../viewer/bundledMeshes';
import { viewerRoomFromAssets } from '../../viewer/fromContracts';
import type { ViewerEvent, ViewerObject, ViewerRoom } from '../../viewer/messages';
import { RoomViewer, type RoomViewerHandle } from '../../viewer/RoomViewer';

export function RoomPreview({ api, sessionId, height = 280 }: { api: SafeTwinApi; sessionId: string; height?: number }) {
  const { colors } = useTheme();
  const viewer = useRef<RoomViewerHandle>(null);
  const [scene, setScene] = useState<{ room: ViewerRoom; objects: ViewerObject[] } | null>(null);
  const [ready, setReady] = useState(false);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .getRoomAssets(sessionId)
      .then((assets) => alive && setScene(viewerRoomFromAssets(assets, (url) => api.assetUri(url))))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, sessionId]);

  useEffect(() => {
    if (!ready || !scene) return;
    viewer.current?.loadRoom(scene.room, scene.objects);
  }, [ready, scene]);

  const onEvent = useCallback(
    (e: ViewerEvent) => {
      if (e.type === 'ready') setReady(true);
      else if (e.type === 'loaded' && scene) {
        setShown(true);
        viewer.current?.spin(true);
        // Bundled SAM 3D meshes replace the boxes where the API serves none (offline).
        void (async () => {
          for (const o of scene.objects) {
            const load = !o.mesh ? bundledMeshLoadersFor(sessionId)[o.id] : undefined;
            if (!load) continue;
            try {
              viewer.current?.setMesh(o.id, await load());
            } catch {
              // the box stays
            }
          }
        })();
      }
    },
    [scene, sessionId],
  );

  return (
    <View
      style={[styles.stage, { height, borderColor: colors.rule }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Your room in 3D, turning slowly"
      testID="room-preview"
    >
      <RoomViewer ref={viewer} onEvent={onEvent} />
      {!shown ? (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { borderWidth: 1, overflow: 'hidden' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
