import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from './pressable-scale';
import { colors, fontSize, radius, spacing } from '@/theme';

type Props = { message: string; onRetry?: () => void };

export function ErrorBanner({ message, onRetry }: Props) {
  return (
    <View style={styles.banner}>
      <Text style={styles.text}>{message}</Text>
      {onRetry ? (
        <PressableScale onPress={onRetry} hitSlop={8}>
          <Text style={styles.action}>Retry</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  text: { flex: 1, color: colors.danger, fontSize: fontSize.small + 1 },
  action: { color: colors.danger, fontWeight: '800', fontSize: fontSize.small + 1 },
});
