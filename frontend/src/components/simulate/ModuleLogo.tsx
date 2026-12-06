// Module logos (#189, the human: "use better logos … e.g. a universal disabled person
// logo"). Drawn from line segments and circles with plain Views (no icon package is
// approved), on a 48 × 48 grid scaled to `size`:
// Earthquake: a seismograph trace over the ground; Child Safety: a child figure;
// Wheelchair Accessibility: the International Symbol of Access, white on blue.

import { StyleSheet, View } from 'react-native';

import { DECK } from '../../theme/tokens';

type Pt = [number, number];

/** A straight stroke from a to b (grid units), with round ends. */
function Seg({ a, b, w, color, u }: { a: Pt; b: Pt; w: number; color: string; u: number }) {
  const dx = (b[0] - a[0]) * u;
  const dy = (b[1] - a[1]) * u;
  const len = Math.hypot(dx, dy) + w * u;
  const cx = ((a[0] + b[0]) / 2) * u;
  const cy = ((a[1] + b[1]) / 2) * u;
  return (
    <View
      style={{
        position: 'absolute',
        left: cx - len / 2,
        top: cy - (w * u) / 2,
        width: len,
        height: w * u,
        borderRadius: (w * u) / 2,
        backgroundColor: color,
        transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
      }}
    />
  );
}

/** A circle (filled, or a ring when `ring` is set), centre c and radius r in grid units. */
function Dot({ c, r, color, u, ring }: { c: Pt; r: number; color: string; u: number; ring?: number }) {
  return (
    <View
      style={{
        position: 'absolute',
        left: (c[0] - r) * u,
        top: (c[1] - r) * u,
        width: 2 * r * u,
        height: 2 * r * u,
        borderRadius: r * u,
        ...(ring ? { borderWidth: ring * u, borderColor: color } : { backgroundColor: color }),
      }}
    />
  );
}

const path = (pts: Pt[], w: number, color: string, u: number) =>
  pts.slice(1).map((p, i) => <Seg key={i} a={pts[i]} b={p} w={w} color={color} u={u} />);

export function ModuleLogo({ id, size = 48 }: { id: string; size?: number }) {
  const u = size / 48;
  const access = id === 'accessibility';
  return (
    <View
      style={[
        styles.tile,
        { width: size, height: size, borderColor: access ? DECK.blue : DECK.ink, backgroundColor: access ? DECK.blue : '#FFFFFF' },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`logo-${id}`}
    >
      {id === 'earthquake' ? (
        <>
          {path(
            [
              [5, 26],
              [12, 26],
              [16, 16],
              [21, 36],
              [26, 8],
              [31, 34],
              [35, 20],
              [38, 26],
              [43, 26],
            ],
            2.6,
            DECK.red,
            u,
          )}
          <Seg a={[6, 41]} b={[42, 41]} w={2} color={DECK.ink} u={u} />
        </>
      ) : id === 'child_safety' ? (
        <>
          <Dot c={[24, 12]} r={6.5} color={DECK.orange} u={u} />
          <Seg a={[24, 20]} b={[24, 30]} w={4.4} color={DECK.orange} u={u} />
          <Seg a={[24, 23]} b={[16, 28]} w={3} color={DECK.orange} u={u} />
          <Seg a={[24, 23]} b={[32, 28]} w={3} color={DECK.orange} u={u} />
          <Seg a={[24, 30]} b={[19, 39]} w={3.4} color={DECK.orange} u={u} />
          <Seg a={[24, 30]} b={[29, 39]} w={3.4} color={DECK.orange} u={u} />
        </>
      ) : access ? (
        <>
          {/* The International Symbol of Access. */}
          <Dot c={[22, 8.5]} r={3.6} color="#FFFFFF" u={u} />
          <Seg a={[20.5, 15]} b={[21.5, 27]} w={3.6} color="#FFFFFF" u={u} />
          <Seg a={[21, 20]} b={[29, 20]} w={3} color="#FFFFFF" u={u} />
          <Seg a={[21.5, 27]} b={[31, 27]} w={3.4} color="#FFFFFF" u={u} />
          <Seg a={[31, 27]} b={[35, 37]} w={3.4} color="#FFFFFF" u={u} />
          <Seg a={[35, 37]} b={[38.5, 35.5]} w={3} color="#FFFFFF" u={u} />
          <Dot c={[21, 32]} r={9} color="#FFFFFF" u={u} ring={2.6} />
        </>
      ) : (
        <Dot c={[24, 24]} r={6} color={DECK.muted} u={u} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { borderWidth: 1, overflow: 'hidden' },
});
