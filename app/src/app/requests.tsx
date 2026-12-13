import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText, type Exchange } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { ErrorBanner } from '@/components/error-banner';
import { PressableScale } from '@/components/pressable-scale';
import { Skeleton } from '@/components/skeleton';
import { StatusPill } from '@/components/status-pill';

type Data = { incoming: Exchange[]; outgoing: Exchange[] };

// Loans show their due date so the owner knows when a book is expected back.
function loanLine(item: Exchange): string | null {
  if (item.type !== 'lend' || !item.dueAt) return null;
  const due = new Date(item.dueAt * 1000).toLocaleDateString();
  if (item.status === 'returned') return 'Book returned';
  if (item.status === 'completed') {
    return item.returnMarkedAt ? `Marked returned · due ${due}` : `Return by ${due}`;
  }
  if (item.status === 'accepted') return `Return by ${due}`;
  return null;
}

function ExchangeRow({ item, onPress }: { item: Exchange; onPress: () => void }) {
  const photo = item.listing.photos[0];
  const money =
    item.type === 'buy'
      ? item.listing.price === 0
        ? 'Free'
        : `₹${item.listing.price}`
      : 'Lend';

  return (
    <PressableScale onPress={onPress} style={styles.card} haptic>
      <View style={styles.cardRow}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.thumb} contentFit="cover" />
        ) : (
          <View style={[styles.thumb, styles.thumbEmpty]}>
            <Text style={styles.thumbLetter}>{item.listing.title.charAt(0).toUpperCase()}</Text>
          </View>
        )}
        <View style={styles.cardBody}>
          <Text style={styles.cardTitle} numberOfLines={2}>
            {item.listing.title}
          </Text>
          <Text style={styles.cardMeta}>
            {item.role === 'owner' ? 'From' : 'To'} {item.partner.name} · {money}
          </Text>
          {loanLine(item) ? <Text style={styles.cardDue}>{loanLine(item)}</Text> : null}
          <View style={styles.pillRow}>
            <StatusPill status={item.status} />
          </View>
        </View>
        <Text style={styles.chevron}>›</Text>
      </View>
    </PressableScale>
  );
}

function ListSkeleton() {
  return (
    <View style={styles.skeletonWrap}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.skeletonCard}>
          <Skeleton width={56} height={76} radius={radius.sm} />
          <View style={styles.skeletonBody}>
            <Skeleton width="70%" height={15} />
            <Skeleton width="45%" height={11} />
            <Skeleton width={70} height={16} radius={8} />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function Requests() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [tab, setTab] = useState<'in' | 'out'>('in');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    setError(null);
    try {
      setData(await api.exchanges());
    } catch (e) {
      setError(errorText(e));
      setData((prev) => prev ?? { incoming: [], outgoing: [] });
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (user) load();
    }, [load, user])
  );

  const rows = data ? (tab === 'in' ? data.incoming : data.outgoing) : null;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Requests' }} />
      <View style={styles.tabs}>
        <Chip label={`Incoming${data ? ` (${data.incoming.length})` : ''}`} active={tab === 'in'} onPress={() => setTab('in')} />
        <Chip label={`Outgoing${data ? ` (${data.outgoing.length})` : ''}`} active={tab === 'out'} onPress={() => setTab('out')} />
      </View>

      {error ? (
        <View style={styles.banner}>
          <ErrorBanner message={error} onRetry={() => load()} />
        </View>
      ) : null}

      {rows === null ? (
        <ListSkeleton />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xxl }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.gold} colors={[colors.gold]} />
          }
          renderItem={({ item }) => (
            <ExchangeRow
              item={item}
              onPress={() => router.push({ pathname: '/exchange/[id]', params: { id: item.id } })}
            />
          )}
          ListEmptyComponent={
            error ? undefined : (
              <EmptyState
                title={tab === 'in' ? 'No requests yet' : 'You have not asked for anything'}
                body={
                  tab === 'in'
                    ? 'When a student asks for one of your books, it shows here.'
                    : 'Open a listing and tap “Request” to start.'
                }
                actionLabel={tab === 'out' ? 'Browse books' : undefined}
                onAction={tab === 'out' ? () => router.replace('/') : undefined}
              />
            )
          }
        />
      )}
      {rows !== null && refreshing ? <ActivityIndicator color={colors.gold} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  tabs: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  banner: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  list: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  cardRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  thumb: { width: 56, height: 76, borderRadius: radius.sm, backgroundColor: colors.chipBg },
  thumbEmpty: { backgroundColor: colors.wine, alignItems: 'center', justifyContent: 'center' },
  thumbLetter: { color: colors.gold, fontSize: fontSize.title, fontWeight: '900' },
  cardBody: { flex: 1, gap: 3 },
  cardTitle: { fontSize: fontSize.body, fontWeight: '700', color: colors.text, lineHeight: 20 },
  cardMeta: { fontSize: fontSize.tiny + 1, color: colors.textMuted },
  cardDue: { fontSize: fontSize.tiny + 1, color: colors.textSoft, fontWeight: '700' },
  pillRow: { flexDirection: 'row', marginTop: 4 },
  chevron: { fontSize: fontSize.title, color: colors.textMuted, lineHeight: 24 },
  skeletonWrap: { paddingHorizontal: spacing.lg },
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
