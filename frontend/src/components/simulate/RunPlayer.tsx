import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ModuleRunResult } from '../../api/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import type { ViewerEvent } from '../../viewer/messages';
import { RoomViewer, type RoomViewerHandle } from '../../viewer/RoomViewer';
import { buildRunScene, type RunScene } from '../../viewer/runScene';

export const playerCopy = {
  engine: 'Motion from the physics engine. Red and amber dots mark hazards.',
  shakeOnly: 'This run has no recorded motion: the room shakes, objects stay put.',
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
}: {
  api: SafeTwinApi;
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

  // Room and poses go to the page once both exist; playback starts right away.
  useEffect(() => {
    if (!ready || !scene) return;
    streamToken.current += 1;
    viewer.current?.loadRoom(scene.room, scene.objects);
    viewer.current?.play(scene.poses); // `fps` events report `playing` back
  }, [ready, scene]);

  const onEvent = useCallback(
    (e: ViewerEvent) => {
      if (e.type === 'ready') setReady(true);
      else if (e.type === 'fps') {
        setT(e.t);
        setPlaying(e.playing);
      } else if (e.type === 'ended') setPlaying(false);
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
            }
          }
        })();
      }
    },
    [scene],
  );

  const duration = scene?.poses.durationSec ?? 0;
  const progress = duration > 0 ? Math.min(1, t / duration) : 0;
  const toggle = () => {
    if (playing) viewer.current?.pause();
    else viewer.current?.play();
    setPlaying(!playing);
  };
  const replay = () => {
    viewer.current?.seek(0);
    viewer.current?.play();
    setPlaying(true);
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
        {!scene && !error ? (
          <View style={styles.overlay} pointerEvents="none">
            <ActivityIndicator color={colors.primary} accessibilityLabel="Loading 3D room" />
          </View>
        ) : null}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={[typography.caption, { color: colors.riskHigh }]}>
          3D replay unavailable: {error}
        </Text>
      ) : (
        <Text style={[typography.caption, { color: colors.textMuted }]}>
          {scene?.enginePoses === false ? playerCopy.shakeOnly : playerCopy.engine}
        </Text>
      )}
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
          disabled={!scene}
          onPress={toggle}
          style={({ pressed }) => [styles.button, { backgroundColor: colors.primary, opacity: stateOpacity(pressed, !scene) }]}
        >
          <Text style={[typography.body, { color: colors.onPrimary, fontWeight: '600' }]}>
            {playing ? 'Pause' : 'Play'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!scene}
          onPress={replay}
          style={({ pressed }) => [styles.button, { borderColor: colors.primary, borderWidth: 1, opacity: stateOpacity(pressed, !scene) }]}
        >
          <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>Replay</Text>
        </Pressable>
        <Text style={[typography.caption, { color: colors.textMuted }]}>
          {t.toFixed(1)} / {duration.toFixed(1)} s
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.xs },
  stage: { borderWidth: 1, borderRadius: radius.md, overflow: 'hidden' },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  barHit: { minHeight: 32, justifyContent: 'center' },
  bar: { height: 6, borderRadius: radius.sm, overflow: 'hidden' },
  fill: { height: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  button: { minHeight: minTouchTarget, minWidth: 96, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
