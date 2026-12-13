import { useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { api, errorText, type ReportInput } from '@/lib/api';
import { colors, fontSize, radius, spacing } from '@/theme';
import { Button } from '@/components/button';
import { PressableScale } from '@/components/pressable-scale';

const REASONS: { key: ReportInput['reason']; label: string }[] = [
  { key: 'spam', label: 'Spam or an ad' },
  { key: 'wrong_details', label: 'Wrong details' },
  { key: 'offensive', label: 'Rude or offensive' },
  { key: 'scam', label: 'Looks like a scam' },
  { key: 'other', label: 'Something else' },
];

type Props = {
  visible: boolean;
  targetType: 'listing' | 'user';
  targetId: string;
  targetName: string;
  onClose: () => void;
  onDone: () => void;
};

// One sheet for both kinds of report: a listing or a student.
export function ReportSheet({ visible, targetType, targetId, targetName, onClose, onDone }: Props) {
  const [reason, setReason] = useState<ReportInput['reason']>('spam');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      await api.report({ targetType, targetId, reason, note: note.trim() || undefined });
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      setNote('');
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Report {targetType === 'listing' ? 'this listing' : targetName}</Text>
          <Text style={styles.body}>
            A moderator reads every report. The other student is not told who reported them.
          </Text>

          <View style={styles.reasons}>
            {REASONS.map((r) => (
              <PressableScale
                key={r.key}
                onPress={() => setReason(r.key)}
                style={[styles.reason, reason === r.key && styles.reasonOn]}
              >
                <Text style={[styles.reasonText, reason === r.key && styles.reasonTextOn]}>
                  {r.label}
                </Text>
              </PressableScale>
            ))}
          </View>

          <TextInput
            style={styles.input}
            placeholder="Anything else we should know? (optional)"
            placeholderTextColor={colors.textMuted}
            value={note}
            onChangeText={setNote}
            maxLength={500}
            multiline
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Button label="Send report" onPress={send} loading={sending} />
          <Button label="Cancel" variant="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(10, 20, 34, 0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.cream,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.xl,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  title: { fontSize: fontSize.heading, fontWeight: '800', color: colors.text },
  body: { fontSize: fontSize.small, color: colors.textMuted, lineHeight: 19 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.md },
  reason: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  reasonOn: { backgroundColor: colors.wine, borderColor: colors.wine },
  reasonText: { fontSize: fontSize.small, fontWeight: '600', color: colors.textSoft },
  reasonTextOn: { color: colors.surface },
  input: {
    marginTop: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    minHeight: 64,
    textAlignVertical: 'top',
    color: colors.text,
    fontSize: fontSize.body,
  },
  error: { color: colors.danger, fontSize: fontSize.small },
});
