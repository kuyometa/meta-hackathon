import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { TwinObject } from '../../api/types';
import { minTouchTarget, radius, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { Chip } from './Chip';
import {
  ANCHOR_UNKNOWN_HINT,
  ANCHORING_OPTIONS,
  canRotate,
  CONTENTS_PRESETS,
  contentsText,
  estimateBadge,
  massText,
  sizeText,
  type ObjectEdit,
} from './twinEdits';

/** The estimate label: glyph + text, so colour is never the only signal. */
function EstimateTag({ object }: { object: TwinObject }) {
  const { colors } = useTheme();
  const b = estimateBadge(object);
  const color =
    b.kind === 'confirmed' ? colors.primary : b.kind === 'fallback' ? colors.riskMedium : colors.textMuted;
  return (
    <View
      accessible
      accessibilityLabel={b.label}
      style={[styles.tag, { borderColor: color, backgroundColor: colors.surface }]}
    >
      <Text style={[typography.caption, { color, fontWeight: '600' }]}>
        {b.kind === 'confirmed' ? '✓' : '~'} {b.label}
      </Text>
    </View>
  );
}

function parse(v: string): number | undefined {
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function NumberField({
  label,
  unit,
  value,
  onChange,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[typography.caption, { color: colors.textMuted }]}>
        {label} ({unit})
      </Text>
      <TextInput
        accessibilityLabel={`${label} in ${unit === 'm' ? 'metres' : 'kilograms'}`}
        keyboardType="decimal-pad"
        value={value}
        onChangeText={onChange}
        style={[
          typography.body,
          styles.input,
          { color: colors.text, borderColor: colors.border, backgroundColor: colors.background },
        ]}
      />
    </View>
  );
}

/** One detected object: estimates at a glance; editing is optional (ADR-0005). */
export function ObjectCard({
  object,
  onEdit,
}: {
  object: TwinObject;
  onEdit: (edit: ObjectEdit) => void;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const d = object.dimensionsM;
  const [w, setW] = useState(String(d.width));
  const [h, setH] = useState(String(d.height));
  const [dp, setDp] = useState(String(d.depth));
  const [m, setM] = useState(object.physics.massKg === null ? '' : String(object.physics.massKg));

  const saveNumbers = () => {
    const size: ObjectEdit['size'] = {};
    if (parse(w) !== undefined && parse(w) !== d.width) size.width = parse(w);
    if (parse(h) !== undefined && parse(h) !== d.height) size.height = parse(h);
    if (parse(dp) !== undefined && parse(dp) !== d.depth) size.depth = parse(dp);
    const mass = parse(m);
    const edit: ObjectEdit = {};
    if (Object.keys(size).length > 0) edit.size = size;
    if (mass !== undefined && mass !== object.physics.massKg) edit.massKg = mass;
    if (edit.size || edit.massKg !== undefined) onEdit(edit);
    setOpen(false);
  };

  const rotate = () => {
    // Width and depth swap with the turn; keep the fields in step.
    setW(dp);
    setDp(w);
    onEdit({ rotateQuarter: true });
  };

  return (
    <View
      testID={`object-${object.id}`}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.head}>
        <Text style={[typography.headline, styles.grow, { color: colors.text }]}>
          {object.displayName}
        </Text>
        <EstimateTag object={object} />
      </View>
      <Text style={[typography.body, { color: colors.text }]}>{sizeText(object)}</Text>
      <Text style={[typography.body, { color: colors.text }]}>{massText(object)}</Text>
      <Text style={[typography.body, { color: colors.textMuted }]}>{contentsText(object)}</Text>

      <Text style={[typography.caption, { color: colors.textMuted }]}>Fixed to the wall?</Text>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={`${object.displayName} anchoring`}>
        {ANCHORING_OPTIONS.map((a) => (
          <Chip
            key={a.value}
            label={a.label}
            selected={object.physics.anchored === a.value}
            onPress={() => onEdit({ anchored: a.value })}
          />
        ))}
      </View>
      {object.physics.anchored === 'unknown' ? (
        <Text style={[typography.caption, { color: colors.textMuted }]}>{ANCHOR_UNKNOWN_HINT}</Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Adjust ${object.displayName}`}
        onPress={() => setOpen((v) => !v)}
        style={styles.link}
      >
        <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>
          {open ? 'Close' : 'Adjust (optional)'}
        </Text>
      </Pressable>

      {open ? (
        <View style={styles.edit}>
          <Text style={[typography.caption, { color: colors.textMuted }]}>{"What's inside?"}</Text>
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={`${object.displayName} contents`}>
            {CONTENTS_PRESETS.map((c) => (
              <Chip
                key={c}
                label={c}
                selected={object.physics.contents === c}
                onPress={() => onEdit({ contents: c })}
              />
            ))}
          </View>
          <View style={styles.row}>
            <NumberField label="Width" unit="m" value={w} onChange={setW} />
            <NumberField label="Depth" unit="m" value={dp} onChange={setDp} />
            <NumberField label="Height" unit="m" value={h} onChange={setH} />
          </View>
          <NumberField label="Mass" unit="kg" value={m} onChange={setM} />
          {canRotate(object) ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Rotate ${object.displayName} 90°`}
              accessibilityHint="Turns it a quarter turn if it faces the wrong way"
              onPress={rotate}
              style={[styles.button, { borderColor: colors.primary }]}
            >
              <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>Rotate 90°</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={saveNumbers}
            style={[styles.button, { borderColor: colors.primary }]}
          >
            <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>
              Use these values
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tag: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs },
  head: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  grow: { flexShrink: 1, flexGrow: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  link: { minHeight: minTouchTarget, justifyContent: 'center' },
  edit: { gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  field: { flexGrow: 1, minWidth: 90, gap: 2 },
  input: { minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.sm },
  button: {
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radius.md,
  },
});
