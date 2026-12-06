// Small line logos for the modules (#189, the human: "use logos of the categories"), drawn
// with plain Views in the deck's line style (no icon package is approved).

import { StyleSheet, Text, View } from 'react-native';

import { DECK } from '../../theme/tokens';

export function ModuleLogo({ id, size = 48 }: { id: string; size?: number }) {
  const u = size / 48;
  return (
    <View
      style={[styles.tile, { width: size, height: size, borderColor: DECK.ink }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`logo-${id}`}
    >
      {id === 'earthquake' ? (
        <>
          {/* A tall bookshelf tipping over a floor line. */}
          <View
            style={{
              position: 'absolute',
              left: 17 * u,
              top: 8 * u,
              width: 13 * u,
              height: 28 * u,
              borderWidth: 2 * u,
              borderColor: DECK.orange,
              transform: [{ rotate: '18deg' }],
            }}
          />
          <View style={{ position: 'absolute', left: 6 * u, right: 6 * u, top: 38 * u, height: 2 * u, backgroundColor: DECK.ink }} />
        </>
      ) : id === 'child_safety' ? (
        <>
          {/* A low box and a climb arrow up from it. */}
          <View
            style={{
              position: 'absolute',
              left: 8 * u,
              top: 26 * u,
              width: 18 * u,
              height: 12 * u,
              borderWidth: 2 * u,
              borderColor: DECK.orange,
            }}
          />
          <View style={{ position: 'absolute', left: 32 * u, top: 14 * u, width: 2 * u, height: 24 * u, backgroundColor: DECK.orange }} />
          <Text style={{ position: 'absolute', left: 27 * u, top: 2 * u, fontSize: 12 * u, lineHeight: 14 * u, color: DECK.orange }}>▲</Text>
          <View style={{ position: 'absolute', left: 6 * u, right: 6 * u, top: 38 * u, height: 2 * u, backgroundColor: DECK.ink }} />
        </>
      ) : id === 'accessibility' ? (
        <>
          {/* A green route that bends, and a red stop bar on a branch. */}
          <View
            style={{
              position: 'absolute',
              left: 6 * u,
              top: 30 * u,
              width: 22 * u,
              height: 4 * u,
              backgroundColor: DECK.green,
              transform: [{ rotate: '-8deg' }],
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: 24 * u,
              top: 14 * u,
              width: 4 * u,
              height: 20 * u,
              backgroundColor: DECK.green,
              transform: [{ rotate: '25deg' }],
            }}
          />
          <View style={{ position: 'absolute', left: 33 * u, top: 18 * u, width: 3 * u, height: 14 * u, backgroundColor: DECK.orange }} />
          <View style={{ position: 'absolute', left: 28 * u, top: 15 * u, width: 13 * u, height: 3 * u, backgroundColor: DECK.red }} />
        </>
      ) : (
        <View style={{ position: 'absolute', left: 18 * u, top: 18 * u, width: 12 * u, height: 12 * u, backgroundColor: DECK.muted }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { borderWidth: 1, overflow: 'hidden' },
});
