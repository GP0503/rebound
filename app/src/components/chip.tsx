import { StyleSheet, Text } from 'react-native';
import { PressableScale } from './pressable-scale';
import { colors, fontSize, radius, spacing } from '@/theme';

type Props = {
  label: string;
  active?: boolean;
  onPress: () => void;
  compact?: boolean;
};

export function Chip({ label, active = false, onPress, compact = false }: Props) {
  return (
    <PressableScale
      onPress={onPress}
      haptic
      scaleTo={0.94}
      style={[styles.chip, compact && styles.compact, active && styles.active]}
    >
      <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.sm - 1,
  },
  compact: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2 },
  active: { backgroundColor: colors.wine, borderColor: colors.wine },
  label: { fontSize: fontSize.small, color: colors.textSoft, fontWeight: '600' },
  labelActive: { color: colors.surface },
});
