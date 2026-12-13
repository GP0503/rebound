import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Image } from 'expo-image';
import { Badge } from './badge';
import { PressableScale } from './pressable-scale';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import type { Listing } from '@/lib/api';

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

function entering(index: number) {
  if (Platform.OS === 'web') return undefined;
  return FadeInDown.delay(Math.min(index, 8) * 45)
    .springify()
    .damping(18);
}

export function ListingCard({
  listing,
  index,
  onPress,
}: {
  listing: Listing;
  index: number;
  onPress?: () => void;
}) {
  const photo = listing.photos[0];
  const priceLabel = listing.price === 0 ? 'FREE' : `₹${listing.price}`;

  return (
    <Animated.View entering={entering(index)}>
      <PressableScale onPress={onPress} style={styles.card}>
      <View style={styles.row}>
        <View style={styles.thumb}>
          {photo ? (
            <Image
              source={{ uri: photo }}
              style={styles.thumbImage}
              contentFit="cover"
              transition={180}
            />
          ) : (
            <Text style={styles.thumbLetter}>{listing.title.charAt(0).toUpperCase()}</Text>
          )}
        </View>

        <View style={styles.body}>
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={2}>
              {listing.title}
            </Text>
            <View style={[styles.price, listing.price === 0 && styles.priceFree]}>
              <Text style={[styles.priceText, listing.price === 0 && styles.priceTextFree]}>
                {priceLabel}
              </Text>
            </View>
          </View>

          {listing.author ? (
            <Text style={styles.author} numberOfLines={1}>
              {listing.author}
              {listing.edition ? ` · ${listing.edition}` : ''}
            </Text>
          ) : null}

          <View style={styles.badges}>
            <Badge label={CONDITION_LABEL[listing.condition] ?? listing.condition} />
            {listing.highlightDensity ? (
              <Badge label={HIGHLIGHT_LABEL[listing.highlightDensity] ?? ''} tone="amber" />
            ) : null}
            <Badge label={MODE_LABEL[listing.mode] ?? listing.mode} />
          </View>

          <Text style={styles.owner} numberOfLines={1}>
            {listing.owner.name} · ★{' '}
            {listing.owner.ratingCount > 0 ? listing.owner.ratingAvg.toFixed(1) : 'new'}
          </Text>
        </View>
        </View>
      </PressableScale>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  row: { flexDirection: 'row', gap: spacing.md },
  thumb: {
    width: 62,
    height: 86,
    borderRadius: radius.sm,
    backgroundColor: colors.wine,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImage: { width: '100%', height: '100%' },
  thumbLetter: { color: colors.gold, fontSize: 26, fontWeight: '900' },
  body: { flex: 1, gap: 3 },
  titleRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  title: { flex: 1, fontSize: fontSize.body + 1, fontWeight: '700', color: colors.text, lineHeight: 20 },
  author: { fontSize: fontSize.small, color: colors.textMuted },
  price: {
    backgroundColor: colors.wine,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  priceFree: { backgroundColor: colors.gold },
  priceText: { color: colors.surface, fontSize: fontSize.small, fontWeight: '800' },
  priceTextFree: { color: colors.text },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: spacing.xs + 1 },
  owner: { fontSize: fontSize.tiny + 1, color: colors.textMuted, marginTop: spacing.xs },
});
