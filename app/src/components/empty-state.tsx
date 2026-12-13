import { StyleSheet, Text, View } from 'react-native';
import { Button } from './button';
import { colors, fontSize, spacing } from '@/theme';

type Props = {
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function EmptyState({ title, body, actionLabel, onAction }: Props) {
  return (
    <View style={styles.wrap}>
      <View style={styles.mark}>
        <Text style={styles.markText}>B</Text>
      </View>
      <Text style={styles.title}>{title}</Text>
      {body ? <Text style={styles.body}>{body}</Text> : null}
      {actionLabel && onAction ? (
        <Button
          label={actionLabel}
          onPress={onAction}
          variant="secondary"
          style={styles.button}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: spacing.xxl + 8, paddingHorizontal: spacing.xl },
  mark: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  markText: { color: colors.wine, fontWeight: '900', fontSize: fontSize.title },
  title: { fontSize: fontSize.heading, fontWeight: '800', color: colors.text, textAlign: 'center' },
  body: {
    fontSize: fontSize.small + 1,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: spacing.sm,
  },
  button: { marginTop: spacing.lg, minWidth: 160 },
});
