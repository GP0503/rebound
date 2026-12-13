import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText, type BlockedStudent } from '@/lib/api';
import { colors, fontSize, radius, spacing } from '@/theme';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { ErrorBanner } from '@/components/error-banner';

export default function Safety() {
  const insets = useSafeAreaInsets();
  const [blocks, setBlocks] = useState<BlockedStudent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const { blocks } = await api.blocks();
      setBlocks(blocks);
    } catch (e) {
      setError(errorText(e));
      setBlocks((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const unblock = async (id: string) => {
    setBusyId(id);
    try {
      await api.unblockUser(id);
      setBlocks((prev) => (prev ?? []).filter((b) => b.id !== id));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.screen}>
      {error ? (
        <View style={styles.banner}>
          <ErrorBanner message={error} onRetry={load} />
        </View>
      ) : null}

      {blocks === null ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.gold} />
        </View>
      ) : (
        <FlatList
          data={blocks}
          keyExtractor={(b) => b.id}
          contentContainerStyle={[
            styles.list,
            { paddingBottom: insets.bottom + spacing.xxl },
            blocks.length === 0 && styles.listEmpty,
          ]}
          ListHeaderComponent={
            blocks.length > 0 ? (
              <Text style={styles.hint}>
                You do not see listings or requests from these students. They do not see yours.
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              title="No blocked students"
              body="If someone bothers you, open their listing and tap “Block this student”."
            />
          }
          renderItem={({ item }) => (
            <View style={styles.row}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{item.name.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.name}>{item.name}</Text>
                <Text style={styles.meta}>
                  Blocked on {new Date(item.blockedAt * 1000).toLocaleDateString()}
                </Text>
              </View>
              <Button
                label="Unblock"
                variant="secondary"
                onPress={() => unblock(item.id)}
                loading={busyId === item.id}
                style={styles.unblock}
              />
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  banner: { padding: spacing.lg },
  list: { padding: spacing.lg, gap: spacing.md },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  hint: {
    fontSize: fontSize.small,
    color: colors.textMuted,
    lineHeight: 19,
    marginBottom: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.wine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.gold, fontWeight: '800', fontSize: fontSize.body },
  rowBody: { flex: 1, gap: 2 },
  name: { fontSize: fontSize.body, fontWeight: '700', color: colors.text },
  meta: { fontSize: fontSize.tiny + 1, color: colors.textMuted },
  unblock: { paddingHorizontal: spacing.md },
});
