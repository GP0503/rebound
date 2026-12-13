import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText, type Branch, type Listing } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { Badge } from '@/components/badge';
import { Button } from '@/components/button';
import { ErrorBanner } from '@/components/error-banner';
import { Skeleton } from '@/components/skeleton';
import { PressableScale } from '@/components/pressable-scale';
import { ReportSheet } from '@/components/report-sheet';

const CONDITION_LABEL: Record<string, string> = {
  new: 'New',
  like_new: 'Like new',
  good: 'Good',
  worn: 'Worn',
};

const MODE_LABEL: Record<string, string> = {
  sell: 'For sale',
  lend: 'For lend',
  both: 'Sale or lend',
};

const HIGHLIGHT_LABEL: Record<string, string> = {
  clean: 'Clean copy',
  light: 'Light highlights',
  heavy: 'Heavy highlights',
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

export default function ListingDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const [listing, setListing] = useState<Listing | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [reportTarget, setReportTarget] = useState<'listing' | 'user' | null>(null);
  const [reported, setReported] = useState(false);
  const [blockArmed, setBlockArmed] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [type, setType] = useState<'buy' | 'lend'>('buy');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    try {
      const [{ listing }, cfg] = await Promise.all([api.listing(id), api.config()]);
      setListing(listing);
      setBranches(cfg.branches);
    } catch (e) {
      setError(errorText(e));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const share = async () => {
    if (!listing) return;
    const price = listing.price === 0 ? 'free' : `₹${listing.price}`;
    const message = `${listing.title}${listing.author ? ` by ${listing.author}` : ''} — ${price}${
      listing.courseCode ? ` · ${listing.courseCode}` : ''
    }. On Rebound, the SNU Chennai book exchange.`;
    try {
      await Share.share({ message });
    } catch {
      // The browser may refuse the share dialog. Nothing is broken.
    }
  };

  // Two taps, because a block is easy to do by mistake.
  const blockOwner = async () => {
    if (!listing || blockBusy) return;
    if (!blockArmed) {
      setBlockArmed(true);
      return;
    }
    setBlockBusy(true);
    try {
      await api.blockUser(listing.owner.id);
      setBlocked(true);
      setBlockArmed(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBlockBusy(false);
    }
  };

  const sendRequest = async () => {
    if (!listing || sending) return;
    setSending(true);
    setSheetError(null);
    try {
      const { exchange } = await api.requestExchange({
        listingId: listing.id,
        type,
        note: note.trim() || undefined,
      });
      setSheet(false);
      setNote('');
      router.push({ pathname: '/exchange/[id]', params: { id: exchange.id } });
    } catch (e) {
      setSheetError(errorText(e));
    } finally {
      setSending(false);
    }
  };

  if (!listing) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: 'Listing' }} />
        <View style={styles.loading}>
          {error ? (
            <ErrorBanner message={error} onRetry={load} />
          ) : (
            <>
              <ActivityIndicator color={colors.gold} />
              <Text style={styles.loadingText}>Loading listing</Text>
            </>
          )}
        </View>
      </View>
    );
  }

  const isMine = user?.id === listing.owner.id;
  const branchNames = listing.branches
    .map((code) => branches.find((b) => b.code === code)?.label ?? code)
    .join(', ');
  const ownerBranchLabel = listing.owner.branch
    ? (branches.find((b) => b.code === listing.owner.branch)?.label ?? listing.owner.branch)
    : 'Student';
  const galleryWidth = width - spacing.lg * 2;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }}
      showsVerticalScrollIndicator={false}
    >
      <Stack.Screen options={{ title: listing.category === 'novel' ? 'Novel' : 'Listing' }} />

      <View style={styles.gallery}>
        {listing.photos.length > 0 ? (
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
            {listing.photos.map((url) => (
              <Image
                key={url}
                source={{ uri: url }}
                style={[styles.hero, { width: galleryWidth }]}
                contentFit="cover"
                transition={160}
              />
            ))}
          </ScrollView>
        ) : (
          <View style={[styles.hero, styles.heroEmpty, { width: galleryWidth }]}>
            <Text style={styles.heroLetter}>{listing.title.charAt(0).toUpperCase()}</Text>
          </View>
        )}
      </View>

      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>{listing.title}</Text>
          <View style={[styles.price, listing.price === 0 && styles.priceFree]}>
            <Text style={[styles.priceText, listing.price === 0 && styles.priceTextFree]}>
              {listing.price === 0 ? 'FREE' : `₹${listing.price}`}
            </Text>
          </View>
        </View>
        {listing.author ? <Text style={styles.author}>{listing.author}</Text> : null}

        <View style={styles.badges}>
          <Badge label={CONDITION_LABEL[listing.condition] ?? listing.condition} />
          <Badge label={MODE_LABEL[listing.mode] ?? listing.mode} />
          {listing.highlightDensity ? (
            <Badge label={HIGHLIGHT_LABEL[listing.highlightDensity] ?? ''} tone="amber" />
          ) : null}
        </View>

        {listing.description ? <Text style={styles.description}>{listing.description}</Text> : null}

        <View style={styles.card}>
          {listing.courseCode ? <Row label="Course" value={listing.courseCode} /> : null}
          {listing.edition ? <Row label="Edition" value={listing.edition} /> : null}
          {branchNames ? <Row label="Branches" value={branchNames} /> : null}
          {listing.semesters.length > 0 ? (
            <Row label="Semesters" value={listing.semesters.join(', ')} />
          ) : null}
          {listing.mode !== 'sell' && listing.lendDays ? (
            <Row label="Lend for" value={`${listing.lendDays} days`} />
          ) : null}
          {listing.mode !== 'sell' && listing.deposit ? (
            <Row label="Deposit" value={`₹${listing.deposit}`} />
          ) : null}
          <Row label="Listed" value={new Date(listing.createdAt * 1000).toLocaleDateString()} />
          {listing.viewCount > 0 ? (
            <Row
              label="Views"
              value={`${listing.viewCount} ${listing.viewCount === 1 ? 'student' : 'students'}`}
            />
          ) : null}
        </View>

        <View style={[styles.card, styles.ownerCard]}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{(listing.owner.name || 'S').charAt(0).toUpperCase()}</Text>
          </View>
          <View style={styles.ownerBody}>
            <Text style={styles.ownerName}>{listing.owner.name}</Text>
            <Text style={styles.ownerMeta}>
              {ownerBranchLabel}
              {listing.owner.semester ? ` · Semester ${listing.owner.semester}` : ''}
            </Text>
            <Text style={styles.ownerRating}>
              {listing.owner.ratingCount > 0
                ? `★ ${listing.owner.ratingAvg.toFixed(1)} from ${listing.owner.ratingCount} ratings`
                : 'New seller · no ratings yet'}
            </Text>
          </View>
        </View>

        {isMine ? (
          <View style={styles.actions}>
            <Button
              label="Manage this listing"
              onPress={() => router.push('/my-listings')}
              variant="secondary"
            />
            <Button
              label="See requests"
              onPress={() => router.push('/requests')}
              variant="ghost"
            />
          </View>
        ) : blocked ? (
          <View style={styles.blockedCard}>
            <Text style={styles.blockedTitle}>You blocked {listing.owner.name}</Text>
            <Text style={styles.note}>You will not see this student's listings again.</Text>
            <Button
              label="Undo block"
              variant="secondary"
              onPress={async () => {
                try {
                  await api.unblockUser(listing.owner.id);
                  setBlocked(false);
                } catch (e) {
                  setError(errorText(e));
                }
              }}
            />
          </View>
        ) : listing.status !== 'active' ? (
          <Text style={styles.note}>This listing is closed. It is not open for requests.</Text>
        ) : (
          <View style={styles.actions}>
            <Button
              label={listing.mode === 'lend' ? 'Ask to borrow' : 'Request this book'}
              onPress={() => {
                setType(listing.mode === 'lend' ? 'lend' : 'buy');
                setSheet(true);
              }}
            />
            <Text style={styles.note}>
              Meet on campus to check the book and pay in person. You both get a QR code for
              the handoff.
            </Text>
          </View>
        )}

        {!isMine && !blocked ? (
          <View style={styles.linksRow}>
            <PressableScale onPress={share} hitSlop={8}>
              <Text style={styles.linkText}>Share</Text>
            </PressableScale>
            <Text style={styles.linkDot}>·</Text>
            <PressableScale
              onPress={() => setReportTarget('listing')}
              hitSlop={8}
              disabled={reported}
            >
              <Text style={[styles.linkText, reported && styles.linkDone]}>
                {reported ? 'Reported' : 'Report listing'}
              </Text>
            </PressableScale>
            <Text style={styles.linkDot}>·</Text>
            <PressableScale onPress={blockOwner} hitSlop={8} disabled={blockBusy}>
              <Text style={styles.linkText}>Block this student</Text>
            </PressableScale>
            <Text style={styles.linkDot}>·</Text>
            <PressableScale
              onPress={() => setReportTarget('user')}
              hitSlop={8}
              disabled={reported}
            >
              <Text style={[styles.linkText, reported && styles.linkDone]}>Report student</Text>
            </PressableScale>
          </View>
        ) : null}

        {blockArmed ? (
          <View style={styles.confirmCard}>
            <Text style={styles.confirmText}>
              Block {listing.owner.name}? You will not see their listings or requests.
            </Text>
            <View style={styles.confirmRow}>
              <Button label="Yes, block" onPress={blockOwner} loading={blockBusy} />
              <Button label="No" variant="ghost" onPress={() => setBlockArmed(false)} />
            </View>
          </View>
        ) : null}

        {reported ? (
          <Text style={styles.reportedNote}>
            Thanks. A moderator will look at this. The student is not told.
          </Text>
        ) : null}
      </View>

      <ReportSheet
        visible={reportTarget !== null}
        targetType={reportTarget ?? 'listing'}
        targetId={reportTarget === 'user' ? listing.owner.id : listing.id}
        targetName={listing.owner.name}
        onClose={() => setReportTarget(null)}
        onDone={() => {
          setReportTarget(null);
          setReported(true);
        }}
      />

      <Modal
        visible={sheet}
        transparent
        animationType="slide"
        onRequestClose={() => setSheet(false)}
      >
        <View style={styles.sheetBackdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Request “{listing.title}”</Text>
            <Text style={styles.sheetBody}>
              The owner says yes or no. Money and the book change hands in person.
            </Text>

            {listing.mode === 'both' ? (
              <View style={styles.typeRow}>
                <PressableScale
                  onPress={() => setType('buy')}
                  style={[styles.typeOption, type === 'buy' && styles.typeOptionOn]}
                >
                  <Text style={[styles.typeText, type === 'buy' && styles.typeTextOn]}>Buy</Text>
                  <Text style={[styles.typeSub, type === 'buy' && styles.typeTextOn]}>₹{listing.price}</Text>
                </PressableScale>
                <PressableScale
                  onPress={() => setType('lend')}
                  style={[styles.typeOption, type === 'lend' && styles.typeOptionOn]}
                >
                  <Text style={[styles.typeText, type === 'lend' && styles.typeTextOn]}>Lend</Text>
                  <Text style={[styles.typeSub, type === 'lend' && styles.typeTextOn]}>
                    {listing.lendDays ? `${listing.lendDays} days` : 'Borrow'}
                  </Text>
                </PressableScale>
              </View>
            ) : (
              <View style={styles.sheetSummary}>
                <Text style={styles.sheetSummaryText}>
                  {type === 'buy'
                    ? listing.price === 0
                      ? 'Price: free'
                      : `Price: ₹${listing.price}`
                    : `Lend for ${listing.lendDays ?? 0} days${listing.deposit ? `, deposit ₹${listing.deposit}` : ''}`}
                </Text>
              </View>
            )}

            <TextInput
              style={styles.sheetInput}
              placeholder="Add a note, like a meetup time (optional)"
              placeholderTextColor={colors.textMuted}
              value={note}
              onChangeText={setNote}
              maxLength={300}
              multiline
            />

            {sheetError ? <Text style={styles.sheetError}>{sheetError}</Text> : null}

            <Button label="Send request" onPress={sendRequest} loading={sending} />
            <Button label="Cancel" variant="ghost" onPress={() => setSheet(false)} />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  loadingText: { color: colors.textMuted, fontSize: fontSize.small },
  gallery: { paddingTop: spacing.lg, paddingHorizontal: spacing.lg },
  hero: {
    height: 240,
    borderRadius: radius.lg,
    backgroundColor: colors.chipBg,
    marginRight: spacing.sm,
  },
  heroEmpty: {
    backgroundColor: colors.wine,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 0,
  },
  heroLetter: { color: colors.gold, fontSize: 72, fontWeight: '900' },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  titleRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  title: { flex: 1, fontSize: fontSize.title, fontWeight: '800', color: colors.text, lineHeight: 28 },
  price: {
    backgroundColor: colors.wine,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  priceFree: { backgroundColor: colors.gold },
  priceText: { color: colors.surface, fontSize: fontSize.heading - 2, fontWeight: '800' },
  priceTextFree: { color: colors.text },
  author: { fontSize: fontSize.body, color: colors.textMuted, marginTop: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.md },
  description: {
    fontSize: fontSize.body,
    color: colors.textSoft,
    lineHeight: 22,
    marginTop: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: spacing.lg,
    ...shadow.card,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: 5 },
  rowLabel: { fontSize: fontSize.small, color: colors.textMuted },
  rowValue: { fontSize: fontSize.small, color: colors.text, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  ownerCard: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.wine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.gold, fontWeight: '800', fontSize: fontSize.heading },
  ownerBody: { flex: 1, gap: 2 },
  ownerName: { fontSize: fontSize.body + 1, fontWeight: '700', color: colors.text },
  ownerMeta: { fontSize: fontSize.tiny + 1, color: colors.textMuted },
  ownerRating: { fontSize: fontSize.tiny + 1, color: colors.textSoft },
  actions: { marginTop: spacing.xl, gap: spacing.sm },
  linksRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  linkText: { fontSize: fontSize.small, color: colors.wine, fontWeight: '700' },
  linkDone: { color: colors.textMuted },
  linkDot: { color: colors.textMuted, fontSize: fontSize.small },
  blockedCard: {
    marginTop: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  blockedTitle: { fontSize: fontSize.body, fontWeight: '800', color: colors.text },
  confirmCard: {
    marginTop: spacing.md,
    backgroundColor: colors.goldSoft,
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  confirmText: { fontSize: fontSize.small, color: colors.text, lineHeight: 19 },
  confirmRow: { gap: spacing.sm },
  reportedNote: {
    fontSize: fontSize.small,
    color: colors.textMuted,
    marginTop: spacing.md,
    lineHeight: 19,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 20, 34, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.cream,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.xl,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  sheetTitle: { fontSize: fontSize.heading, fontWeight: '800', color: colors.text },
  sheetBody: { fontSize: fontSize.small, color: colors.textMuted, lineHeight: 19 },
  typeRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  typeOption: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: 2,
  },
  typeOptionOn: { backgroundColor: colors.wine, borderColor: colors.wine },
  typeText: { fontSize: fontSize.body, fontWeight: '800', color: colors.text },
  typeSub: { fontSize: fontSize.tiny + 1, color: colors.textMuted },
  typeTextOn: { color: colors.surface },
  sheetSummary: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  sheetSummaryText: { fontSize: fontSize.small, fontWeight: '700', color: colors.text },
  sheetInput: {
    marginTop: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    minHeight: 70,
    textAlignVertical: 'top',
    color: colors.text,
    fontSize: fontSize.body,
  },
  sheetError: { color: colors.danger, fontSize: fontSize.small },
  note: {
    fontSize: fontSize.small,
    color: colors.textMuted,
    lineHeight: 20,
    marginTop: spacing.xl,
  },
});
