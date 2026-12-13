import { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText, type Branch, type Wishlist } from '@/lib/api';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { PressableScale } from '@/components/pressable-scale';
import { ErrorBanner } from '@/components/error-banner';
import { EmptyState } from '@/components/empty-state';

function describe(w: Wishlist, branchLabel: (code: string) => string): string {
  const parts: string[] = [];
  if (w.query) parts.push(`“${w.query}”`);
  if (w.maxPrice !== null) parts.push(w.maxPrice === 0 ? 'free only' : `up to ₹${w.maxPrice}`);
  if (w.branches.length) parts.push(w.branches.map(branchLabel).join(', '));
  if (w.semesters.length) parts.push(`Sem ${w.semesters.join(', ')}`);
  return parts.join(' · ');
}

export default function Wishlists() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Wishlist[] | null>(null);
  const [branches, setBranches] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const { wishlists } = await api.wishlists();
      setRows(wishlists);
    } catch (e) {
      setError(errorText(e));
      setRows((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    api
      .config()
      .then((c: { branches: Branch[] }) =>
        setBranches(Object.fromEntries(c.branches.map((b) => [b.code, b.label])))
      )
      .catch(() => {});
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const remove = async (id: string) => {
    const before = rows;
    setRows((prev) => prev?.filter((w) => w.id !== id) ?? null);
    try {
      await api.deleteWishlist(id);
    } catch (e) {
      setError(errorText(e));
      setRows(before ?? null);
    }
  };

  const branchLabel = (code: string) => branches[code] ?? code;

  return (
    <View style={styles.screen}>
      {error ? (
        <View style={styles.bannerWrap}>
          <ErrorBanner message={error} onRetry={load} />
        </View>
      ) : null}

      <FlatList
        data={rows ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xxl }]}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.text}>
              <Text style={styles.title}>{describe(item, branchLabel)}</Text>
              <Text style={styles.note}>You get a message when a book like this is listed.</Text>
            </View>
            <PressableScale
              onPress={() => remove(item.id)}
              hitSlop={10}
              accessibilityLabel="Remove this saved search"
            >
              <Text style={styles.remove}>Remove</Text>
            </PressableScale>
          </View>
        )}
        ListEmptyComponent={
          rows === null ? undefined : (
            <EmptyState
              title="No saved searches"
              body="Search the feed. When nothing matches, tap “Ping me when this appears”. You will get a message when such a book is listed."
              actionLabel="Go to the feed"
              onAction={() => router.push('/')}
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  bannerWrap: { padding: spacing.lg, paddingBottom: 0 },
  list: { padding: spacing.lg, gap: spacing.md },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    ...shadow.card,
  },
  text: { flex: 1, gap: 3 },
  title: { fontSize: fontSize.body, fontWeight: '700', color: colors.text },
  note: { fontSize: fontSize.tiny + 1, color: colors.textMuted },
  remove: { fontSize: fontSize.small, fontWeight: '700', color: colors.danger },
});
