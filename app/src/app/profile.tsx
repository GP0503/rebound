import { useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { api, errorText } from '@/lib/api';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { Button } from '@/components/button';
import { PressableScale } from '@/components/pressable-scale';

function confirm(title: string, message: string): Promise<boolean> {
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
      { text: 'Delete', style: 'destructive', onPress: () => resolve(true) },
    ]);
  });
}

export default function Profile() {
  const { user, signOut, signOutEverywhere } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [branches, setBranches] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    api
      .config()
      .then((c) => setBranches(Object.fromEntries(c.branches.map((b) => [b.code, b.label]))))
      .catch(() => {});
  }, []);

  if (!user) return null;

  const removeAccount = async () => {
    if (deleting) return;
    const yes = await confirm(
      'Delete your account?',
      'Your name, listings, photos and saved searches are removed. This cannot be undone.'
    );
    if (!yes) return;
    setDeleting(true);
    try {
      await api.deleteAccount();
      await signOut();
    } catch (e) {
      Alert.alert('Could not delete', errorText(e));
    } finally {
      setDeleting(false);
    }
  };

  const initial = (user.name ?? 'S').charAt(0).toUpperCase();
  const branchLabel = user.branch ? (branches[user.branch] ?? user.branch) : 'Branch not set';

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initial}</Text>
        </View>
        <Text style={styles.name}>{user.name ?? 'Student'}</Text>
        <Text style={styles.meta}>
          {branchLabel}
          {user.semester ? ` · Semester ${user.semester}` : ''}
        </Text>
        <Text style={styles.rating}>
          {user.ratingCount > 0
            ? `★ ${user.ratingAvg.toFixed(1)} from ${user.ratingCount} ratings`
            : 'New here · no ratings yet'}
        </Text>
        {user.lateReturns ? (
          <Text style={styles.late}>
            {user.lateReturns} late {user.lateReturns === 1 ? 'return' : 'returns'}
          </Text>
        ) : null}
      </View>

      <View style={styles.card}>
        <PressableScale onPress={() => router.push('/my-listings')} style={styles.link}>
          <Text style={styles.linkTitle}>My listings</Text>
          <Text style={styles.chevron}>›</Text>
        </PressableScale>
        <View style={styles.divider} />
        <PressableScale onPress={() => router.push('/requests')} style={styles.link}>
          <Text style={styles.linkTitle}>Requests</Text>
          <Text style={styles.chevron}>›</Text>
        </PressableScale>
        <View style={styles.divider} />
        <PressableScale onPress={() => router.push('/notifications')} style={styles.link}>
          <Text style={styles.linkTitle}>Alerts</Text>
          <Text style={styles.chevron}>›</Text>
        </PressableScale>
        <View style={styles.divider} />
        <PressableScale onPress={() => router.push('/banks')} style={styles.link}>
          <Text style={styles.linkTitle}>Course banks</Text>
          <Text style={styles.chevron}>›</Text>
        </PressableScale>
        <View style={styles.divider} />
        <PressableScale onPress={() => router.push('/wanted')} style={styles.link}>
          <Text style={styles.linkTitle}>Wanted board</Text>
          <Text style={styles.chevron}>›</Text>
        </PressableScale>
        <View style={styles.divider} />
        <PressableScale onPress={() => router.push('/record')} style={styles.link}>
          <Text style={styles.linkTitle}>Lending record</Text>
          <Text style={styles.chevron}>›</Text>
        </PressableScale>
        <View style={styles.divider} />
        <PressableScale onPress={() => router.push('/wishlists')} style={styles.link}>
          <Text style={styles.linkTitle}>Saved searches</Text>
          <Text style={styles.chevron}>›</Text>
        </PressableScale>
        <View style={styles.divider} />
        <PressableScale onPress={() => router.push('/setup?edit=1')} style={styles.link}>
          <Text style={styles.linkTitle}>Edit profile</Text>
          <Text style={styles.chevron}>›</Text>
        </PressableScale>
        <View style={styles.divider} />
        <PressableScale onPress={() => router.push('/safety')} style={styles.link}>
          <Text style={styles.linkTitle}>Blocked students</Text>
          <Text style={styles.chevron}>›</Text>
        </PressableScale>
      </View>

      <Button
        label="Sign out"
        onPress={signOut}
        variant="secondary"
        style={styles.signOut}
      />
      <Button
        label="Sign out on all devices"
        onPress={async () => {
          try {
            await signOutEverywhere();
          } catch {
            // Nothing to warn about: the current session still works.
          }
        }}
        variant="ghost"
      />
      <Text style={styles.signOutHint}>
        Use this if you signed in on a friend's phone. Other phones must sign in again.
      </Text>
      <Button
        label="Delete my account"
        onPress={removeAccount}
        variant="ghost"
        loading={deleting}
      />
      <Text style={styles.signOutHint}>
        This removes your name, listings and photos for good.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  content: { padding: spacing.xl, paddingTop: spacing.xl },
  header: { alignItems: 'center', gap: 4, marginBottom: spacing.xl },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.wine,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  avatarText: { color: colors.gold, fontSize: 30, fontWeight: '900' },
  name: { fontSize: fontSize.title, fontWeight: '800', color: colors.text },
  meta: { fontSize: fontSize.small, color: colors.textMuted },
  rating: { fontSize: fontSize.tiny + 1, color: colors.textSoft, marginTop: 2 },
  late: { fontSize: fontSize.tiny + 1, color: colors.danger, marginTop: 2, fontWeight: '700' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow.card,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  linkTitle: { fontSize: fontSize.body, fontWeight: '600', color: colors.text },
  chevron: { fontSize: fontSize.title, color: colors.textMuted, lineHeight: 24 },
  divider: { height: 1, backgroundColor: colors.border, marginHorizontal: spacing.lg },
  signOut: { marginTop: spacing.xl },
  signOutHint: {
    fontSize: fontSize.tiny + 1,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 17,
    marginTop: spacing.sm,
  },
});
