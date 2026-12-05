// Whole-room 3D playback in the WebView viewer (#36, from the #58 spike). Loads a scene
// (demo room through SafeTwinApi, or the synthetic spike), shows boxes at once and
// swaps in GLBs as they load, and reports what the PR needs: GLB load time, FPS during
// the shake, memory warnings and errors.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';

import { createSafeTwinApi } from '../api';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import type { ViewerEvent } from './messages';
import { RoomViewer, type RoomViewerHandle } from './RoomViewer';
import { bundledMeshLoaders } from './bundledMeshes';
import { loadDemoRoomScene, realDemoRoomScene, spikeScene, type ViewerScene } from './scenes';

type SceneId = 'room' | 'fixtures' | 'spike';

const SCENES: { id: SceneId; label: string }[] = [
  { id: 'room', label: 'Demo room' },
  { id: 'fixtures', label: 'Fixtures' },
  { id: 'spike', label: 'Spike' },
];

function loadScene(id: SceneId, api: ReturnType<typeof createSafeTwinApi>): Promise<ViewerScene> {
  if (id === 'room') return realDemoRoomScene(api, bundledMeshLoaders);
  if (id === 'fixtures') return loadDemoRoomScene(api);
  return Promise.resolve(spikeScene());
}

interface Stats {
  mountToReadyMs?: number;
  bootMs?: number;
  boxesMs?: number;
  meshPending: number;
  meshLoaded: number;
  meshFailed: number;
  meshesMs?: number;
  triangles?: number;
  gpu?: string;
  fps: number;
  t: number;
  playing: boolean;
  /** FPS samples (0.5 s windows) taken while playing. */
  playFps: number[];
  errors: number;
  lastError?: string;
  memoryWarnings: number;
}

const initialStats: Stats = {
  meshPending: 0,
  meshLoaded: 0,
  meshFailed: 0,
  fps: 0,
  t: 0,
  playing: false,
  playFps: [],
  errors: 0,
  memoryWarnings: 0,
};

export function RoomPlayback() {
  const { colors } = useTheme();
  const api = useMemo(() => createSafeTwinApi(), []);
  const viewer = useRef<RoomViewerHandle>(null);
  const mountedAt = useRef(0);
  const posesSent = useRef(false);
  const pageReady = useRef(false);
  const [sceneId, setSceneId] = useState<SceneId>('room');
  /** Collapsed by default so the room stays visible on a phone; one line of key numbers. */
  const [showStats, setShowStats] = useState(false);
  /** Bumped per loadRoom, so a mesh stream for an old room stops. */
  const streamToken = useRef(0);
  const [scene, setScene] = useState<ViewerScene | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats>(initialStats);
  const [barWidth, setBarWidth] = useState(1);

  useEffect(() => {
    mountedAt.current = Date.now();
    const sub = AppState.addEventListener('memoryWarning', () =>
      setStats((s) => ({ ...s, memoryWarnings: s.memoryWarnings + 1 })),
    );
    return () => sub.remove();
  }, []);

  // Load the chosen scene's data (async for the demo room, which goes through the API).
  useEffect(() => {
    let cancelled = false;
    const load = loadScene(sceneId, api);
    load.then(
      (s) => !cancelled && setScene(s),
      (err: unknown) => !cancelled && setLoadError(String(err instanceof Error ? err.message : err)),
    );
    return () => {
      cancelled = true;
    };
  }, [api, sceneId]);

  const sendRoom = useCallback((s: ViewerScene) => {
    posesSent.current = false;
    streamToken.current += 1; // stop streaming meshes into the previous room
    setStats((prev) => ({
      ...initialStats,
      mountToReadyMs: prev.mountToReadyMs,
      bootMs: prev.bootMs,
      gpu: prev.gpu,
      memoryWarnings: prev.memoryWarnings,
    }));
    viewer.current?.loadRoom(s.room, s.objects);
  }, []);

  // Push the scene into the page once both exist (and again after a scene switch).
  useEffect(() => {
    if (scene && pageReady.current) sendRoom(scene);
  }, [scene, sendRoom]);

  const onEvent = useCallback(
    (e: ViewerEvent) => {
      switch (e.type) {
        case 'ready':
          // Also after a WebView reload: the page starts empty again.
          pageReady.current = true;
          if (scene) sendRoom(scene);
          setStats((s) => ({
            ...s,
            mountToReadyMs: Date.now() - mountedAt.current,
            bootMs: e.bootMs,
            gpu: `${e.gpu} · WebGL${e.webgl2 ? '2' : '1'} · three r${e.threeRevision}`,
          }));
          break;
        case 'loaded': {
          const stream = scene?.meshStream ?? [];
          setStats((s) => ({ ...s, boxesMs: e.ms, meshPending: e.meshPending + stream.length }));
          // Bundled GLBs: read one, hand it to the page, then the next (one in memory).
          const token = ++streamToken.current;
          (async () => {
            for (const m of stream) {
              if (token !== streamToken.current) return;
              try {
                const uri = await m.load();
                if (token !== streamToken.current) return;
                viewer.current?.setMesh(m.objectId, uri);
              } catch (err) {
                setStats((s) => ({
                  ...s,
                  meshFailed: s.meshFailed + 1,
                  errors: s.errors + 1,
                  lastError: `bundled mesh ${m.objectId}: ${String(err)}`,
                }));
              }
            }
          })();
          break;
        }
        case 'mesh':
          setStats((s) => ({
            ...s,
            meshLoaded: s.meshLoaded + (e.ok ? 1 : 0),
            meshFailed: s.meshFailed + (e.ok ? 0 : 1),
          }));
          break;
        case 'meshesDone':
          setStats((s) => ({ ...s, meshesMs: e.ms, triangles: e.triangles }));
          break;
        case 'fps':
          setStats((s) => ({
            ...s,
            fps: e.fps,
            t: e.t,
            playing: e.playing,
            playFps: e.playing ? [...s.playFps, e.fps] : s.playFps,
          }));
          break;
        case 'ended':
          setStats((s) => {
            console.log('[viewer-report]', JSON.stringify({ ...s, playFps: summarize(s.playFps) }));
            return { ...s, t: e.t, playing: false };
          });
          break;
        case 'error':
          console.warn('[viewer]', e.message, e.detail ?? '');
          setStats((s) => ({
            ...s,
            errors: s.errors + 1,
            lastError: e.detail ? `${e.message}: ${e.detail}` : e.message,
          }));
          break;
      }
    },
    [scene, sendRoom],
  );

  const chooseScene = (id: SceneId) => {
    if (id === sceneId) return;
    setScene(null);
    setLoadError(null);
    setSceneId(id);
  };

  const duration = scene?.poses.durationSec ?? 1;
  const play = () => {
    if (!scene) return;
    viewer.current?.play(posesSent.current ? undefined : scene.poses);
    posesSent.current = true;
    setStats((s) => ({ ...s, playing: true }));
  };
  const pause = () => {
    viewer.current?.pause();
    setStats((s) => ({ ...s, playing: false }));
  };
  const replay = () => {
    viewer.current?.seek(0);
    setStats((s) => ({ ...s, playFps: [] }));
    play();
  };
  const seekTo = (x: number) => {
    if (!posesSent.current) return;
    viewer.current?.seek((x / barWidth) * duration);
  };

  const summary = summarize(stats.playFps);
  const progress = Math.min(1, stats.t / duration);
  const caption = [typography.caption, { color: colors.textMuted }];

  return (
    <View style={styles.fill}>
      <View style={styles.fill} accessibilityLabel="3D room view. Drag to orbit, pinch to zoom.">
        <RoomViewer ref={viewer} onEvent={onEvent} />
      </View>

      <View style={[styles.scenes, { borderColor: colors.border, backgroundColor: colors.surface }]}>
        {SCENES.map(({ id, label }) => {
          const selected = id === sceneId;
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => chooseScene(id)}
              style={[styles.sceneButton, selected && { backgroundColor: colors.primary }]}
            >
              <Text style={[typography.caption, { color: selected ? colors.onPrimary : colors.text }]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.hud, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showStats }}
          accessibilityLabel={showStats ? 'Hide details' : 'Show details'}
          onPress={() => setShowStats((v) => !v)}
          style={styles.statsToggle}
        >
          <Text style={[typography.caption, styles.grow, { color: colors.text }]} numberOfLines={1}>
            t = {stats.t.toFixed(2)} s · {stats.fps} FPS · GLB {stats.meshLoaded}/{stats.meshPending}
            {stats.meshesMs !== undefined ? ` in ${stats.meshesMs} ms` : ''} · errors {stats.errors}
          </Text>
          <Text style={[typography.caption, { color: colors.primary, fontWeight: '600' }]}>
            {showStats ? 'Less ▾' : 'More ▸'}
          </Text>
        </Pressable>
        {showStats ? (
          <>
        {scene ? (
          <View style={styles.badges}>
            {scene.badges.map((b) => (
              <Text
                key={b}
                style={[typography.caption, styles.badge, { color: colors.text, borderColor: colors.border }]}
              >
                {b}
              </Text>
            ))}
          </View>
        ) : loadError ? (
          <Text style={[typography.caption, { color: colors.riskHigh }]} numberOfLines={3}>
            Could not load the room: {loadError}
          </Text>
        ) : (
          <ActivityIndicator color={colors.primary} accessibilityLabel="Loading room data" />
        )}
        <Text style={caption}>
          t = {stats.t.toFixed(2)} s · {stats.fps} FPS
          {summary ? ` · playback min ${summary.min} / avg ${summary.avg}` : ''} · errors:{' '}
          {stats.errors} · memory warnings: {stats.memoryWarnings}
        </Text>
        <Text style={caption}>
          ready {fmtMs(stats.mountToReadyMs)} (boot {fmtMs(stats.bootMs)}) · boxes{' '}
          {fmtMs(stats.boxesMs)} · GLB {stats.meshLoaded}/{stats.meshPending}
          {stats.meshFailed ? ` (${stats.meshFailed} failed → box)` : ''}
          {stats.meshesMs !== undefined ? ` in ${stats.meshesMs} ms` : ''}
          {stats.triangles !== undefined ? ` · ${stats.triangles} tris` : ''}
        </Text>
        {stats.gpu ? (
          <Text style={caption} numberOfLines={1}>
            {stats.gpu}
          </Text>
        ) : null}
        {stats.lastError ? (
          <Text style={[typography.caption, { color: colors.riskHigh }]} numberOfLines={2}>
            Error: {stats.lastError}
          </Text>
        ) : null}

          </>
        ) : null}

        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel={`Playback position ${stats.t.toFixed(1)} of ${duration} seconds`}
          onLayout={(e: LayoutChangeEvent) => setBarWidth(Math.max(1, e.nativeEvent.layout.width))}
          onPress={(e) => seekTo(e.nativeEvent.locationX)}
          style={styles.barHit}
        >
          <View style={[styles.bar, { backgroundColor: colors.surfaceMuted }]}>
            <View
              style={[styles.barFill, { backgroundColor: colors.primary, width: `${progress * 100}%` }]}
            />
          </View>
        </Pressable>

        <View style={styles.controls}>
          <ControlButton
            label={stats.playing ? 'Pause' : 'Play'}
            onPress={stats.playing ? pause : play}
            disabled={!scene}
            color={colors.primary}
            textColor={colors.onPrimary}
          />
          <ControlButton
            label="Replay"
            onPress={replay}
            disabled={!scene}
            color={colors.surface}
            textColor={colors.primary}
            border={colors.primary}
          />
        </View>
      </View>
    </View>
  );
}

function summarize(samples: number[]): { min: number; avg: number } | null {
  if (samples.length === 0) return null;
  const min = Math.min(...samples);
  const avg = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  return { min, avg };
}

function fmtMs(ms?: number): string {
  return ms === undefined ? '…' : `${ms} ms`;
}

function ControlButton(props: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  color: string;
  textColor: string;
  border?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: props.color,
          borderColor: props.border ?? props.color,
          opacity: stateOpacity(pressed, props.disabled),
        },
      ]}
    >
      <Text style={[typography.body, { color: props.textColor, fontWeight: '600' }]}>
        {props.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scenes: {
    position: 'absolute',
    top: spacing.sm,
    right: spacing.sm,
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  sceneButton: { minHeight: 36, paddingHorizontal: spacing.md, justifyContent: 'center' },
  hud: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: spacing.xs,
  },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  statsToggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 32 },
  grow: { flexShrink: 1, flexGrow: 1 },
  badge: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.sm },
  barHit: { minHeight: 32, justifyContent: 'center' },
  bar: { height: 6, borderRadius: radius.sm, overflow: 'hidden' },
  barFill: { height: 6 },
  controls: { flexDirection: 'row', gap: spacing.sm },
  button: {
    flex: 1,
    minHeight: minTouchTarget,
    borderRadius: radius.md,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
