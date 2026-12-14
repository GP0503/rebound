import { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText, type CourseBank } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { Button } from '@/components/button';
import { EmptyState } from '@/components/empty-state';
import { ErrorBanner } from '@/components/error-banner';
import { Field } from '@/components/field';
import { MeterBar, Reveal } from '@/components/motion';
import { PressableScale } from '@/components/pressable-scale';
import { Skeleton } from '@/components/skeleton';

function when(seconds: number | null): string {
  if (!seconds) return 'no files yet';
  const days = Math.floor((Date.now() / 1000 - seconds) / 86400);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(seconds * 1000).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

export default function Banks() {
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [rows, setRows] = useState<CourseBank[] | null>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);

  // New bank form.
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 320);
    return () => clearTimeout(t);
  }, [query]);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      setError(null);
      try {
        const { banks } = await api.banks(search);
        setRows(banks);
      } catch (e) {
        setError(errorText(e));
        setRows((prev) => prev ?? []);
      } finally {
        setRefreshing(false);
      }
    },
    [search]
  );

  useFocusEffect(
    useCallback(() => {
      if (user) load();
    }, [load, user])
  );

  const resetForm = () => {
    setName('');
    setCode('');
    setFormError(null);
  };

  const submit = async () => {
    if (name.trim().length < 2) {
      setFormError('Add the course name.');
      return;
    }
    const cleaned = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 2) {
      setFormError('Add the course code, for example CS201.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const { bank } = await api.createBank({ name: name.trim(), code: cleaned });
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      resetForm();
      setCreating(false);
      router.push({ pathname: '/bank/[id]', params: { id: bank.id } });
    } catch (e) {
      setFormError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const totalFiles = rows?.reduce((sum, b) => sum + b.files, 0) ?? 0;
  const totalPyqs = rows?.reduce((sum, b) => sum + b.pyqs, 0) ?? 0;
  const withFiles = rows?.filter((b) => b.files > 0).length ?? 0;

  return (
    <View style={styles.screen}>
      <FlatList
        data={rows ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.xxl }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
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
                <Text style={styles.heroKicker}>PAST PAPERS · NOTES · BY COURSE</Text>
                <Text style={styles.heroTitle}>Course banks</Text>
                <Text style={styles.heroBody}>
                  One place for every paper and note of a course. Anyone can add. Anyone can
                  open it, any time.
                </Text>

                <View style={styles.heroStats}>
                  <View style={styles.heroStat}>
                    <Text style={styles.heroNumber}>{rows?.length ?? 0}</Text>
                    <Text style={styles.heroLabel}>courses</Text>
                  </View>
                  <View style={styles.heroDivider} />
                  <View style={styles.heroStat}>
                    <Text style={styles.heroNumber}>{totalFiles}</Text>
                    <Text style={styles.heroLabel}>files</Text>
                  </View>
                  <View style={styles.heroDivider} />
                  <View style={styles.heroStat}>
                    <Text style={styles.heroNumber}>{totalPyqs}</Text>
                    <Text style={styles.heroLabel}>past papers</Text>
                  </View>
                </View>

                <View style={styles.heroMeter}>
                  <MeterBar
                    value={rows?.length ? withFiles / rows.length : 0}
                    tone="gold"
                    height={6}
                  />
                  <Text style={styles.heroMeterText}>
                    {rows?.length
                      ? `${withFiles} of ${rows.length} banks have a file`
                      : 'Be the first to open a bank'}
                  </Text>
                </View>

                <PressableScale
                  onPress={() => {
                    resetForm();
                    setCreating(true);
                  }}
                  haptic
                  style={styles.heroButton}
                >
                  <Text style={styles.heroButtonText}>+ Create a course bank</Text>
                </PressableScale>
              </View>
            </Reveal>

            <Reveal index={1}>
              <Field
                placeholder="Search a course code or name"
                value={query}
                onChangeText={setQuery}
                autoCapitalize="characters"
                autoCorrect={false}
                clearButtonMode="while-editing"
                containerStyle={styles.searchWrap}
              />
            </Reveal>

            {error ? (
              <View style={styles.bannerWrap}>
                <ErrorBanner message={error} onRetry={() => load()} />
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <Reveal index={Math.min(index + 2, 9)}>
            <PressableScale
              onPress={() => router.push({ pathname: '/bank/[id]', params: { id: item.id } })}
              haptic
              style={styles.card}
            >
              <View style={styles.codeBox}>
                <Text style={styles.codeText} numberOfLines={1}>
                  {item.code}
                </Text>
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {item.name}
                </Text>
                <Text style={styles.cardMeta}>
                  {item.files} {item.files === 1 ? 'file' : 'files'} · {item.pyqs} past{' '}
                  {item.pyqs === 1 ? 'paper' : 'papers'}
                </Text>
                <Text style={styles.cardFoot}>
                  {item.mine ? 'You opened it' : item.createdBy.name} · {when(item.lastFileAt)}
                </Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </PressableScale>
          </Reveal>
        )}
        ListEmptyComponent={
          rows === null ? (
            <View style={styles.skeletonWrap}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={styles.skeletonCard}>
                  <Skeleton width={54} height={54} radius={radius.md} />
                  <View style={styles.skeletonBody}>
                    <Skeleton width="70%" height={16} />
                    <Skeleton width="45%" height={12} />
                  </View>
                </View>
              ))}
            </View>
          ) : error ? undefined : (
            <EmptyState
              title={search ? `No bank for “${search}”` : 'No course banks yet'}
              body={
                search
                  ? 'Open a bank for this course and add the first paper.'
                  : 'Open a bank for your course. Add a past paper or a note. The next student finds it here.'
              }
              actionLabel="Create a course bank"
              onAction={() => {
                resetForm();
                setCreating(true);
              }}
            />
          )
        }
      />

      <Modal
        visible={creating}
        transparent
        animationType="slide"
        onRequestClose={() => setCreating(false)}
      >
        <View style={styles.modalBackdrop}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalWrap}
          >
            <View style={styles.sheet}>
              <View style={styles.sheetHandle} />
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Text style={styles.sheetTitle}>Create a course bank</Text>
                <Text style={styles.sheetSub}>
                  The code keeps one bank per course. If the code is taken, open that bank
                  instead.
                </Text>

                <Field
                  label="Course name"
                  placeholder="e.g. Data Structures and Algorithms"
                  value={name}
                  onChangeText={setName}
                  maxLength={80}
                  containerStyle={styles.field}
                />
                <Field
                  label="Course code"
                  placeholder="e.g. CS201"
                  value={code}
                  onChangeText={(t) => setCode(t.toUpperCase())}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={16}
                  containerStyle={styles.field}
                />
                <Text style={styles.hint}>
                  Letters and numbers only. “cs 201” and “CS-201” become CS201.
                </Text>

                {formError ? <Text style={styles.formError}>{formError}</Text> : null}

                <Button
                  label="Open the bank"
                  onPress={submit}
                  loading={saving}
                  style={styles.submit}
                />
                <Button label="Cancel" onPress={() => setCreating(false)} variant="ghost" />
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </View>
  );
}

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
    letterSpacing: 1.6,
    fontWeight: '800',
    color: colors.gold,
    marginBottom: spacing.sm,
  },
  heroTitle: { fontSize: fontSize.display, fontWeight: '900', color: colors.surface },
  heroBody: {
    fontSize: fontSize.small + 1,
    color: colors.goldSoft,
    marginTop: spacing.xs,
    lineHeight: 19,
  },
  heroStats: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: radius.md,
    paddingVertical: spacing.md,
  },
  heroStat: { flex: 1, alignItems: 'center', gap: 2 },
  heroNumber: { fontSize: fontSize.title, fontWeight: '900', color: colors.surface },
  heroLabel: { fontSize: fontSize.tiny, color: colors.goldSoft, letterSpacing: 0.3 },
  heroDivider: { width: 1, height: 26, backgroundColor: 'rgba(255,255,255,0.16)' },
  heroMeter: { marginTop: spacing.md, gap: 6 },
  heroMeterText: { fontSize: fontSize.tiny, color: colors.goldSoft, fontWeight: '700' },
  heroButton: {
    marginTop: spacing.lg,
    backgroundColor: colors.gold,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  heroButtonText: { fontSize: fontSize.body, fontWeight: '900', color: colors.text },
  searchWrap: { marginTop: spacing.lg },
  bannerWrap: { paddingTop: spacing.md },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginTop: spacing.md,
    ...shadow.card,
  },
  codeBox: {
    minWidth: 62,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.wine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeText: { fontSize: fontSize.small, fontWeight: '900', color: colors.gold, letterSpacing: 0.5 },
  cardBody: { flex: 1 },
  cardTitle: { fontSize: fontSize.heading, fontWeight: '800', color: colors.text, lineHeight: 22 },
  cardMeta: { fontSize: fontSize.small, color: colors.textMuted, marginTop: 2 },
  cardFoot: { fontSize: fontSize.tiny, color: colors.textMuted, marginTop: 3 },
  chevron: { fontSize: fontSize.title, color: colors.textMuted, lineHeight: 24 },
  skeletonWrap: { paddingTop: spacing.md, gap: spacing.md },
  skeletonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  skeletonBody: { flex: 1, gap: spacing.sm },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(44,30,34,0.55)', justifyContent: 'flex-end' },
  modalWrap: { maxHeight: '92%' },
  sheet: {
    backgroundColor: colors.cream,
    borderTopLeftRadius: radius.xl + 6,
    borderTopRightRadius: radius.xl + 6,
    padding: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  sheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    alignSelf: 'center',
    marginBottom: spacing.lg,
  },
  sheetTitle: { fontSize: fontSize.title, fontWeight: '900', color: colors.text },
  sheetSub: { fontSize: fontSize.small, color: colors.textMuted, marginTop: 4, lineHeight: 18 },
  field: { marginTop: spacing.md },
  hint: { fontSize: fontSize.tiny, color: colors.textMuted, marginTop: spacing.sm, lineHeight: 16 },
  formError: { color: colors.danger, fontSize: fontSize.small, fontWeight: '700', marginTop: spacing.md },
  submit: { marginTop: spacing.lg },
});
