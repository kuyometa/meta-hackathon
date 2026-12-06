// Offline (#195): after the photo, the user picks which recorded room to continue with,
// the bedroom or the office lobby. One tap. Each card shows the room from above, drawn
// from its own twin (object footprints and the door), so the preview is the real data.

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DEMO_ROOMS, type DemoRoomId } from '../../api/demoRooms';
import type { RoomSession } from '../../api/types';
import { minTouchTarget, spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { DotHeadline, Overline } from '../deck/Deck';

export const roomChoiceCopy = {
  title: 'Which room',
  note: 'Offline demo: your photo is not analysed here. Pick a recorded room to continue.',
};

const PLAN_H = 112;
const PLAN_W = 150;

/** The room from above: object footprints in grey, the door in blue. */
function TopView({ twin }: { twin: RoomSession }) {
  const { colors } = useTheme();
  const w = twin.room.dimensionsM.width;
  const l = twin.room.dimensionsM.length;
  const k = Math.min(PLAN_H / l, PLAN_W / w);
  const W = w * k;
  const H = l * k;
  // Room centre at the origin: x across, z down the page.
  const at = (x: number, z: number) => ({ left: (x + w / 2) * k, top: (z + l / 2) * k });
  return (
    <View style={[styles.plan, { width: W, height: H, borderColor: colors.text }]} testID="room-top-view">
      {twin.objects.map((o) => {
        const p = at(o.transform.position[0], o.transform.position[2]);
        const ow = o.dimensionsM.width * k;
        const od = o.dimensionsM.depth * k;
        return (
          <View
            key={o.id}
            style={[styles.abs, { left: p.left - ow / 2, top: p.top - od / 2, width: ow, height: od, backgroundColor: colors.textMuted, opacity: 0.55 }]}
          />
        );
      })}
      {twin.openings
        .filter((d) => d.kind === 'door')
        .map((d) => {
          const p = at(d.position[0], d.position[2]);
          const dw = d.widthM * k;
          return <View key={d.id} style={[styles.abs, { left: p.left - dw / 2, top: p.top - 2, width: dw, height: 4, backgroundColor: colors.primary }]} />;
        })}
    </View>
  );
}

export function RoomChoice({ onPick }: { onPick: (id: DemoRoomId) => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.block} testID="room-choice">
      <Overline parts={['02', 'Room']} />
      <DotHeadline>{roomChoiceCopy.title}</DotHeadline>
      <Text style={[typography.caption, { color: colors.textMuted }]}>{roomChoiceCopy.note}</Text>
      <View style={styles.row}>
        {DEMO_ROOMS.map((r) => {
          const twin = r.earthquake.room;
          return (
            <Pressable
              key={r.id}
              accessibilityRole="button"
              accessibilityLabel={`${r.title}, ${twin.objects.length} objects`}
              onPress={() => onPick(r.id)}
              style={({ pressed }) => [styles.card, { borderColor: colors.text, backgroundColor: colors.surface, opacity: stateOpacity(pressed) }]}
            >
              <View style={styles.planWrap}>
                <TopView twin={twin} />
              </View>
              <Text style={[typography.headline, { color: colors.text }]}>{r.title}</Text>
              <Text style={[typography.caption, { color: colors.textMuted }]}>{`${twin.objects.length} objects`}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  card: { flex: 1, borderWidth: 1, padding: spacing.sm, gap: spacing.xs, minHeight: minTouchTarget },
  planWrap: { height: PLAN_H + 8, alignItems: 'center', justifyContent: 'center' },
  plan: { borderWidth: 1, overflow: 'hidden' },
  abs: { position: 'absolute' },
});
