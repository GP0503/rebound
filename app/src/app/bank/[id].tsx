import { useCallback, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  api,
  errorText,
  type BankFile,
  type CourseBank,
  type PickedFile,
} from '@/lib/api';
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

type Filter = 'all' | 'pyq' | 'notes';

const MAX_BYTES = 10 * 1024 * 1024;

function day(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function examLabel(file: BankFile): string {
  const parts: string[] = [];
  if (file.examType === 'mid') parts.push('Mid sem');
  if (file.examType === 'end') parts.push('End sem');
  if (file.year) parts.push(String(file.year));
  return parts.join(' · ');
}

// One word or a few words. Every word must show up in the title, the year, the
// exam, the kind, the file type, or the name of the student who added it.
function matches(file: BankFile, words: string[]): boolean {
  if (!words.length) return true;
  const hay = [
    file.title,
    examLabel(file),
    file.kind === 'pyq' ? 'past paper pyq' : file.kind === 'notes' ? 'notes' : 'file other',
    file.mime === 'application/pdf' ? 'pdf' : 'image photo jpg png',
    file.uploader.name,
  ]
    .join(' ')
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

function openFile(url: string) {
  if (Platform.OS === 'web') {
    (globalThis as unknown as { open?: (u: string, t: string) => void }).open?.(url, '_blank');
    return;
  }
  Linking.openURL(url).catch(() => {});
}

function confirmAsync(title: string, message: string, okLabel = 'Remove'): Promise<boolean> {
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
      { text: okLabel, style: 'destructive', onPress: () => resolve(true) },
    ]);
  });
}

export default function Bank() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();

  const [bank, setBank] = useState<CourseBank | null>(null);
  const [files, setFiles] = useState<BankFile[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Add-file sheet.
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<PickedFile | null>(null);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'pyq' | 'notes' | 'other'>('pyq');
  const [examType, setExamType] = useState<'mid' | 'end' | 'other' | null>('end');
  const [year, setYear] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      if (!id) return;
      if (refresh) setRefreshing(true);
      setError(null);
      try {
        const res = await api.bank(id);
        setBank(res.bank);
        setFiles(res.files);
      } catch (e) {
        setError(errorText(e));
        setFiles((prev) => prev ?? []);
      } finally {
        setRefreshing(false);
      }
    },
    [id]
  );

  useFocusEffect(
    useCallback(() => {
      if (user) load();
    }, [load, user])
  );

  const resetForm = () => {
    setPicked(null);
    setTitle('');
    setKind('pyq');
    setExamType('end');
    setYear('');
    setFormError(null);
  };

  const pick = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      if (asset.size && asset.size > MAX_BYTES) {
        setFormError('That file is over 10 MB. Send a smaller one.');
        return;
      }
      setFormError(null);
      setPicked({
        uri: asset.uri,
        name: asset.name || 'paper.pdf',
        type: asset.mimeType || 'application/pdf',
        blob: (asset as unknown as { file?: Blob }).file,
      });
      if (!title.trim()) {
        // The file name is usually close to the real title.
        setTitle((asset.name || '').replace(/\.[a-z0-9]+$/i, '').slice(0, 120));
      }
    } catch (e) {
      setFormError(errorText(e));
    }
  };

  const upload = async () => {
    if (!picked) {
      setFormError('Pick a PDF or a photo first.');
      return;
    }
    if (title.trim().length < 2) {
      setFormError('Add a title, for example “End sem 2024”.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const y = Number(year.trim());
      await api.uploadBankFile(id, picked, {
        title: title.trim(),
        kind,
        examType: examType ?? undefined,
        year: Number.isFinite(y) && y >= 2000 && y <= 2100 ? y : undefined,
      });
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      resetForm();
      setAdding(false);
      await load();
    } catch (e) {
      setFormError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (file: BankFile) => {
    const yes = await confirmAsync('Remove this file?', `“${file.title}” goes away for everyone.`);
    if (!yes) return;
    const before = files;
    setFiles((prev) => prev?.filter((f) => f.id !== file.id) ?? null);
    try {
      await api.deleteBankFile(file.id);
      await load();
    } catch (e) {
      setError(errorText(e));
      setFiles(before ?? null);
    }
  };

  const report = async (file: BankFile) => {
    const yes = await confirmAsync(
      'Report this file?',
      'Three reports hide it until a moderator checks it.',
      'Report'
    );
    if (!yes) return;
    try {
      await api.reportBankFile(file.id);
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = files
    ? files.filter((f) => {
        const kindOk =
          filter === 'all' ? true : filter === 'pyq' ? f.kind === 'pyq' : f.kind !== 'pyq';
        return kindOk && matches(f, words);
      })
    : null;

  const pyqShare = bank && bank.files ? bank.pyqs / bank.files : 0;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: bank?.code ?? 'Course bank' }} />
      <FlatList
        data={shown ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 96 }]}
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
                <Text style={styles.heroKicker}>{bank?.code ?? 'COURSE BANK'}</Text>
                <Text style={styles.heroTitle}>{bank?.name ?? 'Loading'}</Text>
                <Text style={styles.heroBody}>
                  Past papers and notes for this course. Anyone in the campus can add, and
                  anyone can read.
                </Text>

                <View style={styles.heroStats}>
                  <View style={styles.heroStat}>
                    <Text style={styles.heroNumber}>{bank?.files ?? 0}</Text>
                    <Text style={styles.heroLabel}>files</Text>
                  </View>
                  <View style={styles.heroDivider} />
                  <View style={styles.heroStat}>
                    <Text style={styles.heroNumber}>{bank?.pyqs ?? 0}</Text>
                    <Text style={styles.heroLabel}>past papers</Text>
                  </View>
                  <View style={styles.heroDivider} />
                  <View style={styles.heroStat}>
                    <Text style={styles.heroNumber}>{bank ? (bank.mine ? 'You' : 'Open') : '—'}</Text>
                    <Text style={styles.heroLabel}>{bank?.mine ? 'opened it' : 'to all'}</Text>
                  </View>
                </View>

                <View style={styles.heroMeter}>
                  <MeterBar value={pyqShare} tone="gold" height={6} />
                  <Text style={styles.heroMeterText}>
                    {bank?.files
                      ? `${Math.round(pyqShare * 100)}% of the files are past papers`
                      : 'No files yet. Add the first one.'}
                  </Text>
                </View>

                <PressableScale
                  onPress={() => {
                    resetForm();
                    setAdding(true);
                  }}
                  haptic
                  style={styles.heroButton}
                >
                  <Text style={styles.heroButtonText}>+ Add a file</Text>
                </PressableScale>
              </View>
            </Reveal>

            <Reveal index={1}>
              <View style={styles.chips}>
                <Chip label="All files" active={filter === 'all'} onPress={() => setFilter('all')} compact />
                <Chip label="Past papers" active={filter === 'pyq'} onPress={() => setFilter('pyq')} compact />
                <Chip label="Notes" active={filter === 'notes'} onPress={() => setFilter('notes')} compact />
              </View>
            </Reveal>

            <Reveal index={1}>
              <Field
                placeholder="Search by title, year, exam or student"
                value={query}
                onChangeText={setQuery}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                clearButtonMode="while-editing"
                containerStyle={styles.searchWrap}
              />
              {words.length && files ? (
                <Text style={styles.searchCount}>
                  {shown?.length ?? 0} of {files.length} {files.length === 1 ? 'file' : 'files'}
                </Text>
              ) : null}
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
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.tag}>
                  {item.kind === 'pyq' ? 'PAST PAPER' : item.kind === 'notes' ? 'NOTES' : 'FILE'}
                </Text>
                <Text style={styles.size}>{size(item.bytes)}</Text>
              </View>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.cardMeta}>
                {[examLabel(item), item.mime === 'application/pdf' ? 'PDF' : 'Image']
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <Text style={styles.cardFoot} numberOfLines={1}>
                {item.mine ? 'You added it' : item.uploader.name} · {day(item.createdAt)}
              </Text>
              {item.hidden ? (
                <Text style={styles.hiddenNote}>
                  Hidden after reports. Only you can see it, until a moderator checks.
                </Text>
              ) : null}

              <View style={styles.actions}>
                <PressableScale
                  onPress={() => openFile(item.url)}
                  haptic
                  style={[styles.smallButton, styles.goldSmall]}
                >
                  <Text style={styles.smallGoldText}>Open</Text>
                </PressableScale>
                {item.canDelete ? (
                  <PressableScale onPress={() => remove(item)} style={styles.smallButton}>
                    <Text style={styles.smallText}>Remove</Text>
                  </PressableScale>
                ) : item.mine ? null : (
                  <PressableScale onPress={() => report(item)} style={styles.smallButton}>
                    <Text style={styles.smallSoftText}>Report</Text>
                  </PressableScale>
                )}
              </View>
            </View>
          </Reveal>
        )}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          shown === null ? (
            <View style={styles.skeletonWrap}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={styles.skeletonCard}>
                  <Skeleton width={70} height={12} />
                  <Skeleton width="70%" height={17} />
                  <Skeleton width="45%" height={12} />
                </View>
              ))}
            </View>
          ) : error ? undefined : words.length ? (
            <EmptyState
              title={`No file matches “${query.trim()}”`}
              body="Try a year, an exam name, or fewer words."
              actionLabel="Clear search"
              onAction={() => setQuery('')}
            />
          ) : (
            <EmptyState
              title={filter === 'pyq' ? 'No past papers yet' : filter === 'notes' ? 'No notes yet' : 'This bank is empty'}
              body="Add the paper you have. The next student who opens this course finds it here."
              actionLabel="Add a file"
              onAction={() => {
                resetForm();
                setAdding(true);
              }}
            />
          )
        }
      />

      <Modal visible={adding} transparent animationType="slide" onRequestClose={() => setAdding(false)}>
        <View style={styles.modalBackdrop}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.modalWrap}
          >
            <View style={styles.sheet}>
              <View style={styles.sheetHandle} />
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Text style={styles.sheetTitle}>Add a file</Text>
                <Text style={styles.sheetSub}>
                  A PDF or a photo of a paper. Up to 10 MB. Add only what you may share.
                </Text>

                <PressableScale onPress={pick} style={styles.pickBox} haptic>
                  <Text style={styles.pickTitle}>{picked ? picked.name : 'Choose a file'}</Text>
                  <Text style={styles.pickBody}>
                    {picked ? 'Tap to change' : 'PDF, JPG, PNG or WebP'}
                  </Text>
                </PressableScale>

                <Field
                  label="Title"
                  placeholder="e.g. End sem 2024"
                  value={title}
                  onChangeText={setTitle}
                  maxLength={120}
                  containerStyle={styles.field}
                />

                <Text style={styles.label}>What is it?</Text>
                <View style={styles.chipRow}>
                  <Chip label="Past paper" active={kind === 'pyq'} onPress={() => setKind('pyq')} compact />
                  <Chip label="Notes" active={kind === 'notes'} onPress={() => setKind('notes')} compact />
                  <Chip label="Other" active={kind === 'other'} onPress={() => setKind('other')} compact />
                </View>

                {kind === 'pyq' ? (
                  <>
                    <Text style={styles.label}>Which exam?</Text>
                    <View style={styles.chipRow}>
                      <Chip
                        label="Mid sem"
                        active={examType === 'mid'}
                        onPress={() => setExamType('mid')}
                        compact
                      />
                      <Chip
                        label="End sem"
                        active={examType === 'end'}
                        onPress={() => setExamType('end')}
                        compact
                      />
                      <Chip
                        label="Other"
                        active={examType === 'other'}
                        onPress={() => setExamType('other')}
                        compact
                      />
                    </View>
                    <Field
                      label="Year (optional)"
                      placeholder="e.g. 2024"
                      value={year}
                      onChangeText={setYear}
                      keyboardType="number-pad"
                      maxLength={4}
                      containerStyle={styles.field}
                    />
                  </>
                ) : null}

                {formError ? <Text style={styles.formError}>{formError}</Text> : null}

                <Button label="Add to the bank" onPress={upload} loading={saving} style={styles.submit} />
                <Button label="Cancel" onPress={() => setAdding(false)} variant="ghost" />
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
    fontSize: fontSize.small,
    letterSpacing: 1.8,
    fontWeight: '900',
    color: colors.gold,
    marginBottom: spacing.sm,
  },
  heroTitle: { fontSize: fontSize.title, fontWeight: '900', color: colors.surface, lineHeight: 28 },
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
  chips: { flexDirection: 'row', gap: spacing.sm, paddingTop: spacing.lg, flexWrap: 'wrap' },
  searchWrap: { marginTop: spacing.md },
  searchCount: {
    fontSize: fontSize.tiny,
    color: colors.textMuted,
    fontWeight: '700',
    marginTop: spacing.sm,
  },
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
  size: { fontSize: fontSize.tiny, color: colors.textMuted, fontWeight: '700' },
  cardTitle: {
    fontSize: fontSize.heading,
    fontWeight: '800',
    color: colors.text,
    marginTop: spacing.sm,
    lineHeight: 23,
  },
  cardMeta: { fontSize: fontSize.small, color: colors.textMuted, marginTop: 2 },
  cardFoot: { fontSize: fontSize.tiny, color: colors.textMuted, marginTop: 3 },
  hiddenNote: {
    fontSize: fontSize.tiny,
    color: colors.danger,
    fontWeight: '700',
    marginTop: spacing.sm,
    lineHeight: 16,
  },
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
  smallGoldText: { fontSize: fontSize.small, fontWeight: '800', color: colors.text },
  smallText: { fontSize: fontSize.small, fontWeight: '700', color: colors.danger },
  smallSoftText: { fontSize: fontSize.small, fontWeight: '700', color: colors.textSoft },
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
  pickBox: {
    marginTop: spacing.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    padding: spacing.lg,
    alignItems: 'center',
  },
  pickTitle: { fontSize: fontSize.body, fontWeight: '800', color: colors.wine },
  pickBody: { fontSize: fontSize.tiny, color: colors.textMuted, marginTop: 3 },
  field: { marginTop: spacing.md },
  label: {
    fontSize: fontSize.tiny,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginTop: spacing.lg,
  },
  chipRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm, flexWrap: 'wrap' },
  formError: { color: colors.danger, fontSize: fontSize.small, fontWeight: '700', marginTop: spacing.md },
  submit: { marginTop: spacing.lg },
});
