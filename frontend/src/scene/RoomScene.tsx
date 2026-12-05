// On-device 3D spike (#11): @react-three/fiber/native + expo-gl.
// A hard-coded room shakes with d(t); the bookshelf tips about its front-bottom edge.

// First: patches process.emitWarning before three.cjs loads (see nodeShims.ts).
import './nodeShims';
import { Canvas, useFrame, useThree } from '@react-three/fiber/native';
import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Group } from 'three';

import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { OrbitController, PlaybackClock } from './controllers';
import { groundDisplacement, tipAngle, tipDurationSec } from './motion';
import { spikeObjects, spikeRoom, spikeShake, type SpikeObject } from './spikeTwin';

const END_SEC = spikeShake.durationSec;

export interface SceneStats {
  t: number;
  fps: number;
  glErrors: number;
}

function ClockDriver({ clock }: { clock: PlaybackClock }) {
  useFrame((_, delta) => clock.advance(delta), -1);
  return null;
}

function CameraRig({ orbit }: { orbit: OrbitController }) {
  const camera = useThree((s) => s.camera);
  useFrame(() => {
    camera.position.set(...orbit.cameraPosition());
    camera.lookAt(0, 0.8, 0);
  });
  return null;
}

function Stats({ clock, onStats }: { clock: PlaybackClock; onStats: (s: SceneStats) => void }) {
  const gl = useThree((s) => s.gl);
  const acc = useRef({ frames: 0, elapsed: 0, glErrors: 0 });
  useFrame((_, delta) => {
    const a = acc.current;
    a.frames += 1;
    a.elapsed += delta;
    if (a.elapsed >= 0.5) {
      const ctx = gl.getContext();
      if (ctx.getError() !== ctx.NO_ERROR) a.glErrors += 1;
      onStats({ t: clock.t, fps: a.frames / a.elapsed, glErrors: a.glErrors });
      a.frames = 0;
      a.elapsed = 0;
    }
  });
  return null;
}

function Room({ clock }: { clock: PlaybackClock }) {
  const room = useRef<Group>(null);
  useFrame(() => {
    const [dx, dy, dz] = groundDisplacement(spikeShake, clock.t);
    room.current?.position.set(dx, dy, dz);
  });

  const { width: w, length: l, height: h } = spikeRoom;
  const wall = 0.04;
  return (
    <group ref={room}>
      <mesh position={[0, -wall / 2, 0]}>
        <boxGeometry args={[w, wall, l]} />
        <meshStandardMaterial color="#D9E4E6" />
      </mesh>
      {/* Back and side walls only, so the default camera looks in through the open front. */}
      <mesh position={[0, h / 2, -l / 2 - wall / 2]}>
        <boxGeometry args={[w, h, wall]} />
        <meshStandardMaterial color="#EEF3F4" />
      </mesh>
      <mesh position={[-w / 2 - wall / 2, h / 2, 0]}>
        <boxGeometry args={[wall, h, l]} />
        <meshStandardMaterial color="#E6EEEF" />
      </mesh>
      <mesh position={[w / 2 + wall / 2, h / 2, 0]}>
        <boxGeometry args={[wall, h, l]} />
        <meshStandardMaterial color="#E6EEEF" />
      </mesh>
      {spikeObjects.map((o) => (
        <TwinBox key={o.id} object={o} clock={clock} />
      ))}
    </group>
  );
}

function TwinBox({ object, clock }: { object: SpikeObject; clock: PlaybackClock }) {
  const pivot = useRef<Group>(null);
  const { width, height, depth } = object.size;
  const duration = useMemo(() => tipDurationSec(height), [height]);

  useFrame(() => {
    if (object.tipAtSec === undefined || !pivot.current) return;
    pivot.current.rotation.x = tipAngle(clock.t, object.tipAtSec, duration);
  });

  // Object frame: origin at base-footprint centre, +z front. The pivot sits on the
  // front-bottom edge; +rotation.x tips the top toward +z (the front).
  return (
    <group position={object.position} rotation={[0, object.yaw, 0]}>
      <group ref={pivot} position={[0, 0, depth / 2]}>
        <mesh position={[0, height / 2, -depth / 2]}>
          <boxGeometry args={[width, height, depth]} />
          <meshStandardMaterial color={object.color} />
        </mesh>
      </group>
    </group>
  );
}

function touchDistance(touches: readonly { pageX: number; pageY: number }[]): number {
  const [a, b] = touches;
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
}

export function RoomScene() {
  const { colors } = useTheme();
  const [clock] = useState(() => new PlaybackClock(END_SEC));
  const [orbit] = useState(
    () => new OrbitController({ azimuth: 0.6, elevation: 0.55, distance: 7.5 }),
  );
  const [stats, setStats] = useState<SceneStats>({ t: 0, fps: 0, glErrors: 0 });
  const [playing, setPlaying] = useState(false);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => orbit.begin(),
        onPanResponderMove: (evt, g) => {
          const touches = evt.nativeEvent.touches;
          if (touches.length >= 2) orbit.pinch(touchDistance(touches));
          else orbit.drag(g.dx, g.dy);
        },
      }),
    [orbit],
  );

  const play = () => {
    clock.play();
    setPlaying(true);
  };
  const pause = () => {
    clock.pause();
    setPlaying(false);
  };
  const replay = () => {
    clock.replay();
    setPlaying(true);
  };

  const finished = stats.t >= END_SEC;
  const isPlaying = playing && !finished;

  return (
    <View style={styles.fill}>
      <View style={styles.fill} {...responder.panHandlers} accessibilityLabel="3D room view. Drag to orbit, pinch to zoom.">
        <Canvas camera={{ fov: 50, near: 0.1, far: 100 }} style={styles.fill}>
          <color attach="background" args={[colors.background]} />
          <ambientLight intensity={0.6} />
          <directionalLight position={[3, 6, 4]} intensity={1.1} />
          <ClockDriver clock={clock} />
          <CameraRig orbit={orbit} />
          <Stats clock={clock} onStats={setStats} />
          <Room clock={clock} />
        </Canvas>
      </View>

      <View style={[styles.hud, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[typography.caption, { color: colors.textMuted }]}>
          t = {stats.t.toFixed(2)} s · {stats.fps.toFixed(0)} FPS · GL errors: {stats.glErrors}
        </Text>
        <View style={styles.controls}>
          <ControlButton
            label={isPlaying ? 'Pause' : 'Play'}
            onPress={isPlaying ? pause : play}
            color={colors.primary}
            textColor={colors.onPrimary}
          />
          <ControlButton label="Replay" onPress={replay} color={colors.surface} textColor={colors.primary} border={colors.primary} />
        </View>
      </View>
    </View>
  );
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
          opacity: stateOpacity(pressed),
        },
      ]}
    >
      <Text style={[typography.body, { color: props.textColor, fontWeight: '600' }]}>{props.label}</Text>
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
    gap: spacing.sm,
  },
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
