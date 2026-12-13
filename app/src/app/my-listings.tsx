import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText, type Listing } from '@/lib/api';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { Chip } from '@/components/chip';
import { PressableScale } from '@/components/pressable-scale';
import { Badge } from '@/components/badge';
import { EmptyState } from '@/components/empty-state';
import { ErrorBanner } from '@/components/error-banner';

const TABS = [
  { key: 'active', label: 'Active' },
  { key: 'paused', label: 'Paused' },
  { key: 'completed', label: 'Sold' },
] as const;

function confirm(title: string, message: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(
      (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm?.(
        `${title}\n${message}`
      ) ?? false
    );
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Yes', style: 'destructive', onPress: () => resolve(true) },
    ]);
  });
}

export default function MyListings() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [listings, setListings] = useState<Listing[] | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('active');
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const { listings } = await api.myListings();
      setListings(listings);
    } catch (e) {
      setError(errorText(e));
      setListings([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const changeStatus = async (listing: Listing, status: 'active' | 'paused' | 'completed') => {
    setWorking(listing.id);
    try {
      await api.updateListing(listing.id, { status });
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setWorking(null);
    }
  };

  const remove = async (listing: Listing) => {
    const ok = await confirm('Delete listing?', `"${listing.title}" will be removed.`);
    if (!ok) return;
    setWorking(listing.id);
    try {
      await api.deleteListing(listing.id);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setWorking(null);
    }
  };

  const shown = (listings ?? []).filter((l) => l.status === tab);

  return (
    <View style={styles.screen}>
      <View style={styles.tabs}>
        {TABS.map((t) => (
          <Chip key={t.key} label={t.label} active={tab === t.key} onPress={() => setTab(t.key)} compact />
        ))}
      </View>

      {error ? (
        <View style={styles.banner}>
          <ErrorBanner message={error} onRetry={load} />
        </View>
      ) : null}

      {listings === null ? (
        <ActivityIndicator style={styles.loading} color={colors.gold} />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xxl }]}
          ListEmptyComponent={
            <EmptyState
              title="Nothing here"
              body={
                tab === 'active'
                  ? 'List a book or notes, and it will show here.'
                  : 'Listings you pause or sell will show here.'
              }
              actionLabel="List something"
              onAction={() => router.push('/listing/new')}
            />
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <PressableScale
                onPress={() => router.push({ pathname: '/listing/[id]', params: { id: item.id } })}
                style={styles.cardTop}
              >
                <View style={styles.cardBody}>
                  <Text style={styles.title} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <Text style={styles.meta}>
                    {item.price === 0 ? 'Free' : `₹${item.price}`} ·{' '}
                    {item.status === 'completed' ? 'Sold' : item.status === 'paused' ? 'Paused' : 'Live'}
                  </Text>
                  <View style={styles.badges}>
                    <Badge label={`${item.photos.length} photo${item.photos.length === 1 ? '' : 's'}`} />
                  </View>
                </View>
              </PressableScale>

              <View style={styles.actions}>
                {item.status === 'active' ? (
                  <PressableScale
                    onPress={() => changeStatus(item, 'paused')}
                    style={styles.action}
                    disabled={working === item.id}
                  >
                    <Text style={styles.actionText}>Pause</Text>
                  </PressableScale>
                ) : null}
                {item.status === 'active' ? (
                  <PressableScale
                    onPress={() => changeStatus(item, 'completed')}
                    style={styles.action}
                    disabled={working === item.id}
                  >
                    <Text style={styles.actionText}>Mark sold</Text>
                  </PressableScale>
                ) : null}
                {item.status === 'paused' ? (
                  <PressableScale
                    onPress={() => changeStatus(item, 'active')}
                    style={styles.action}
                    disabled={working === item.id}
                  >
                    <Text style={styles.actionText}>Make live</Text>
                  </PressableScale>
                ) : null}
                {item.status === 'completed' ? (
                  <PressableScale
                    onPress={() => changeStatus(item, 'active')}
                    style={styles.action}
                    disabled={working === item.id}
                  >
                    <Text style={styles.actionText}>Relist</Text>
                  </PressableScale>
                ) : null}
                <PressableScale
                  onPress={() => remove(item)}
                  style={styles.action}
                  disabled={working === item.id}
                >
                  <Text style={[styles.actionText, styles.delete]}>Delete</Text>
                </PressableScale>
                {working === item.id ? (
                  <ActivityIndicator size="small" color={colors.gold} />
                ) : null}
              </View>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  tabs: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  banner: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  loading: { marginTop: spacing.xxl },
  list: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
    overflow: 'hidden',
    ...shadow.card,
  },
  cardTop: { padding: spacing.lg, paddingBottom: spacing.sm },
  cardBody: { gap: 4 },
  title: { fontSize: fontSize.body + 1, fontWeight: '700', color: colors.text },
  meta: { fontSize: fontSize.small, color: colors.textMuted },
  badges: { flexDirection: 'row', gap: 6, marginTop: 4 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  action: { paddingVertical: 4 },
  actionText: { fontSize: fontSize.small, fontWeight: '700', color: colors.text },
  delete: { color: colors.danger },
});
