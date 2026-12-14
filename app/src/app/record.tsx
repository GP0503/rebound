import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText, type LoanRecord, type RecordStats } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { ErrorBanner } from '@/components/error-banner';
import { MeterBar, Reveal } from '@/components/motion';
import { PressableScale } from '@/components/pressable-scale';
import { Skeleton } from '@/components/skeleton';
import { StatusPill } from '@/components/status-pill';

type Filter = 'all' | 'out' | 'done';

function day(seconds: number | null): string {
  if (!seconds) return '—';
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function isOut(loan: LoanRecord): boolean {
  return loan.status === 'accepted' || (loan.status === 'completed' && !loan.returnedAt);
}

function Stat({ value, label, warn }: { value: number | string; label: string; warn?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statNumber, warn && styles.statWarn]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export default function Record() {
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<{ stats: RecordStats; loans: LoanRecord[] } | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    setError(null);
    try {
      setData(await api.record());
    } catch (e) {
      setError(errorText(e));
      setData((prev) => prev ?? { stats: emptyStats, loans: [] });
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (user) load();
    }, [load, user])
  );

  const loans = data
    ? data.loans.filter((l) => (filter === 'out' ? isOut(l) : filter === 'done' ? !isOut(l) : true))
    : null;
  const stats = data?.stats ?? emptyStats;
  const rate = stats.onTimeRate;

  return (
    <View style={styles.screen}>
      <FlatList
        data={loans ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xxl }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={colors.gold}
            colors={[colors.gold]}
          />
        }
        ListHeaderComponent={
          <View>
            <Reveal>
              <View style={styles.hero}>
                <Text style={styles.heroKicker}>TRUST YOU CAN SEE</Text>
                <Text style={styles.heroTitle}>Lending record</Text>
                <Text style={styles.heroBody}>
                  Every book you lent or borrowed, and whether it came back on time.
                </Text>

                <View style={styles.rateRow}>
                  <Text style={styles.rateValue}>{rate === null ? '—' : `${rate}%`}</Text>
                  <View style={styles.rateText}>
                    <Text style={styles.rateLabel}>returned on time</Text>
                    <Text style={styles.rateSub}>
                      {stats.finished
                        ? `${stats.returnedOnTime} of ${stats.finished} finished loans`
                        : 'No finished loans yet'}
                    </Text>
                  </View>
                </View>
                <MeterBar value={rate === null ? 0 : rate / 100} tone="gold" height={7} />

                <View style={styles.stats}>
                  <Stat value={stats.lent} label="lent" />
                  <View style={styles.divider} />
                  <Stat value={stats.borrowed} label="borrowed" />
                  <View style={styles.divider} />
                  <Stat value={stats.active} label="out now" />
                  <View style={styles.divider} />
                  <Stat value={stats.overdue} label="overdue" warn={stats.overdue > 0} />
                </View>

                {stats.lateDays > 0 ? (
                  <Text style={styles.lateNote}>
                    {stats.returnedLate} {stats.returnedLate === 1 ? 'loan' : 'loans'} came back late,
                    by {stats.lateDays} {stats.lateDays === 1 ? 'day' : 'days'} in total.
                  </Text>
                ) : null}
              </View>
            </Reveal>

            <Reveal index={1}>
              <View style={styles.chips}>
                <Chip label="All loans" active={filter === 'all'} onPress={() => setFilter('all')} compact />
                <Chip label={`Out now${data ? ` (${stats.active})` : ''}`} active={filter === 'out'} onPress={() => setFilter('out')} compact />
                <Chip label="Finished" active={filter === 'done'} onPress={() => setFilter('done')} compact />
              </View>
            </Reveal>

            {error ? (
              <View style={styles.bannerWrap}>
                <ErrorBanner message={error} onRetry={() => load()} />
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => {
          const photo = item.photos[0];
          const out = isOut(item);
          return (
            <Reveal index={Math.min(index + 2, 9)}>
              <PressableScale
                onPress={() =>
                  router.push({ pathname: '/exchange/[id]', params: { id: item.id } })
                }
                style={[styles.card, item.overdue && styles.cardOverdue]}
              >
                <View style={styles.cardRow}>
                  {photo ? (
                    <Image source={{ uri: photo }} style={styles.thumb} contentFit="cover" />
                  ) : (
                    <View style={[styles.thumb, styles.thumbEmpty]}>
                      <Text style={styles.thumbLetter}>{item.title.charAt(0).toUpperCase()}</Text>
                    </View>
                  )}
                  <View style={styles.cardBody}>
                    <Text style={styles.cardTitle} numberOfLines={2}>
                      {item.title}
                    </Text>
                    <Text style={styles.cardPartner} numberOfLines={1}>
                      {item.role === 'lender' ? 'You lent to' : 'You borrowed from'} {item.partner}
                    </Text>
                    <View style={styles.cardPills}>
                      <StatusPill status={item.status} />
                      {item.overdue ? <Text style={styles.warnPill}>OVERDUE</Text> : null}
                      {item.daysLate > 0 ? (
                        <Text style={styles.latePill}>{item.daysLate} DAYS LATE</Text>
                      ) : null}
                      {item.onTime ? <Text style={styles.okPill}>ON TIME</Text> : null}
                    </View>
                  </View>
                </View>
                <View style={styles.dates}>
                  <Text style={styles.dateText}>
                    <Text style={styles.dateKey}>Due </Text>
                    {day(item.dueAt)}
                  </Text>
                  <Text style={styles.dateText}>
                    <Text style={styles.dateKey}>{out ? 'Started ' : 'Back '}</Text>
                    {out ? day(item.completedAt ?? item.createdAt) : day(item.returnedAt ?? item.completedAt)}
                  </Text>
                </View>
              </PressableScale>
            </Reveal>
          );
        }}
        ListEmptyComponent={
          loans === null ? (
            <View style={styles.skeletonWrap}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={styles.skeletonCard}>
                  <Skeleton width={52} height={70} radius={radius.sm} />
                  <View style={styles.skeletonBody}>
                    <Skeleton width="70%" height={16} />
                    <Skeleton width="45%" height={12} />
                    <Skeleton width={64} height={16} radius={8} />
                  </View>
                </View>
              ))}
            </View>
          ) : error ? undefined : (
            <EmptyState
              title={filter === 'out' ? 'Nothing is out now' : filter === 'done' ? 'No finished loans' : 'No loans yet'}
              body="Lend a book or borrow one. The record writes itself when the handoff is done."
              actionLabel="Browse books"
              onAction={() => router.push('/')}
            />
          )
        }
      />
    </View>
  );
}

const emptyStats: RecordStats = {
  lent: 0,
  borrowed: 0,
  active: 0,
  overdue: 0,
  returnedOnTime: 0,
  returnedLate: 0,
  lateDays: 0,
  finished: 0,
  onTimeRate: null,
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  list: { padding: spacing.lg, paddingTop: spacing.md },
  hero: {
    backgroundColor: colors.wine,
    borderRadius: radius.xl,
    padding: spacing.xl,
    ...shadow.raised,
  },
  heroKicker: {
    fontSize: fontSize.tiny,
    letterSpacing: 1.8,
    fontWeight: '800',
    color: colors.gold,
    marginBottom: spacing.sm,
  },
  heroTitle: { fontSize: fontSize.display, fontWeight: '900', color: colors.surface },
  heroBody: { fontSize: fontSize.small + 1, color: colors.goldSoft, marginTop: spacing.xs, lineHeight: 19 },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg, marginBottom: spacing.sm },
  rateValue: { fontSize: 40, fontWeight: '900', color: colors.gold, lineHeight: 44 },
  rateText: { flex: 1, gap: 2 },
  rateLabel: { fontSize: fontSize.small, fontWeight: '800', color: colors.surface },
  rateSub: { fontSize: fontSize.tiny, color: colors.goldSoft },
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: radius.md,
    paddingVertical: spacing.md,
  },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statNumber: { fontSize: fontSize.title, fontWeight: '900', color: colors.surface },
  statWarn: { color: '#F0B9B1' },
  statLabel: { fontSize: fontSize.tiny, color: colors.goldSoft },
  divider: { width: 1, height: 24, backgroundColor: 'rgba(255,255,255,0.16)' },
  lateNote: {
    fontSize: fontSize.tiny + 1,
    color: colors.goldSoft,
    marginTop: spacing.md,
    lineHeight: 17,
  },
  chips: { flexDirection: 'row', gap: spacing.sm, paddingTop: spacing.lg },
  bannerWrap: { paddingTop: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginTop: spacing.md,
    ...shadow.card,
  },
  cardOverdue: { borderColor: '#E3B4AC' },
  cardRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  thumb: { width: 52, height: 70, borderRadius: radius.sm, backgroundColor: colors.chipBg },
  thumbEmpty: { backgroundColor: colors.wine, alignItems: 'center', justifyContent: 'center' },
  thumbLetter: { color: colors.gold, fontSize: fontSize.title, fontWeight: '900' },
  cardBody: { flex: 1, gap: 3 },
  cardTitle: { fontSize: fontSize.body, fontWeight: '700', color: colors.text, lineHeight: 20 },
  cardPartner: { fontSize: fontSize.tiny + 1, color: colors.textMuted },
  cardPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4, alignItems: 'center' },
  warnPill: {
    fontSize: fontSize.tiny - 1,
    fontWeight: '900',
    color: colors.surface,
    backgroundColor: colors.danger,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    overflow: 'hidden',
    letterSpacing: 0.4,
  },
  latePill: {
    fontSize: fontSize.tiny - 1,
    fontWeight: '900',
    color: colors.danger,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    overflow: 'hidden',
    letterSpacing: 0.4,
  },
  okPill: {
    fontSize: fontSize.tiny - 1,
    fontWeight: '900',
    color: colors.success,
    backgroundColor: colors.successSoft,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    overflow: 'hidden',
    letterSpacing: 0.4,
  },
  dates: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  dateText: { fontSize: fontSize.tiny, color: colors.textMuted },
  dateKey: { fontWeight: '800', color: colors.textSoft },
  skeletonWrap: { paddingTop: spacing.md },
  skeletonCard: {
    flexDirection: 'row',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  skeletonBody: { flex: 1, gap: spacing.sm },
});
