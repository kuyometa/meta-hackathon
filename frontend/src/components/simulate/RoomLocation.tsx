// Where the room is (#184): an Istanbul district and a floor, asked before an Earthquake
// check, with a short general note. Display only: it never changes the shake, the slider,
// the request or any result. No location permission; remembered for this app session.

import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

/** Istanbul's 39 districts. */
export const ISTANBUL_DISTRICTS = [
  'Adalar', 'Arnavutköy', 'Ataşehir', 'Avcılar', 'Bağcılar', 'Bahçelievler', 'Bakırköy',
  'Başakşehir', 'Bayrampaşa', 'Beşiktaş', 'Beykoz', 'Beylikdüzü', 'Beyoğlu', 'Büyükçekmece',
  'Çatalca', 'Çekmeköy', 'Esenler', 'Esenyurt', 'Eyüpsultan', 'Fatih', 'Gaziosmanpaşa',
  'Güngören', 'Kadıköy', 'Kağıthane', 'Kartal', 'Küçükçekmece', 'Maltepe', 'Pendik',
  'Sancaktepe', 'Sarıyer', 'Silivri', 'Sultanbeyli', 'Sultangazi', 'Şile', 'Şişli', 'Tuzla',
  'Ümraniye', 'Üsküdar', 'Zeytinburnu',
] as const;

export const OUTSIDE_ISTANBUL = 'Outside Istanbul';

/**
 * Districts IBB's ground study covers (the European side's south and the Anatolian side,
 * #184). Conservative: a district we are not sure about reads "does not cover … yet".
 */
export const IBB_MAPPED = new Set<string>([
  // European side, south
  'Avcılar', 'Bağcılar', 'Bahçelievler', 'Bakırköy', 'Bayrampaşa', 'Beşiktaş', 'Beylikdüzü',
  'Beyoğlu', 'Esenler', 'Esenyurt', 'Fatih', 'Gaziosmanpaşa', 'Güngören', 'Kağıthane',
  'Küçükçekmece', 'Şişli', 'Zeytinburnu',
  // Anatolian side
  'Ataşehir', 'Çekmeköy', 'Kadıköy', 'Kartal', 'Maltepe', 'Pendik', 'Sancaktepe',
  'Sultanbeyli', 'Tuzla', 'Ümraniye', 'Üsküdar',
]);

/** Floors offered: Ground (0) to 20+ (20). */
export const FLOOR_MAX = 20;

export interface RoomLocation {
  district: string | null;
  floor: number | null;
}

/** Remembered for this app session (not stored, not sent anywhere). */
const remembered: RoomLocation = { district: null, floor: null };

function remember(patch: Partial<RoomLocation>) {
  Object.assign(remembered, patch);
}

/** What was picked this session (tests, and the results if shown there). */
export function rememberedLocation(): RoomLocation {
  return { ...remembered };
}

export function floorWords(floor: number): string {
  return floor === 0 ? 'Ground floor' : floor >= FLOOR_MAX ? 'Floor 20+' : `Floor ${floor}`;
}

/** The general note for a district and floor: no building claims, no numbers, no predictions. */
export function locationNote({ district, floor }: RoomLocation): string[] {
  const lines: string[] = [];
  if (district && district !== OUTSIDE_ISTANBUL) {
    lines.push(
      `In ${district}, ground conditions vary from street to street. Soft or filled ground can make shaking stronger. Istanbul's ground study: depremzemin.ibb.istanbul`,
    );
    lines.push(IBB_MAPPED.has(district) ? 'IBB has mapped the ground here.' : "IBB's ground map does not cover this district yet.");
  }
  if (floor !== null) {
    if (floor <= 1) lines.push('On the ground floor, you can usually get outside fastest; keep the way to the door clear.');
    else if (floor <= 5) lines.push('On a middle floor, plan your way to the stairs; do not use the lift.');
    else lines.push('On a high floor, shaking is usually felt more strongly and loose things fall more easily; anchor tall furniture.');
  }
  if (lines.length) lines.push('General guidance, not a site survey.');
  return lines;
}

/** District and floor pickers with the note under them. */
export function RoomLocationPicker({ disabled = false }: { disabled?: boolean }) {
  const { colors } = useTheme();
  const [district, setDistrictState] = useState<string | null>(remembered.district);
  const [floor, setFloorState] = useState<number | null>(remembered.floor);
  const [open, setOpen] = useState(false);
  const setDistrict = (d: string | null) => {
    remember({ district: d });
    setDistrictState(d);
    setOpen(false);
  };
  const setFloor = (f: number | null) => {
    remember({ floor: f });
    setFloorState(f);
  };
  const note = locationNote({ district, floor });

  const row = (label: string, value: string | null, selected: boolean) => (
    <Pressable
      key={label}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={() => setDistrict(value)}
      style={({ pressed }) => [styles.option, { borderColor: colors.border, opacity: stateOpacity(pressed) }]}
    >
      <Text style={[typography.body, { color: selected ? colors.primary : colors.text, fontWeight: selected ? '700' : '400' }]}>
        {label}
      </Text>
    </Pressable>
  );

  const stepButton = (label: string, a11y: string, d: number, off: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: disabled || off }}
      disabled={disabled || off}
      onPress={() => setFloor(Math.max(0, Math.min(FLOOR_MAX, (floor ?? -d) + d)))}
      style={({ pressed }) => [styles.step, { borderColor: colors.primary, opacity: stateOpacity(pressed, disabled || off) }]}
    >
      <Text style={[typography.headline, { color: colors.primary }]}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.block} testID="room-location">
      <Text accessibilityRole="header" style={[typography.caption, styles.label, { color: colors.textMuted }]}>
        WHERE IS THE ROOM?
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`District: ${district ?? 'not set'}`}
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => [styles.field, { borderColor: colors.border, opacity: stateOpacity(pressed, disabled) }]}
      >
        <Text style={[typography.body, { color: district ? colors.text : colors.textMuted }]}>
          {district ?? 'Choose a district (optional)'}
        </Text>
        <Text style={[typography.body, { color: colors.textMuted }]}>{open ? '▲' : '▼'}</Text>
      </Pressable>
      {open ? (
        <ScrollView style={[styles.list, { borderColor: colors.border }]} nestedScrollEnabled testID="district-list">
          {row('Skip', null, district === null)}
          {row(OUTSIDE_ISTANBUL, OUTSIDE_ISTANBUL, district === OUTSIDE_ISTANBUL)}
          {ISTANBUL_DISTRICTS.map((d) => row(d, d, district === d))}
        </ScrollView>
      ) : null}

      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Floor"
        accessibilityValue={{ text: floor === null ? 'Skipped' : floorWords(floor) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          !disabled && setFloor(Math.max(0, Math.min(FLOOR_MAX, (floor ?? 0) + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))
        }
        style={styles.stepper}
      >
        {stepButton('−', 'Lower floor', -1, floor === null || floor <= 0)}
        <Text style={[typography.headline, styles.floor, { color: floor === null ? colors.textMuted : colors.text }]}>
          {floor === null ? 'Floor (optional)' : floorWords(floor)}
        </Text>
        {stepButton('+', 'Higher floor', 1, floor !== null && floor >= FLOOR_MAX)}
        {floor !== null ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Skip floor" onPress={() => setFloor(null)} disabled={disabled}>
            <Text style={[typography.body, { color: colors.primary }]}>Skip</Text>
          </Pressable>
        ) : null}
      </View>

      {note.length ? (
        <View style={styles.note} testID="location-note">
          {note.map((line) => (
            <Text key={line} style={[typography.caption, { color: colors.textMuted }]}>
              {line}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.xs },
  label: { fontWeight: '600', marginTop: spacing.sm },
  field: {
    minHeight: minTouchTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  list: { maxHeight: 260, borderWidth: 1, borderRadius: radius.md },
  option: { minHeight: minTouchTarget, justifyContent: 'center', paddingHorizontal: spacing.md, borderBottomWidth: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  step: { minWidth: minTouchTarget, minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  floor: { minWidth: 150, textAlign: 'center' },
  note: { gap: 2 },
});
