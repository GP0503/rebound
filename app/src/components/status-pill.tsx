import { StyleSheet, Text } from 'react-native';
import type { ExchangeStatus } from '@/lib/api';
import { colors, fontSize, radius, spacing } from '@/theme';

const LABELS: Record<ExchangeStatus, string> = {
  requested: 'Waiting',
  accepted: 'Ready to meet',
  declined: 'Declined',
  cancelled: 'Cancelled',
  completed: 'Done',
  returned: 'Returned',
  expired: 'Expired',
};

const TONE: Record<ExchangeStatus, { bg: string; fg: string }> = {
  requested: { bg: colors.goldSoft, fg: colors.wine },
  accepted: { bg: colors.wine, fg: colors.surface },
  declined: { bg: colors.chipBg, fg: colors.textMuted },
  cancelled: { bg: colors.chipBg, fg: colors.textMuted },
  completed: { bg: colors.successSoft, fg: colors.success },
  returned: { bg: colors.successSoft, fg: colors.success },
  expired: { bg: colors.chipBg, fg: colors.textMuted },
};

export function StatusPill({ status }: { status: ExchangeStatus }) {
  const tone = TONE[status] ?? TONE.requested;
  return (
    <Text style={[styles.pill, { backgroundColor: tone.bg, color: tone.fg }]}>
      {LABELS[status] ?? status}
    </Text>
  );
}

const styles = StyleSheet.create({
  pill: {
    fontSize: fontSize.tiny,
    fontWeight: '800',
    letterSpacing: 0.3,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 3,
    overflow: 'hidden',
  },
});
