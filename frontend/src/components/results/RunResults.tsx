import { StyleSheet, Text, View } from 'react-native';

import type { ModuleRunResult, Verification } from '../../api/types';
import { spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { EngineBadge, SourceBadge, VerificationBadge, dependsOnText } from '../badges';
import {
  eventSentence,
  idName,
  outcomeSentence,
  quietVerifications,
  verificationFor,
  type NameOf,
} from './resultCopy';
import { plainDashes } from '../text/plainDashes';

function Row({
  text,
  verification,
}: {
  text: string;
  verification?: Verification;
}) {
  const { colors } = useTheme();
  const depends = verification ? dependsOnText(verification) : null;
  return (
    <View style={[styles.row, { borderColor: colors.border }]}>
      <Text style={[typography.body, { color: colors.text }]}>{plainDashes(text)}</Text>
      <View style={styles.badges}>
        <VerificationBadge status={verification?.status ?? 'not_checked'} />
      </View>
      {depends ? (
        <Text style={[typography.caption, { color: colors.textMuted }]}>{plainDashes(depends)}</Text>
      ) : null}
    </View>
  );
}

/** One run: engine + source badges, then each event and verified outcome with its badge. */
export function RunResults({
  run,
  nameOf = idName,
  title,
  showBadges = true,
}: {
  run: ModuleRunResult;
  nameOf?: NameOf;
  title?: string;
  /**
   * false on Simulate and Compare: the human asked for no source labels there (#141,
   * 2026-12-05; spec change pending with the leader).
   */
  showBadges?: boolean;
}) {
  const { colors } = useTheme();
  const quiet = quietVerifications(run);
  return (
    <View style={styles.block}>
      {title ? (
        <Text style={[typography.headline, { color: colors.text }]} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {showBadges ? (
        <View style={styles.badges}>
          <EngineBadge engine={run.engine} />
          <SourceBadge source={run.source} />
        </View>
      ) : null}
      {run.events.length === 0 && quiet.length === 0 ? (
        <Text style={[typography.body, { color: colors.textMuted }]}>
          Nothing moved in this scenario.
        </Text>
      ) : null}
      {run.events.map((e, i) => {
        const v = verificationFor(run, e.objectId);
        return (
          <Row
            key={`${e.objectId}-${e.event}-${i}`}
            text={eventSentence(e, nameOf, v?.status)}
            verification={v}
          />
        );
      })}
      {quiet.map((v) => (
        <Row key={`v-${v.objectId}`} text={outcomeSentence(v, nameOf)} verification={v} />
      ))}
      {run.summary.limitations.map((l) => (
        <Text key={l} style={[typography.caption, { color: colors.textMuted }]}>
          {plainDashes(l)}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  row: { gap: spacing.xs, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
});
