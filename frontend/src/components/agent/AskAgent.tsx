import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { AgentAnswer } from '../../api/types';
import { minTouchTarget, radius, spacing, stateOpacity, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { SourceBadge } from '../badges';
import { agentBadges, errorText } from './agentCopy';

/** "Ask the agent": one question, one answer with its source badge and disclaimer. */
export function AskAgent({ api, sessionId }: { api: SafeTwinApi; sessionId: string }) {
  const { colors } = useTheme();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AgentAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async () => {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setError(null);
    try {
      setAnswer(await api.askAgent({ apiVersion: 'v1', sessionId, question: q, moduleId: 'earthquake' }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[typography.headline, { color: colors.text }]}>
        Ask the agent
      </Text>
      <TextInput
        accessibilityLabel="Your question for the safety agent"
        placeholder="e.g. What if I move the bookshelf?"
        placeholderTextColor={colors.textMuted}
        value={question}
        onChangeText={setQuestion}
        onSubmitEditing={ask}
        maxLength={500}
        returnKeyType="send"
        style={[typography.body, styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy, disabled: busy || !question.trim() }}
        disabled={busy || !question.trim()}
        onPress={ask}
        style={({ pressed }) => [styles.button, { borderColor: colors.primary, opacity: stateOpacity(pressed, busy || !question.trim()) }]}
      >
        <Text style={[typography.body, { color: colors.primary, fontWeight: '600' }]}>
          {busy ? 'Asking…' : 'Ask'}
        </Text>
      </Pressable>
      {error ? (
        <Text accessibilityRole="alert" style={[typography.body, { color: colors.riskHigh }]}>
          {error}
        </Text>
      ) : null}
      {answer ? (
        <View style={styles.answer} testID="agent-answer">
          <View style={styles.row}>
            {agentBadges(answer.source, answer.modelRun).map((s) => (
              <SourceBadge key={s} source={s} />
            ))}
          </View>
          <Text style={[typography.body, { color: colors.text }]}>{answer.answer}</Text>
          <Text style={[typography.caption, { color: colors.textMuted }]}>{answer.disclaimer}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  input: { minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.sm },
  button: { minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  answer: { gap: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
});
