import { StyleSheet, Text } from 'react-native';
import { colors, fontSize, radius, spacing } from '@/theme';

type Props = { label: string; tone?: 'neutral' | 'amber' | 'navy' };

export function Badge({ label, tone = 'neutral' }: Props) {
  return (
    <Text
      style={[
        styles.badge,
        tone === 'amber' && styles.amber,
        tone === 'navy' && styles.navy,
        tone === 'navy' && styles.textLight,
      ]}
    >
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  badge: {
    backgroundColor: colors.chipBg,
    color: colors.textSoft,
    fontSize: fontSize.tiny,
    fontWeight: '600',
    borderRadius: radius.sm - 2,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  amber: { backgroundColor: colors.goldSoft, color: colors.wine },
  navy: { backgroundColor: colors.wine },
  textLight: { color: colors.surface },
});
