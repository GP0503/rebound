import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { api, errorText, type Exchange } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { Button } from '@/components/button';
import { ErrorBanner } from '@/components/error-banner';
import { PressableScale } from '@/components/pressable-scale';
import { StatusPill } from '@/components/status-pill';
import { Skeleton } from '@/components/skeleton';

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

function Stars({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <View style={styles.stars}>
      {[1, 2, 3, 4, 5].map((n) => (
        <PressableScale key={n} onPress={() => onChange(n)} hitSlop={6} haptic>
          <Text style={[styles.star, n <= value && styles.starOn]}>★</Text>
        </PressableScale>
      ))}
    </View>
  );
}

export default function ExchangeDetail() {
  const { id, done } = useLocalSearchParams<{ id: string; done?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const [exchange, setExchange] = useState<Exchange | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [rated, setRated] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setError(null);
    try {
      const { exchange } = await api.exchange(id);
      setExchange(exchange);
    } catch (e) {
      setError(errorText(e));
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      if (user) load();
      // The done flag changes after a handoff, so fetch again for fresh status.
    }, [load, user, done])
  );

  // One tick a second keeps the QR countdown honest.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  if (!exchange) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ title: 'Request' }} />
        <View style={styles.loading}>
          {error ? (
            <ErrorBanner message={error} onRetry={load} />
          ) : (
            <>
              <ActivityIndicator color={colors.gold} />
              <Skeleton width={200} height={16} />
            </>
          )}
        </View>
      </View>
    );
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const secondsLeft = exchange.qrExpiresAt ? exchange.qrExpiresAt - nowSec : 0;
  const isOwner = exchange.role === 'owner';
  const isSale = exchange.type === 'buy';
  void tick;

  const run = async (key: string, action: () => Promise<unknown>, after?: () => void) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      await action();
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (after) after();
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const submitRating = async () => {
    if (stars < 1) {
      setError('Pick 1 to 5 stars.');
      return;
    }
    await run(
      'rate',
      () => api.rateExchange(exchange.id, stars, comment.trim() || undefined),
      () => setRated(true)
    );
  };

  const headline = (() => {
    switch (exchange.status) {
      case 'requested':
        return isOwner ? 'A student wants this' : 'Waiting for the owner';
      case 'accepted':
        return isOwner ? 'Scan the QR code to close it' : 'Show this QR code at the meetup';
      case 'completed':
        return isSale ? 'Handoff done' : 'Book handed over';
      case 'returned':
        return 'Book came back';
      case 'declined':
        return 'The owner said no';
      case 'cancelled':
        return 'Request cancelled';
      case 'expired':
        return 'Nobody answered in time';
      default:
        return exchange.status;
    }
  })();

  const closed = exchange.status === 'completed' || exchange.status === 'returned';
  const showRating = closed && exchange.myRating === null && !rated;
  const daysLate =
    exchange.lateReturn && exchange.dueAt && exchange.returnedAt
      ? Math.floor((exchange.returnedAt - exchange.dueAt) / 86400)
      : 0;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
      showsVerticalScrollIndicator={false}
    >
      <Stack.Screen options={{ title: isSale ? 'Buy request' : 'Lend request' }} />

      {done === '1' ? (
        <View style={styles.doneBanner}>
          <Text style={styles.doneText}>Code accepted. The exchange is complete.</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <View style={styles.listingRow}>
          {exchange.listing.photos[0] ? (
            <Image source={{ uri: exchange.listing.photos[0] }} style={styles.thumb} contentFit="cover" />
          ) : (
            <View style={[styles.thumb, styles.thumbEmpty]}>
              <Text style={styles.thumbLetter}>
                {exchange.listing.title.charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          <View style={styles.listingBody}>
            <Text style={styles.listingTitle} numberOfLines={2}>
              {exchange.listing.title}
            </Text>
            <Text style={styles.listingMeta}>
              {isSale
                ? exchange.listing.price === 0
                  ? 'Free'
                  : `₹${exchange.listing.price}`
                : 'Lend'}
              {' · '}
              {isOwner ? 'from' : 'to'} {exchange.partner.name}
            </Text>
            <View style={styles.pillRow}>
              <StatusPill status={exchange.status} />
            </View>
          </View>
        </View>

        <View style={styles.divider} />

        <Row label="Type" value={isSale ? 'Buy' : 'Lend'} />
        {exchange.depositAmount ? <Row label="Deposit" value={`₹${exchange.depositAmount}`} /> : null}
        {exchange.dueAt ? (
          <Row label="Return by" value={new Date(exchange.dueAt * 1000).toLocaleDateString()} />
        ) : null}
        {exchange.returnedAt ? (
          <Row label="Returned" value={new Date(exchange.returnedAt * 1000).toLocaleDateString()} />
        ) : null}
        <Row label="Asked" value={new Date(exchange.createdAt * 1000).toLocaleDateString()} />
        {exchange.note ? <Row label="Note" value={exchange.note} /> : null}
        {exchange.depositAmount ? (
          <Text style={styles.depositNote}>
            Pay the ₹{exchange.depositAmount} deposit in person. The app only records the amount.
          </Text>
        ) : null}
      </View>

      {error ? (
        <View style={styles.banner}>
          <ErrorBanner message={error} />
        </View>
      ) : null}

      <Text style={styles.headline}>{headline}</Text>

      {exchange.status === 'accepted' && !isOwner && exchange.qrToken ? (
        <View style={styles.qrCard}>
          <QRCode value={exchange.qrToken} size={210} backgroundColor="#FFFFFF" color={colors.wine} />
          {exchange.handoffCode ? (
            <>
              <Text style={styles.qrOr}>Or type this code</Text>
              <Text style={styles.qrCode} selectable>
                {exchange.handoffCode}
              </Text>
            </>
          ) : null}
          <Text style={styles.qrTime}>Code valid for {clock(Math.max(0, secondsLeft))}</Text>
          <Text style={styles.qrHint}>
            {isOwner
              ? 'Let the other student scan it.'
              : 'The other student scans this, or types the code, at the meetup.'}
          </Text>
        </View>
      ) : null}

      {exchange.status === 'accepted' && !isOwner && !exchange.qrToken ? (
        <View style={styles.card}>
          <Text style={styles.qrHint}>Your code expired. Make a new one.</Text>
          <Button
            label="Show a new code"
            onPress={() => run('refresh', () => api.refreshExchange(exchange.id))}
            loading={busy === 'refresh'}
            style={styles.stack}
          />
        </View>
      ) : null}

      <View style={styles.actions}>
        {isOwner && exchange.status === 'requested' ? (
          <>
            <Button
              label="Accept"
              onPress={() => run('accept', () => api.acceptExchange(exchange.id))}
              loading={busy === 'accept'}
            />
            <Button
              label="Decline"
              variant="secondary"
              onPress={() => run('decline', () => api.declineExchange(exchange.id))}
              loading={busy === 'decline'}
            />
          </>
        ) : null}

        {isOwner && exchange.status === 'accepted' ? (
          <Button
            label="Scan the student's code"
            onPress={() =>
              router.push({ pathname: '/exchange/scan', params: { id: exchange.id } })
            }
          />
        ) : null}

        {!isOwner && (exchange.status === 'requested' || exchange.status === 'accepted') ? (
          <Button
            label="Cancel request"
            variant="secondary"
            onPress={() => run('cancel', () => api.cancelExchange(exchange.id), () => router.back())}
            loading={busy === 'cancel'}
          />
        ) : null}

        {!isSale && !isOwner && exchange.status === 'completed' && exchange.returnMarkedAt ? (
          <Text style={styles.qrHint}>
            You marked it returned. Waiting for {exchange.partner.name} to confirm.
          </Text>
        ) : null}

        {!isSale && !isOwner && exchange.status === 'completed' && !exchange.returnMarkedAt ? (
          <Button
            label="I returned it"
            onPress={() => run('mark', () => api.markReturned(exchange.id))}
            loading={busy === 'mark'}
          />
        ) : null}

        {!isSale && isOwner && exchange.status === 'completed' ? (
          <Button
            label="The book is back"
            onPress={() => run('return', () => api.confirmReturn(exchange.id))}
            loading={busy === 'return'}
          />
        ) : null}

        {/* Only the lender sees this. It puts the returned book back in the feed. */}
        {!isSale && isOwner && exchange.status === 'returned' && exchange.listing.status !== 'active' ? (
          <>
            <Text style={styles.qrHint}>The book is back with you. Lend it again?</Text>
            <Button
              label="List it again"
              onPress={() => run('relist', () => api.relistExchange(exchange.id))}
              loading={busy === 'relist'}
            />
          </>
        ) : null}

        {!isSale && isOwner && exchange.status === 'returned' && exchange.listing.status === 'active' ? (
          <Text style={styles.live}>Your listing is live again.</Text>
        ) : null}
      </View>

      {showRating ? (
        <View style={styles.card}>
          <Text style={styles.rateTitle}>How was {exchange.partner.name}?</Text>
          {exchange.lateReturn ? (
            <Text style={styles.late}>
              This book came back {daysLate} {daysLate === 1 ? 'day' : 'days'} late.
            </Text>
          ) : null}
          <Text style={styles.qrHint}>Honest ratings keep the campus safe.</Text>
          <Stars value={stars} onChange={setStars} />
          <TextInput
            style={styles.comment}
            placeholder="Add a short note (optional)"
            placeholderTextColor={colors.textMuted}
            value={comment}
            onChangeText={setComment}
            maxLength={300}
            multiline
          />
          <Button
            label="Send rating"
            onPress={submitRating}
            loading={busy === 'rate'}
            style={styles.stack}
          />
        </View>
      ) : null}

      {(exchange.myRating !== null || rated) && closed ? (
        <Text style={styles.thanks}>You rated this exchange. Thank you.</Text>
      ) : null}

      <PressableScale
        onPress={() => router.push({ pathname: '/listing/[id]', params: { id: exchange.listing.id } })}
        style={styles.link}
      >
        <Text style={styles.linkText}>Open the listing</Text>
        <Text style={styles.chevron}>›</Text>
      </PressableScale>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  content: { padding: spacing.lg },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  doneBanner: {
    backgroundColor: colors.successSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  doneText: { color: colors.success, fontSize: fontSize.small, fontWeight: '700' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    ...shadow.card,
  },
  listingRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  thumb: { width: 58, height: 78, borderRadius: radius.sm, backgroundColor: colors.chipBg },
  thumbEmpty: { backgroundColor: colors.wine, alignItems: 'center', justifyContent: 'center' },
  thumbLetter: { color: colors.gold, fontSize: fontSize.title, fontWeight: '900' },
  listingBody: { flex: 1, gap: 3 },
  listingTitle: { fontSize: fontSize.body + 1, fontWeight: '800', color: colors.text, lineHeight: 21 },
  listingMeta: { fontSize: fontSize.tiny + 1, color: colors.textMuted },
  pillRow: { flexDirection: 'row', marginTop: 4 },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.md },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: 4 },
  rowLabel: { fontSize: fontSize.small, color: colors.textMuted },
  rowValue: { fontSize: fontSize.small, color: colors.text, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  banner: { marginTop: spacing.md },
  headline: {
    fontSize: fontSize.heading,
    fontWeight: '800',
    color: colors.text,
    marginTop: spacing.xl,
    marginBottom: spacing.md,
  },
  qrCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
    ...shadow.card,
  },
  qrTime: { fontSize: fontSize.small, fontWeight: '800', color: colors.text },
  qrOr: { fontSize: fontSize.tiny + 1, color: colors.textMuted, marginTop: spacing.sm },
  qrCode: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.wine,
    letterSpacing: 8,
    paddingLeft: 8,
  },
  qrHint: { fontSize: fontSize.tiny + 1, color: colors.textMuted, textAlign: 'center' },
  depositNote: {
    fontSize: fontSize.tiny + 1,
    color: colors.textMuted,
    marginTop: spacing.sm,
    lineHeight: 16,
  },
  late: { fontSize: fontSize.tiny + 1, color: colors.danger, fontWeight: '700', marginTop: 4 },
  actions: { marginTop: spacing.lg, gap: spacing.sm },
  stack: { marginTop: spacing.md },
  rateTitle: { fontSize: fontSize.body + 1, fontWeight: '800', color: colors.text, marginBottom: 4 },
  stars: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md },
  star: { fontSize: 34, color: colors.borderStrong },
  starOn: { color: colors.gold },
  comment: {
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    minHeight: 66,
    textAlignVertical: 'top',
    color: colors.text,
    fontSize: fontSize.body,
  },
  thanks: { fontSize: fontSize.small, color: colors.success, marginTop: spacing.lg, fontWeight: '700' },
  live: { fontSize: fontSize.small, color: colors.success, fontWeight: '700', textAlign: 'center' },
  link: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.lg,
    marginTop: spacing.sm,
  },
  linkText: { fontSize: fontSize.body, fontWeight: '600', color: colors.textSoft },
  chevron: { fontSize: fontSize.title, color: colors.textMuted, lineHeight: 24 },
});
