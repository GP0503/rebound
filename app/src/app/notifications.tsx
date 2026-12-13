import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText, type AppNotification } from '@/lib/api';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { PressableScale } from '@/components/pressable-scale';
import { ErrorBanner } from '@/components/error-banner';
import { EmptyState } from '@/components/empty-state';
import { Skeleton } from '@/components/skeleton';

// "2 h ago" style text. Short and easy to read.
function timeAgo(seconds: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - seconds);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} d ago`;
  return new Date(seconds * 1000).toLocaleDateString();
}

export default function Notifications() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<AppNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (mode: 'quiet' | 'refresh') => {
    if (mode === 'refresh') setRefreshing(true);
    setError(null);
    try {
      const res = await api.notifications();
      setRows(res.notifications);
      setUnread(res.unread);
    } catch (e) {
      setError(errorText(e));
      setRows((prev) => prev ?? []);
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Reload every time the screen comes back, so a new message shows at once.
  useFocusEffect(
    useCallback(() => {
      load('quiet');
    }, [load])
  );

  const markAll = async () => {
    if (!rows?.length) return;
    setRows((prev) => prev?.map((n) => ({ ...n, readAt: n.readAt ?? Math.floor(Date.now() / 1000) })) ?? null);
    setUnread(0);
    try {
      await api.markAllNotificationsRead();
    } catch {
      load('quiet');
    }
  };

  const open = async (n: AppNotification) => {
    if (n.readAt === null) {
      setRows((prev) => prev?.map((row) => (row.id === n.id ? { ...row, readAt: Math.floor(Date.now() / 1000) } : row)) ?? null);
      setUnread((u) => Math.max(0, u - 1));
      api.markNotificationRead(n.id).catch(() => {});
    }
    if (n.data.exchangeId) {
      router.push({ pathname: '/exchange/[id]', params: { id: n.data.exchangeId } });
    } else if (n.data.listingId) {
      router.push({ pathname: '/listing/[id]', params: { id: n.data.listingId } });
    }
  };

  return (
    <View style={styles.screen}>
      {error ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={error} onRetry={() => load('quiet')} />
        </View>
      ) : null}

      {rows === null ? (
        <View style={styles.skeletonWrap}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.skeletonCard}>
              <Skeleton width="60%" height={15} />
              <Skeleton width="90%" height={12} />
              <Skeleton width="35%" height={10} />
            </View>
          ))}
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xxl }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load('refresh')}
              tintColor={colors.gold}
              colors={[colors.gold]}
            />
          }
          ListHeaderComponent={
            unread > 0 ? (
              <View style={styles.countRow}>
                <Text style={styles.count}>
                  {unread} unread {unread === 1 ? 'message' : 'messages'}
                </Text>
                <PressableScale onPress={markAll} hitSlop={10} accessibilityLabel="Mark all as read">
                  <Text style={styles.markAll}>Mark all read</Text>
                </PressableScale>
              </View>
            ) : undefined
          }
          renderItem={({ item }) => (
            <PressableScale
              onPress={() => open(item)}
              style={[styles.card, item.readAt === null && styles.cardUnread]}
            >
              <View style={styles.cardTop}>
                {item.readAt === null ? <View style={styles.dot} /> : <View style={styles.dotSpace} />}
                <Text style={styles.title} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.time}>{timeAgo(item.createdAt)}</Text>
              </View>
              <Text style={styles.body}>{item.body}</Text>
            </PressableScale>
          )}
          ListEmptyComponent={
            <EmptyState
              title="No messages yet"
              body="When someone asks for your book, or a book you want is listed, you will see it here."
            />
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  markAll: { color: colors.wine, fontSize: fontSize.small, fontWeight: '800' },
  bannerWrap: { padding: spacing.lg, paddingBottom: 0 },
  list: { padding: spacing.lg, gap: spacing.md },
  count: {
    fontSize: fontSize.tiny + 1,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.3,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.xs,
    ...shadow.card,
  },
  cardUnread: { borderColor: colors.gold },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.gold },
  dotSpace: { width: 8, height: 8 },
  title: { flex: 1, fontSize: fontSize.body, fontWeight: '800', color: colors.text },
  time: { fontSize: fontSize.tiny, color: colors.textMuted },
  body: { fontSize: fontSize.small + 1, color: colors.textSoft, lineHeight: 19 },
  skeletonWrap: { padding: spacing.lg, gap: spacing.md },
  skeletonCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
});
