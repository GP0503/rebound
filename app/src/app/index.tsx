import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  RefreshControl,
  Platform,
} from 'react-native';
import { Redirect, Stack, useFocusEffect, useRouter } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useAuth } from '@/lib/auth';
import { api, errorText, type Branch, type Listing, type WishlistInput } from '@/lib/api';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { Chip } from '@/components/chip';
import { ListingCard } from '@/components/listing-card';
import { ErrorBanner } from '@/components/error-banner';
import { EmptyState } from '@/components/empty-state';
import { Skeleton } from '@/components/skeleton';
import { PressableScale } from '@/components/pressable-scale';

const CATEGORIES = [
  { key: '', label: 'All' },
  { key: 'academic', label: 'Academic' },
  { key: 'novel', label: 'Novels' },
  { key: 'notes', label: 'Notes' },
] as const;

function Splash() {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.gold} size="large" />
    </View>
  );
}

function FeedSkeleton() {
  return (
    <View style={styles.skeletonWrap}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={styles.skeletonCard}>
          <Skeleton width={62} height={86} radius={radius.sm} />
          <View style={styles.skeletonBody}>
            <Skeleton width="75%" height={16} />
            <Skeleton width="45%" height={12} />
            <View style={styles.skeletonRow}>
              <Skeleton width={58} height={18} radius={6} />
              <Skeleton width={72} height={18} radius={6} />
            </View>
            <Skeleton width="55%" height={11} />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function Home() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [listings, setListings] = useState<Listing[] | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [category, setCategory] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [wishSaved, setWishSaved] = useState(false);

  // Debounce typing so we do not call the API on every key.
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  const load = useCallback(
    async (mode: 'quiet' | 'refresh') => {
      if (mode === 'refresh') setRefreshing(true);
      else setBusy(true);
      setError(null);
      try {
        const params: Record<string, string> = {};
        if (category) params.category = category;
        if (freeOnly) params.free = '1';
        if (search) params.q = search;
        // Semester-aware feed only applies to academic listings.
        if (category === 'academic' && user?.branch) params.branch = user.branch;
        if (category === 'academic' && user?.semester) params.semester = String(user.semester);
        const [{ listings: rows }, cfg] = await Promise.all([api.listings(params), api.config()]);
        setListings(rows);
        setBranches(cfg.branches);
      } catch (e) {
        setError(errorText(e));
        setListings((prev) => prev ?? []);
      } finally {
        setBusy(false);
        setRefreshing(false);
      }
    },
    [category, freeOnly, search, user]
  );

  useEffect(() => {
    if (!loading && user) load('quiet');
  }, [load, loading, user]);

  // Read the badge number each time the feed comes back on screen.
  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      api
        .unreadCount()
        .then((r) => setUnread(r.unread))
        .catch(() => {});
    }, [user])
  );

  // A new filter is a new search, so the save button comes back.
  useEffect(() => {
    setWishSaved(false);
  }, [search, category, freeOnly]);

  if (loading) return <Splash />;
  if (!user) return <Redirect href="/sign-in" />;
  if (!user.name || !user.branch || !user.semester) return <Redirect href="/setup" />;

  const branchLabel = branches.find((b) => b.code === user.branch)?.label ?? user.branch;
  const count = listings?.length ?? 0;
  const filtering = search.length > 0 || category.length > 0 || freeOnly;

  // The search needs at least one filter, or the API says no.
  const canSaveWish = search.length > 0 || freeOnly || category === 'academic';

  const saveWish = async () => {
    const body: WishlistInput = {};
    if (search) body.query = search;
    if (freeOnly) body.maxPrice = 0;
    if (category === 'academic' && user?.branch) body.branches = [user.branch];
    if (category === 'academic' && user?.semester) body.semesters = [user.semester];
    try {
      await api.addWishlist(body);
      setWishSaved(true);
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <PressableScale
              onPress={() => router.push('/profile')}
              hitSlop={12}
              accessibilityLabel="Your profile"
            >
              <Text style={styles.headerAvatar}>{(user.name ?? 'S').charAt(0).toUpperCase()}</Text>
            </PressableScale>
          ),
        }}
      />

      <Animated.View
        entering={Platform.OS === 'web' ? undefined : FadeIn.duration(300)}
        style={styles.top}
      >
        <View style={styles.helloRow}>
          <View style={styles.helloText}>
            <Text style={styles.hello}>Hi {user.name.split(' ')[0]}</Text>
            <Text style={styles.sub}>
              {branchLabel} · Semester {user.semester}
            </Text>
          </View>
          <PressableScale
            onPress={() => router.push('/notifications')}
            hitSlop={8}
            accessibilityLabel={unread > 0 ? `Alerts, ${unread} unread` : 'Alerts'}
            style={[styles.alerts, unread > 0 && styles.alertsActive]}
          >
            <Text style={[styles.alertsText, unread > 0 && styles.alertsTextActive]}>Alerts</Text>
            {unread > 0 ? <Text style={styles.alertsCount}>{unread > 9 ? '9+' : unread}</Text> : null}
          </PressableScale>
        </View>

        <View style={styles.searchWrap}>
          <TextInput
            style={styles.search}
            placeholder="Search title, author or course code"
            placeholderTextColor={colors.textMuted}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
          keyboardShouldPersistTaps="handled"
        >
          {CATEGORIES.map((c) => (
            <Chip
              key={c.key}
              label={c.label}
              active={category === c.key}
              onPress={() => setCategory(c.key)}
              compact
            />
          ))}
          <Chip label="Free only" active={freeOnly} onPress={() => setFreeOnly(!freeOnly)} compact />
        </ScrollView>

        <View style={styles.shortcuts}>
          <PressableScale
            onPress={() => router.push('/wanted')}
            haptic
            style={styles.shortcut}
            accessibilityLabel="Open the wanted board"
          >
            <Text style={styles.shortcutTitle}>Wanted board</Text>
            <Text style={styles.shortcutBody}>Ask for a book</Text>
          </PressableScale>
          <PressableScale
            onPress={() => router.push('/record')}
            haptic
            style={styles.shortcut}
            accessibilityLabel="Open your lending record"
          >
            <Text style={styles.shortcutTitle}>Lending record</Text>
            <Text style={styles.shortcutBody}>Loans and returns</Text>
          </PressableScale>
        </View>

        <PressableScale
          onPress={() => router.push('/banks')}
          haptic
          style={styles.bankBanner}
          accessibilityLabel="Open the course banks"
        >
          <View style={styles.bankBannerText}>
            <Text style={styles.bankBannerTitle}>Course banks</Text>
            <Text style={styles.bankBannerBody}>Past papers and notes, by course code</Text>
          </View>
          <Text style={styles.bankBannerChevron}>›</Text>
        </PressableScale>
      </Animated.View>

      <View style={styles.metaRow}>
        <Text style={styles.metaText}>
          {listings === null
            ? 'Loading books'
            : `${count} ${count === 1 ? 'result' : 'results'}`}
        </Text>
        {busy ? <ActivityIndicator size="small" color={colors.gold} /> : null}
      </View>

      {error ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={error} onRetry={() => load('quiet')} />
        </View>
      ) : null}

      {listings === null ? (
        <FeedSkeleton />
      ) : (
        <FlatList
          data={listings}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load('refresh')}
              tintColor={colors.gold}
              colors={[colors.gold]}
            />
          }
          renderItem={({ item, index }) => (
            <ListingCard
              listing={item}
              index={index}
              onPress={() => router.push({ pathname: '/listing/[id]', params: { id: item.id } })}
            />
          )}
          ListEmptyComponent={
            error ? undefined : (
              <EmptyState
                title={search ? `No matches for “${search}”` : 'No books here yet'}
                body={
                  wishSaved
                    ? 'Saved. We will send you a message when a book like this is up.'
                    : search
                      ? 'Try another title, author or course code.'
                      : filtering
                        ? 'Nothing matches these filters right now.'
                        : 'When students list books and notes, they will show up here.'
                }
                actionLabel={
                  filtering && canSaveWish && !wishSaved ? 'Ping me when this appears' : undefined
                }
                onAction={filtering && canSaveWish && !wishSaved ? saveWish : undefined}
              />
            )
          }
        />
      )}

      <PressableScale
        onPress={() => router.push('/listing/new')}
        haptic
        accessibilityLabel="List a book"
        style={styles.fab}
      >
        <Text style={styles.fabText}>+</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream },
  headerAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.gold,
    color: colors.text,
    fontSize: fontSize.small,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 30,
    overflow: 'hidden',
  },
  top: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    backgroundColor: colors.cream,
  },
  helloRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  helloText: { flex: 1 },
  alerts: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
  },
  alertsActive: { backgroundColor: colors.goldSoft, borderColor: colors.gold },
  alertsText: { fontSize: fontSize.tiny + 1, fontWeight: '700', color: colors.textSoft },
  alertsTextActive: { color: colors.wine },
  alertsCount: {
    fontSize: fontSize.tiny,
    fontWeight: '800',
    color: colors.surface,
    backgroundColor: colors.wine,
    borderRadius: radius.pill,
    minWidth: 18,
    textAlign: 'center',
    paddingHorizontal: 5,
    paddingVertical: 1,
    overflow: 'hidden',
  },
  hello: { fontSize: fontSize.title, fontWeight: '800', color: colors.text },
  sub: { fontSize: fontSize.small, color: colors.textMuted, marginTop: 2 },
  searchWrap: { marginTop: spacing.md },
  search: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md - 3,
    fontSize: fontSize.body,
    color: colors.text,
  },
  chips: { gap: spacing.sm, paddingTop: spacing.md, paddingRight: spacing.lg },
  shortcuts: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  shortcut: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  shortcutTitle: { fontSize: fontSize.small, fontWeight: '800', color: colors.wine },
  shortcutBody: { fontSize: fontSize.tiny, color: colors.textMuted, marginTop: 1 },
  bankBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.sm,
    backgroundColor: colors.wineSoft,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md - 2,
  },
  bankBannerText: { flex: 1 },
  bankBannerTitle: { fontSize: fontSize.small + 1, fontWeight: '900', color: colors.gold },
  bankBannerBody: { fontSize: fontSize.tiny, color: colors.goldSoft, marginTop: 1 },
  bankBannerChevron: { fontSize: fontSize.title, color: colors.gold, lineHeight: 24 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  metaText: { fontSize: fontSize.tiny + 1, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.3 },
  bannerWrap: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl + spacing.xxl },
  fab: {
    position: 'absolute',
    right: spacing.lg + 2,
    bottom: spacing.xl,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.raised,
  },
  fabText: { fontSize: 30, fontWeight: '600', color: colors.text, lineHeight: 34 },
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
    ...shadow.card,
  },
  skeletonBody: { flex: 1, gap: spacing.sm },
  skeletonRow: { flexDirection: 'row', gap: 6 },
});
