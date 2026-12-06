import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ModuleRunResult } from '../../api/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import type { ViewerEvent } from '../../viewer/messages';
import { RoomViewer, type RoomViewerHandle } from '../../viewer/RoomViewer';
import { buildRunScene, expectedMeshes, MESH_WAIT_MS, type RunScene } from '../../viewer/runScene';

export const playerCopy = {
  engine: 'Motion from the physics engine. Red and amber dots mark hazards.',
  shakeOnly: 'This run has no recorded motion: the room shakes, objects stay put.',
  still: 'Red and amber dots mark what to fix.',
};

/**
 * Plays one run in the 3D room (#91): boxes at once, meshes as they arrive, then the
 * run's poses with hazard markers. Play / pause / replay and a tap-to-seek bar.
 */
export function RunPlayer({
  api,
  sessionId,
  run,
  loadersByUrl,
  height = 320,
  onPlayback,
}: {
  api: SafeTwinApi;
  /** #203: `ended` when the shake has played to the end (or cannot play); `playing` on replay. */
  onPlayback?: (state: 'playing' | 'ended') => void;
  sessionId: string;
  run: ModuleRunResult;
  loadersByUrl?: Record<string, () => Promise<string>>;
  height?: number;
}) {
  const { colors } = useTheme();
  const viewer = useRef<RoomViewerHandle>(null);
  const [scene, setScene] = useState<RunScene | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [barWidth, setBarWidth] = useState(1);
  const streamToken = useRef(0);
  /** Meshes loaded or failed so far, and whether the shake has started (#136). */
  const settled = useRef(0);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    // Parents key this component by run, so a new run mounts a fresh player.
    let live = true;
    buildRunScene(api, sessionId, run, loadersByUrl).then(
      (s) => live && setScene(s),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [api, sessionId, run, loadersByUrl]);

  // The shake starts once every mesh has loaded or failed, so GLB parsing doesn't stall
  // it; after MESH_WAIT_MS it starts anyway with boxes for the rest.
  const start = useCallback(() => {
    if (!scene || started) return;
    setStarted(true);
    viewer.current?.play(scene.poses); // `fps` events report `playing` back
  }, [scene, started]);

  // Room goes to the page once both exist; the shake waits for the meshes.
  useEffect(() => {
    if (!ready || !scene) return;
    streamToken.current += 1;
    settled.current = 0;
    viewer.current?.loadRoom(scene.room, scene.objects);
  }, [ready, scene]);

  useEffect(() => {
    if (!ready || !scene || started) return;
    // No meshes: start on the next tick; otherwise this is the fallback deadline.
    const timer = setTimeout(start, expectedMeshes(scene) === 0 ? 0 : MESH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [ready, scene, started, start]);

  const meshSettled = useCallback(() => {
    settled.current += 1;
    if (scene && settled.current >= expectedMeshes(scene)) start();
  }, [scene, start]);

  const onEvent = useCallback(
    (e: ViewerEvent) => {
      if (e.type === 'ready') setReady(true);
      else if (e.type === 'fps') {
        setT(e.t);
        setPlaying(e.playing);
      } else if (e.type === 'ended') {
        setPlaying(false);
        onPlayback?.('ended');
      }
      else if (e.type === 'mesh') meshSettled();
      else if (e.type === 'loaded' && scene) {
        const token = ++streamToken.current;
        (async () => {
          for (const m of scene.meshStream) {
            if (token !== streamToken.current) return;
            try {
              const uri = await m.load();
              if (token === streamToken.current) viewer.current?.setMesh(m.objectId, uri);
            } catch {
              // the box stays; the viewer is still complete
              if (token === streamToken.current) meshSettled();
            }
          }
        })();
      }
    },
    [scene, meshSettled, onPlayback],
  );

  // No replay to wait for: the advice still comes (#203).
  useEffect(() => {
    if (error) onPlayback?.('ended');
  }, [error, onPlayback]);

  const duration = scene?.poses.durationSec ?? 0;
  const progress = duration > 0 ? Math.min(1, t / duration) : 0;
  const toggle = () => {
    if (playing) viewer.current?.pause();
    else {
      viewer.current?.play();
      onPlayback?.('playing');
    }
    setPlaying(!playing);
  };
  const replay = () => {
    viewer.current?.seek(0);
    viewer.current?.play();
    setPlaying(true);
    onPlayback?.('playing');
  };
  const seek = (x: number) => {
    const target = Math.max(0, Math.min(duration, (x / barWidth) * duration));
    viewer.current?.seek(target);
    setT(target);
  };

  return (
    <View style={styles.block}>
      <View style={[styles.stage, { height, borderColor: colors.border }]}>
        <RoomViewer ref={viewer} onEvent={onEvent} />
        {!started && !error ? (
          <View style={styles.overlay} pointerEvents="none">
            <ActivityIndicator
              color={colors.primary}
              accessibilityLabel={scene ? 'Loading 3D models' : 'Loading 3D room'}
            />
          </View>
        ) : null}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={[typography.caption, { color: colors.riskHigh }]}>
          3D replay unavailable: {error}
        </Text>
      ) : (
        <Text style={[typography.caption, { color: colors.textMuted }]}>
          {scene?.still ? playerCopy.still : scene?.enginePoses === false ? playerCopy.shakeOnly : playerCopy.engine}
        </Text>
      )}
      {/* A rule check is a still room: no playback controls (#168). */}
      <View style={scene?.still ? styles.hidden : styles.block}>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={`Playback position ${t.toFixed(1)} of ${duration.toFixed(1)} seconds`}
        onLayout={(e: LayoutChangeEvent) => setBarWidth(Math.max(1, e.nativeEvent.layout.width))}
        onPress={(e) => seek(e.nativeEvent.locationX)}
        style={styles.barHit}
      >
        <View style={[styles.bar, { backgroundColor: colors.surfaceMuted }]}>
          <View style={[styles.fill, { backgroundColor: colors.primary, width: `${progress * 100}%` }]} />
        </View>
      </Pressable>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          disabled={!started}
          onPress={toggle}
          style={({ pressed }) => [styles.button, { backgroundColor: colors.primary, opacity: stateOpacity(pressed, !started) }]}
        >
          <Text style={[typography.body, { color: colors.onPrimary, fontWeight: '600' }]}>
            {playing ? 'Pause' : 'Play'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!started}
          onPress={replay}
          style={({ pressed }) => [styles.button, { borderColor: colors.primary, borderWidth: 1, opacity: stateOpacity(pressed, !started) }]}
        >
          <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>Replay</Text>
        </Pressable>
        <Text style={[typography.caption, { color: colors.textMuted }]}>
          {t.toFixed(1)} / {duration.toFixed(1)} s
        </Text>
      </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.xs },
  hidden: { display: 'none' },
  stage: { borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  barHit: { minHeight: 32, justifyContent: 'center' },
  bar: { height: 6, borderRadius: radius.sm, overflow: 'hidden' },
  fill: { height: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  button: { minHeight: minTouchTarget, minWidth: 96, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
