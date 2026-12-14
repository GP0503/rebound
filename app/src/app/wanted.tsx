import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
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
import { useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText, type Branch, type WantedPost } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { ErrorBanner } from '@/components/error-banner';
import { Field } from '@/components/field';
import { MeterBar, Reveal } from '@/components/motion';
import { PressableScale } from '@/components/pressable-scale';
import { Skeleton } from '@/components/skeleton';

type Filter = 'all' | 'forMe' | 'mine';

function ago(seconds: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - seconds);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  const days = Math.floor(diff / 86400);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

function confirmAsync(title: string, message: string, okLabel = 'Delete'): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(
      (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm?.(`${title}\n${message}`) ??
        false
    );
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: okLabel, style: 'destructive', onPress: () => resolve(true) },
    ]);
  });
}

export default function WantedBoard() {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();

  const [rows, setRows] = useState<WantedPost[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [composing, setComposing] = useState(false);
  const [branches, setBranches] = useState<Record<string, string>>({});

  // New ask form.
  const [kind, setKind] = useState<'book' | 'notes'>('book');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [course, setCourse] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 320);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    api
      .config()
      .then((c: { branches: Branch[] }) =>
        setBranches(Object.fromEntries(c.branches.map((b) => [b.code, b.label])))
      )
      .catch(() => {});
  }, []);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      setError(null);
      try {
        const params: Record<string, string> = {};
        if (filter === 'forMe') params.forMe = '1';
        if (filter === 'mine') params.mine = '1';
        if (search) params.q = search;
        const { wanted } = await api.wanted(params);
        setRows(wanted);
      } catch (e) {
        setError(errorText(e));
        setRows((prev) => prev ?? []);
      } finally {
        setRefreshing(false);
      }
    },
    [filter, search]
  );

  useFocusEffect(
    useCallback(() => {
      if (user) load();
    }, [load, user])
  );

  const resetForm = () => {
    setKind('book');
    setTitle('');
    setAuthor('');
    setCourse('');
    setMaxPrice('');
    setNote('');
    setFormError(null);
  };

  const submit = async () => {
    if (title.trim().length < 2) {
      setFormError('Add the name of the book or the notes.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const price = maxPrice.trim() ? Number(maxPrice.replace(/[^0-9]/g, '')) : undefined;
      await api.createWanted({
        kind,
        title: title.trim(),
        author: author.trim() || undefined,
        courseCode: course.trim() || undefined,
        maxPrice: Number.isFinite(price as number) ? price : undefined,
        note: note.trim() || undefined,
        branches: user?.branch ? [user.branch] : undefined,
        semesters: user?.semester ? [user.semester] : undefined,
      });
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      resetForm();
      setComposing(false);
      await load();
    } catch (e) {
      setFormError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const offer = async (item: WantedPost) => {
    try {
      await api.offerWanted(item.id);
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      setRows(
        (prev) =>
          prev?.map((w) =>
            w.id === item.id ? { ...w, offers: w.offers + 1, myOffer: true } : w
          ) ?? null
      );
    } catch (e) {
      setError(errorText(e));
    }
  };

  const close = async (item: WantedPost) => {
    try {
      await api.closeWanted(item.id, 'found');
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const remove = async (item: WantedPost) => {
    const yes = await confirmAsync('Delete this ask?', `“${item.title}” goes away for everyone.`);
    if (!yes) return;
    const before = rows;
    setRows((prev) => prev?.filter((w) => w.id !== item.id) ?? null);
    try {
      await api.deleteWanted(item.id);
    } catch (e) {
      setError(errorText(e));
      setRows(before ?? null);
    }
  };

  const openCount = rows?.filter((w) => w.status === 'open').length ?? 0;
  const answered = rows?.filter((w) => w.offers > 0).length ?? 0;
  const myAsks = rows?.filter((w) => w.mine).length ?? 0;

  const branchLabel = (code: string) => branches[code] ?? code;

  return (
    <View style={styles.screen}>
      <FlatList
        data={rows ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 96 }]}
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
                <Text style={styles.heroKicker}>ASK · ANSWER · HAND OVER</Text>
                <Text style={styles.heroTitle}>Wanted board</Text>
                <Text style={styles.heroBody}>
                  Ask for a book. A student who has it answers you.
                </Text>

                <View style={styles.heroStats}>
                  <View style={styles.heroStat}>
                    <Text style={styles.heroNumber}>{openCount}</Text>
                    <Text style={styles.heroLabel}>open asks</Text>
                  </View>
                  <View style={styles.heroDivider} />
                  <View style={styles.heroStat}>
                    <Text style={styles.heroNumber}>{answered}</Text>
                    <Text style={styles.heroLabel}>answered</Text>
                  </View>
                  <View style={styles.heroDivider} />
                  <View style={styles.heroStat}>
                    <Text style={styles.heroNumber}>{myAsks}</Text>
                    <Text style={styles.heroLabel}>yours</Text>
                  </View>
                </View>

                <View style={styles.heroMeter}>
                  <MeterBar
                    value={openCount ? answered / openCount : 0}
                    tone="gold"
                    height={6}
                  />
                  <Text style={styles.heroMeterText}>
                    {openCount ? `${Math.round((answered / openCount) * 100)}% of asks get an answer` : 'Be the first to ask'}
                  </Text>
                </View>

                <PressableScale
                  onPress={() => {
                    resetForm();
                    setComposing(true);
                  }}
                  haptic
                  style={styles.heroButton}
                >
                  <Text style={styles.heroButtonText}>+ Post an ask</Text>
                </PressableScale>
              </View>
            </Reveal>

            <Reveal index={1}>
              <Field
                placeholder="Search a title, author or course code"
                value={query}
                onChangeText={setQuery}
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="while-editing"
                containerStyle={styles.searchWrap}
              />
            </Reveal>

            <Reveal index={2}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
                keyboardShouldPersistTaps="handled"
              >
                <Chip label="All asks" active={filter === 'all'} onPress={() => setFilter('all')} compact />
                <Chip label="For me" active={filter === 'forMe'} onPress={() => setFilter('forMe')} compact />
                <Chip label="My asks" active={filter === 'mine'} onPress={() => setFilter('mine')} compact />
              </ScrollView>
            </Reveal>

            {error ? (
              <View style={styles.bannerWrap}>
                <ErrorBanner message={error} onRetry={() => load()} />
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => (
          <Reveal index={Math.min(index + 3, 9)}>
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.tag}>{item.kind === 'notes' ? 'NOTES' : 'BOOK'}</Text>
                <Text style={styles.time}>{ago(item.createdAt)}</Text>
              </View>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.cardMeta}>
                {[item.author, item.courseCode].filter(Boolean).join(' · ') || 'No author or course code'}
              </Text>
              {item.note ? <Text style={styles.cardNote}>“{item.note}”</Text> : null}

              <View style={styles.cardFacts}>
                <Text style={styles.fact}>
                  {item.maxPrice !== null
                    ? item.maxPrice === 0
                      ? 'Free only'
                      : `Up to ₹${item.maxPrice}`
                    : 'Any price'}
                </Text>
                {item.semesters.length ? <Text style={styles.fact}>Sem {item.semesters.join(', ')}</Text> : null}
                {item.branches.length ? (
                  <Text style={styles.fact}>{item.branches.map(branchLabel).join(', ')}</Text>
                ) : null}
              </View>

              <View style={styles.cardFooter}>
                <Text style={styles.owner} numberOfLines={1}>
                  {item.mine ? 'You asked' : item.owner.name} · {item.offers}{' '}
                  {item.offers === 1 ? 'answer' : 'answers'}
                </Text>
                {item.status !== 'open' ? <Text style={styles.closedTag}>CLOSED</Text> : null}
              </View>

              {item.status === 'open' ? (
                <View style={styles.actions}>
                  {item.mine ? (
                    <>
                      <PressableScale onPress={() => close(item)} style={[styles.smallButton, styles.goldSmall]}>
                        <Text style={styles.smallGoldText}>I got it</Text>
                      </PressableScale>
                      <PressableScale onPress={() => remove(item)} style={styles.smallButton}>
                        <Text style={styles.smallText}>Delete</Text>
                      </PressableScale>
                    </>
                  ) : item.myOffer ? (
                    <View style={[styles.smallButton, styles.doneSmall]}>
                      <Text style={styles.doneText}>You answered this</Text>
                    </View>
                  ) : (
                    <PressableScale onPress={() => offer(item)} haptic style={[styles.smallButton, styles.goldSmall]}>
                      <Text style={styles.smallGoldText}>I have this</Text>
                    </PressableScale>
                  )}
                </View>
              ) : null}
            </View>
          </Reveal>
        )}
        ListEmptyComponent={
          rows === null ? (
            <View style={styles.skeletonWrap}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={styles.skeletonCard}>
                  <Skeleton width={60} height={12} />
                  <Skeleton width="70%" height={17} />
                  <Skeleton width="45%" height={12} />
                </View>
              ))}
            </View>
          ) : error ? undefined : (
            <EmptyState
              title={search ? `No asks for “${search}”` : 'No asks here yet'}
              body={
                filter === 'mine'
                  ? 'Post an ask and it shows here, so you can close it later.'
                  : 'Ask for the book you need. A student who has it can answer you.'
              }
              actionLabel="Post an ask"
              onAction={() => {
                resetForm();
                setComposing(true);
              }}
            />
          )
        }
      />

      <Modal
        visible={composing}
        transparent
        animationType="slide"
        onRequestClose={() => setComposing(false)}
      >
        <View style={styles.modalBackdrop}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalWrap}
          >
            <View style={styles.sheet}>
              <View style={styles.sheetHandle} />
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Text style={styles.sheetTitle}>What do you need?</Text>
                <Text style={styles.sheetSub}>
                  A student who has it gets a message and can answer you.
                </Text>

                <View style={styles.kindRow}>
                  <Chip label="A book" active={kind === 'book'} onPress={() => setKind('book')} compact />
                  <Chip label="Notes" active={kind === 'notes'} onPress={() => setKind('notes')} compact />
                </View>

                <Field
                  label="Title"
                  placeholder="e.g. Engineering Mathematics II"
                  value={title}
                  onChangeText={setTitle}
                  maxLength={120}
                  containerStyle={styles.field}
                />
                <Field
                  label="Author or publisher (optional)"
                  placeholder="e.g. B. S. Grewal"
                  value={author}
                  onChangeText={setAuthor}
                  maxLength={80}
                  containerStyle={styles.field}
                />
                <Field
                  label="Course code (optional)"
                  placeholder="e.g. MAT1021"
                  value={course}
                  onChangeText={setCourse}
                  autoCapitalize="characters"
                  maxLength={40}
                  containerStyle={styles.field}
                />
                <Field
                  label="Top price in rupees (optional)"
                  placeholder="e.g. 300"
                  value={maxPrice}
                  onChangeText={setMaxPrice}
                  keyboardType="number-pad"
                  maxLength={6}
                  containerStyle={styles.field}
                />
                <Field
                  label="Note (optional)"
                  placeholder="e.g. Any edition is fine. I need it before the test."
                  value={note}
                  onChangeText={setNote}
                  multiline
                  maxLength={300}
                  style={styles.noteInput}
                  containerStyle={styles.field}
                />

                {formError ? <Text style={styles.formError}>{formError}</Text> : null}

                <Button label="Post on the board" onPress={submit} loading={saving} style={styles.submit} />
                <Button label="Cancel" onPress={() => setComposing(false)} variant="ghost" />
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
  chips: { gap: spacing.sm, paddingTop: spacing.md },
  bannerWrap: { paddingTop: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: spacing.md,
    ...shadow.card,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tag: {
    fontSize: fontSize.tiny - 1,
    fontWeight: '900',
    letterSpacing: 1,
    color: colors.wine,
    backgroundColor: colors.goldSoft,
    borderRadius: radius.sm - 3,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  time: { fontSize: fontSize.tiny, color: colors.textMuted, fontWeight: '600' },
  cardTitle: {
    fontSize: fontSize.heading,
    fontWeight: '800',
    color: colors.text,
    marginTop: spacing.sm,
    lineHeight: 23,
  },
  cardMeta: { fontSize: fontSize.small, color: colors.textMuted, marginTop: 2 },
  cardNote: {
    fontSize: fontSize.small + 1,
    color: colors.textSoft,
    fontStyle: 'italic',
    marginTop: spacing.sm,
    lineHeight: 20,
  },
  cardFacts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.md },
  fact: {
    fontSize: fontSize.tiny,
    fontWeight: '700',
    color: colors.textSoft,
    backgroundColor: colors.chipBg,
    borderRadius: radius.sm - 2,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  owner: { flex: 1, fontSize: fontSize.tiny + 1, color: colors.textMuted },
  closedTag: { fontSize: fontSize.tiny - 1, fontWeight: '900', color: colors.textMuted, letterSpacing: 0.8 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  smallButton: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 1,
    alignItems: 'center',
  },
  goldSmall: { backgroundColor: colors.gold, borderColor: colors.gold },
  doneSmall: { backgroundColor: colors.successSoft, borderColor: colors.successSoft },
  smallGoldText: { fontSize: fontSize.small, fontWeight: '800', color: colors.text },
  smallText: { fontSize: fontSize.small, fontWeight: '700', color: colors.danger },
  doneText: { fontSize: fontSize.small, fontWeight: '800', color: colors.success },
  skeletonWrap: { paddingTop: spacing.md, gap: spacing.md },
  skeletonCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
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
  kindRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  field: { marginTop: spacing.md },
  noteInput: { minHeight: 84, textAlignVertical: 'top' },
  formError: { color: colors.danger, fontSize: fontSize.small, fontWeight: '700', marginTop: spacing.md },
  submit: { marginTop: spacing.lg },
});
