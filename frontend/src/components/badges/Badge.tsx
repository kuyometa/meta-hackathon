import { StyleSheet, Text, View } from 'react-native';

import type { Palette } from '../../theme/tokens';
import { radius, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import type { AnySource, BadgeCopy, BadgeTone } from './badgeCopy';
import { engineCopy, sourceCopy, verificationCopy } from './badgeCopy';
import type { Engine, VerificationStatus } from '../../api/types';

function toneColor(tone: BadgeTone, c: Palette): string {
  switch (tone) {
    case 'ok':
      return c.primary;
    case 'caution':
      return c.riskMedium;
    case 'info':
      return c.text;
    default:
      return c.textMuted;
  }
}

/** A small outlined pill: glyph + label, coloured by tone (never colour alone). */
export function Badge({ copy, testID }: { copy: BadgeCopy; testID?: string }) {
  const { colors } = useTheme();
  const color = toneColor(copy.tone, colors);
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={copy.a11y}
      style={[styles.pill, { borderColor: color, backgroundColor: colors.surface }]}
    >
      <Text style={[typography.caption, styles.text, { color }]}>
        {copy.glyph} {copy.label}
      </Text>
    </View>
  );
}

/**
 * The human: no "Not checked" or "Uncertain" in the app. Only a real independent check is
 * shown ("✓ Verified"); anything else shows no badge, never a false "Verified".
 */
export function VerificationBadge({ status }: { status: VerificationStatus }) {
  if (status !== 'agree') return null;
  return <Badge copy={verificationCopy(status)} testID={`verification-${status}`} />;
}

export function EngineBadge({ engine }: { engine: Engine }) {
  return <Badge copy={engineCopy(engine)} testID={`engine-${engine}`} />;
}

export function SourceBadge({ source }: { source: AnySource }) {
  return <Badge copy={sourceCopy(source)} testID={`source-${source}`} />;
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  text: { fontWeight: '600' },
});
