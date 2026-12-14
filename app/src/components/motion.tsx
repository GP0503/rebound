import { useEffect } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { colors, radius } from '@/theme';

// A card or row that slides up when it appears. The delay grows with the row
// number, so a list arrives in a wave and not all at once. The browser keeps a
// plain view: it has no native driver for these animations.
export function Reveal({
  children,
  index = 0,
  style,
}: {
  children: React.ReactNode;
  index?: number;
  style?: StyleProp<ViewStyle>;
}) {
  if (Platform.OS === 'web') return <View style={style}>{children}</View>;
  return (
    <Animated.View
      entering={FadeInDown.delay(Math.min(index, 8) * 55).springify().damping(19)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

// A thin bar that fills from zero to a share of its width. Used for the on-time
// rate, so the number has something to move with.
export function MeterBar({
  value,
  tone = 'gold',
  height = 8,
}: {
  value: number;
  tone?: 'gold' | 'cream' | 'danger';
  height?: number;
}) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withDelay(180, withTiming(Math.max(0, Math.min(1, value)), {
      duration: 780,
      easing: Easing.out(Easing.cubic),
    }));
  }, [progress, value]);

  const animated = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  return (
    <View
      style={[
        styles.track,
        { height, borderRadius: height / 2 },
        tone === 'cream' && styles.trackCream,
      ]}
    >
      <Animated.View
        style={[
          styles.fill,
          { borderRadius: height / 2 },
          tone === 'gold' && styles.fillGold,
          tone === 'cream' && styles.fillCream,
          tone === 'danger' && styles.fillDanger,
          animated,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    backgroundColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
    borderRadius: radius.pill,
  },
  trackCream: { backgroundColor: colors.chipBg },
  fill: { height: '100%' },
  fillGold: { backgroundColor: colors.gold },
  fillCream: { backgroundColor: colors.surface },
  fillDanger: { backgroundColor: colors.danger },
});
