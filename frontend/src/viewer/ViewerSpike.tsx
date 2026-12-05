// Device-test screen for the WebView viewer spike (#58): loads the spike room with one
// GLB, plays the synthetic 60 fps tracks and shows the numbers the PR must report
// (FPS during playback, load times, WebView errors).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { minTouchTarget, radius, spacing, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { SAMPLE_GLB_DATA_URI } from '../../viewer/dist/viewerBundle';
import type { ViewerEvent } from './messages';
import { RoomViewer, type RoomViewerHandle } from './RoomViewer';
import { spikePoseTracks, spikeViewerRoom } from './syntheticPoses';

interface Stats {
  mountToReadyMs?: number;
  bootMs?: number;
  roomMs?: number;
  meshes?: string;
  gpu?: string;
  fps: number;
  t: number;
  playing: boolean;
  /** FPS samples (0.5 s windows) taken while playing. */
  playFps: number[];
  errors: number;
  lastError?: string;
}

const initialStats: Stats = { fps: 0, t: 0, playing: false, playFps: [], errors: 0 };

export function ViewerSpike() {
  const { colors } = useTheme();
  const viewer = useRef<RoomViewerHandle>(null);
  const mountedAt = useRef(0);
  const posesSent = useRef(false);
  const [stats, setStats] = useState<Stats>(initialStats);
  const [barWidth, setBarWidth] = useState(1);

  useEffect(() => {
    mountedAt.current = Date.now();
  }, []);

  const poses = useMemo(() => spikePoseTracks(), []);
  const room = useMemo(() => spikeViewerRoom(SAMPLE_GLB_DATA_URI), []);

  const onEvent = useCallback(
    (e: ViewerEvent) => {
      switch (e.type) {
        case 'ready':
          // Also after a WebView reload: the page starts empty again.
          posesSent.current = false;
          viewer.current?.loadRoom(room.room, room.objects);
          setStats((s) => ({
            ...s,
            mountToReadyMs: Date.now() - mountedAt.current,
            bootMs: e.bootMs,
            gpu: `${e.gpu} · WebGL${e.webgl2 ? '2' : '1'} · three r${e.threeRevision}`,
          }));
          break;
        case 'loaded':
          setStats((s) => ({
            ...s,
            roomMs: e.ms,
            meshes: `${e.meshCount} GLB / ${e.objectCount} objects` +
              (e.meshErrors.length ? ` (failed: ${e.meshErrors.join(', ')})` : ''),
          }));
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
    [room],
  );

  const play = () => {
    viewer.current?.play(posesSent.current ? undefined : poses);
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
    viewer.current?.seek((x / barWidth) * poses.durationSec);
  };

  const summary = summarize(stats.playFps);
  const progress = Math.min(1, stats.t / poses.durationSec);

  return (
    <View style={styles.fill}>
      <View style={styles.fill} accessibilityLabel="3D room view. Drag to orbit, pinch to zoom.">
        <RoomViewer ref={viewer} onEvent={onEvent} />
      </View>

      <View style={[styles.hud, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[typography.caption, { color: colors.textMuted }]}>
          t = {stats.t.toFixed(2)} s · {stats.fps} FPS
          {summary ? ` · playback min ${summary.min} / avg ${summary.avg}` : ''} · errors:{' '}
          {stats.errors}
        </Text>
        <Text style={[typography.caption, { color: colors.textMuted }]}>
          ready {fmtMs(stats.mountToReadyMs)} (page boot {fmtMs(stats.bootMs)}) · room{' '}
          {fmtMs(stats.roomMs)} · {stats.meshes ?? 'loading…'}
        </Text>
        {stats.gpu ? (
          <Text style={[typography.caption, { color: colors.textMuted }]} numberOfLines={1}>
            {stats.gpu}
          </Text>
        ) : null}
        {stats.lastError ? (
          <Text style={[typography.caption, { color: colors.riskHigh }]} numberOfLines={2}>
            Error: {stats.lastError}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel={`Playback position ${stats.t.toFixed(1)} of ${poses.durationSec} seconds`}
          onLayout={(e: LayoutChangeEvent) => setBarWidth(Math.max(1, e.nativeEvent.layout.width))}
          onPress={(e) => seekTo(e.nativeEvent.locationX)}
          style={styles.barHit}
        >
          <View style={[styles.bar, { backgroundColor: colors.border }]}>
            <View style={[styles.barFill, { backgroundColor: colors.primary, width: `${progress * 100}%` }]} />
          </View>
        </Pressable>

        <View style={styles.controls}>
          <ControlButton
            label={stats.playing ? 'Pause' : 'Play'}
            onPress={stats.playing ? pause : play}
            color={colors.primary}
            textColor={colors.onPrimary}
          />
          <ControlButton
            label="Replay"
            onPress={replay}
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
  color: string;
  textColor: string;
  border?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: props.color,
          borderColor: props.border ?? props.color,
          opacity: pressed ? 0.8 : 1,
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
  barHit: { minHeight: 32, justifyContent: 'center' },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden' },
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
