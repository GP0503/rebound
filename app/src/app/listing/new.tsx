import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText, type Branch, type ListingInput } from '@/lib/api';
import { colors, fontSize, radius, spacing } from '@/theme';
import { Chip } from '@/components/chip';
import { Button } from '@/components/button';
import { Field } from '@/components/field';
import { PressableScale } from '@/components/pressable-scale';

const STEPS = ['What', 'For whom', 'Deal'];

const CONDITIONS = [
  { key: 'new', label: 'New' },
  { key: 'like_new', label: 'Like new' },
  { key: 'good', label: 'Good' },
  { key: 'worn', label: 'Worn' },
] as const;

const HIGHLIGHTS = [
  { key: 'clean', label: 'Clean' },
  { key: 'light', label: 'Light notes' },
  { key: 'heavy', label: 'Heavy notes' },
] as const;

const MODES = [
  { key: 'sell', label: 'Sell' },
  { key: 'lend', label: 'Lend' },
  { key: 'both', label: 'Sell or lend' },
] as const;

export default function NewListing() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  // The keyboard covers the lower fields. Scroll the field into view after it opens.
  const keepFieldVisible = () => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 250);
  };

  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<'book' | 'notes'>('book');
  const [category, setCategory] = useState<'academic' | 'novel' | 'notes'>('academic');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [edition, setEdition] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [description, setDescription] = useState('');

  const [branches, setBranches] = useState<string[]>([]);
  const [semesters, setSemesters] = useState<number[]>([]);
  const [condition, setCondition] = useState<'new' | 'like_new' | 'good' | 'worn'>('good');
  const [highlight, setHighlight] = useState<'clean' | 'light' | 'heavy'>('clean');

  const [mode, setMode] = useState<'sell' | 'lend' | 'both'>('sell');
  const [price, setPrice] = useState('');
  const [deposit, setDeposit] = useState('');
  const [lendDays, setLendDays] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);

  const [branchList, setBranchList] = useState<Branch[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .config()
      .then((c) => setBranchList(c.branches))
      .catch(() => {});
  }, []);

  const toggle = <T,>(list: T[], value: T, set: (next: T[]) => void) => {
    set(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  };

  const pickPhotos = async () => {
    const remaining = 5 - photos.length;
    if (remaining <= 0) return;
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.6,
      allowsMultipleSelection: true,
      selectionLimit: remaining,
    });
    if (res.canceled || res.assets.length === 0) return;
    setError(null);
    setUploading(res.assets.length);
    for (const asset of res.assets) {
      try {
        const { url } = await api.uploadPhoto(asset.uri, asset.mimeType ?? 'image/jpeg');
        setPhotos((prev) => [...prev, url].slice(0, 5));
      } catch (e) {
        setError(errorText(e));
      } finally {
        setUploading((n) => Math.max(0, n - 1));
      }
    }
  };

  const validation = (): string | null => {
    if (step === 0) {
      if (title.trim().length < 2) return 'Add a title first.';
      return null;
    }
    if (step === 1) {
      if (category === 'academic' && semesters.length === 0) {
        return 'Pick at least one semester for a course book.';
      }
      return null;
    }
    if (mode !== 'lend' && price.trim() === '') return 'Add a price. Use 0 to give it free.';
    if ((mode === 'lend' || mode === 'both') && Number(lendDays) < 1) {
      return 'Add how many days the lend lasts.';
    }
    return null;
  };

  const next = () => {
    const problem = validation();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    if (step < 2) setStep(step + 1);
    else submit();
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const lending = mode === 'lend' || mode === 'both';
    const input: ListingInput = {
      kind,
      category,
      title: title.trim(),
      author: author.trim() || undefined,
      edition: edition.trim() || undefined,
      description: description.trim() || undefined,
      courseCode: courseCode.trim() || undefined,
      branches,
      semesters,
      mode,
      price: Number(price) || 0,
      deposit: lending && deposit.trim() !== '' ? Number(deposit) : undefined,
      lendDays: lending ? Number(lendDays) : undefined,
      condition,
      highlightDensity: highlight,
      photos,
    };
    try {
      const { listing } = await api.createListing(input);
      router.replace({ pathname: '/listing/[id]', params: { id: listing.id } });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <Stack.Screen options={{ title: 'List something' }} />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.progressRow}>
          {STEPS.map((label, i) => (
            <View key={label} style={styles.progressItem}>
              <View style={[styles.bar, i <= step && styles.barActive]} />
              <Text style={[styles.progressLabel, i === step && styles.progressLabelActive]}>
                {label}
              </Text>
            </View>
          ))}
        </View>

        {step === 0 ? (
          <View style={styles.section}>
            <Text style={styles.label}>Type</Text>
            <View style={styles.row}>
              <Chip
                label="Book"
                active={kind === 'book'}
                onPress={() => {
                  setKind('book');
                  if (category === 'notes') setCategory('academic');
                }}
              />
              <Chip
                label="Notes / PYQ"
                active={kind === 'notes'}
                onPress={() => {
                  setKind('notes');
                  setCategory('notes');
                }}
              />
            </View>

            {kind === 'book' ? (
              <>
                <Text style={styles.label}>Category</Text>
                <View style={styles.row}>
                  <Chip
                    label="Course book"
                    active={category === 'academic'}
                    onPress={() => setCategory('academic')}
                  />
                  <Chip
                    label="Novel"
                    active={category === 'novel'}
                    onPress={() => {
                      setCategory('novel');
                      setSemesters([]);
                    }}
                  />
                </View>
              </>
            ) : null}

            <Field
              label="Title"
              containerStyle={styles.field}
              placeholder="Engineering Mathematics Vol 2"
              value={title}
              onChangeText={setTitle}
              maxLength={120}
            />
            <Field
              label={kind === 'notes' ? 'Subject' : 'Author'}
              containerStyle={styles.field}
              placeholder={kind === 'notes' ? 'Maths 2' : 'B.S. Grewal'}
              value={author}
              onChangeText={setAuthor}
              maxLength={80}
            />
            <Field
              label="Edition (optional)"
              containerStyle={styles.field}
              placeholder="3rd edition"
              value={edition}
              onChangeText={setEdition}
              maxLength={40}
            />
            {category === 'academic' ? (
              <Field
                label="Course code (optional)"
                containerStyle={styles.field}
                placeholder="CY21B"
                value={courseCode}
                onChangeText={setCourseCode}
                autoCapitalize="characters"
                maxLength={40}
              />
            ) : null}
          </View>
        ) : null}

        {step === 1 ? (
          <View style={styles.section}>
            <Text style={styles.label}>Branches that need it</Text>
            <View style={styles.wrap}>
              {branchList.map((b) => (
                <Chip
                  key={b.code}
                  label={b.label}
                  active={branches.includes(b.code)}
                  onPress={() => toggle(branches, b.code, setBranches)}
                  compact
                />
              ))}
            </View>
            <Text style={styles.hint}>Leave empty if it fits everyone.</Text>

            {category === 'academic' ? (
              <>
                <Text style={styles.label}>Semesters</Text>
                <View style={styles.wrap}>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                    <Chip
                      key={s}
                      label={String(s)}
                      active={semesters.includes(s)}
                      onPress={() => toggle(semesters, s, setSemesters)}
                      compact
                    />
                  ))}
                </View>
              </>
            ) : null}

            <Text style={styles.label}>Condition</Text>
            <View style={styles.wrap}>
              {CONDITIONS.map((c) => (
                <Chip
                  key={c.key}
                  label={c.label}
                  active={condition === c.key}
                  onPress={() => setCondition(c.key)}
                  compact
                />
              ))}
            </View>

            <Text style={styles.label}>Highlights and notes</Text>
            <View style={styles.wrap}>
              {HIGHLIGHTS.map((h) => (
                <Chip
                  key={h.key}
                  label={h.label}
                  active={highlight === h.key}
                  onPress={() => setHighlight(h.key)}
                  compact
                />
              ))}
            </View>

            <Field
              label="Description (optional)"
              containerStyle={styles.field}
              placeholder="Useful notes on the back cover, torn page 40..."
              value={description}
              onChangeText={setDescription}
              onFocus={keepFieldVisible}
              multiline
              numberOfLines={4}
              maxLength={1000}
              style={styles.multiline}
            />
          </View>
        ) : null}

        {step === 2 ? (
          <View style={styles.section}>
            <Text style={styles.label}>How do you want to give it?</Text>
            <View style={styles.wrap}>
              {MODES.map((m) => (
                <Chip
                  key={m.key}
                  label={m.label}
                  active={mode === m.key}
                  onPress={() => setMode(m.key)}
                />
              ))}
            </View>

            {mode !== 'lend' ? (
              <Field
                label="Price in rupees"
                containerStyle={styles.field}
                placeholder="250"
                keyboardType="number-pad"
                value={price}
                onChangeText={setPrice}
                onFocus={keepFieldVisible}
                maxLength={6}
              />
            ) : (
              <Text style={styles.hint}>Free to borrow. You can ask for a deposit below.</Text>
            )}

            {mode !== 'sell' ? (
              <>
                <Field
                  label="Lend days"
                  containerStyle={styles.field}
                  placeholder="21"
                  keyboardType="number-pad"
                  value={lendDays}
                  onChangeText={setLendDays}
                  onFocus={keepFieldVisible}
                  maxLength={3}
                />
                <Field
                  label="Deposit in rupees (optional)"
                  containerStyle={styles.field}
                  placeholder="100"
                  keyboardType="number-pad"
                  value={deposit}
                  onChangeText={setDeposit}
                  onFocus={keepFieldVisible}
                  maxLength={6}
                />
              </>
            ) : null}

            <Text style={styles.label}>Photos</Text>
            <View style={styles.wrap}>
              {photos.map((url) => (
                <View key={url} style={styles.photoWrap}>
                  <Image source={{ uri: url }} style={styles.photo} contentFit="cover" />
                  <PressableScale
                    onPress={() => setPhotos((prev) => prev.filter((p) => p !== url))}
                    style={styles.remove}
                    haptic
                  >
                    <Text style={styles.removeText}>×</Text>
                  </PressableScale>
                </View>
              ))}
              {photos.length + uploading < 5 ? (
                <PressableScale onPress={pickPhotos} style={styles.addPhoto} haptic>
                  {uploading > 0 ? (
                    <ActivityIndicator color={colors.gold} />
                  ) : (
                    <Text style={styles.addPhotoText}>+ Photo</Text>
                  )}
                </PressableScale>
              ) : null}
            </View>
            <Text style={styles.hint}>
              Up to 5 photos. Each photo must be under 3 MB and in JPG, PNG or WebP
              format. Real photos sell faster.
            </Text>
          </View>
        ) : null}

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.footer}>
          <Button label={step === 2 ? 'Publish' : 'Continue'} onPress={next} loading={busy} />
          {step > 0 ? (
            <Button label="Back" onPress={() => setStep(step - 1)} variant="ghost" />
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  content: { padding: spacing.xl, paddingTop: spacing.lg },
  progressRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xl },
  progressItem: { flex: 1, gap: 6 },
  bar: { height: 4, borderRadius: 2, backgroundColor: colors.chipBg },
  barActive: { backgroundColor: colors.gold },
  progressLabel: { fontSize: fontSize.tiny, color: colors.textMuted, fontWeight: '600' },
  progressLabelActive: { color: colors.text },
  section: { gap: 2 },
  label: {
    fontSize: fontSize.small,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  row: { flexDirection: 'row', gap: spacing.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  field: { marginTop: spacing.lg },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  hint: { fontSize: fontSize.tiny + 1, color: colors.textMuted, marginTop: spacing.sm },
  error: { color: colors.danger, fontSize: fontSize.small, marginTop: spacing.lg },
  footer: { marginTop: spacing.xxl, gap: spacing.sm },
  photoWrap: { position: 'relative' },
  photo: { width: 84, height: 84, borderRadius: radius.md, backgroundColor: colors.chipBg },
  remove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.wine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeText: { color: colors.surface, fontSize: 15, fontWeight: '800', lineHeight: 17 },
  addPhoto: {
    width: 84,
    height: 84,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  addPhotoText: { color: colors.textSoft, fontSize: fontSize.small, fontWeight: '700' },
});
