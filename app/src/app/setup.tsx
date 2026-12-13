import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { api, errorText, type Branch } from '@/lib/api';
import { colors, fontSize, radius, spacing } from '@/theme';
import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { Field } from '@/components/field';
import { Skeleton } from '@/components/skeleton';

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

const enter = (delay = 0) =>
  Platform.OS === 'web' ? undefined : FadeInDown.delay(delay).duration(320);

export default function Setup() {
  const { user, refresh, signOut } = useAuth();
  const router = useRouter();
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const isEdit = edit === '1';
  const insets = useSafeAreaInsets();

  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [name, setName] = useState(user?.name ?? '');
  const [branch, setBranch] = useState<string | null>(user?.branch ?? null);
  const [semester, setSemester] = useState<number | null>(user?.semester ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The user may load after this screen mounts (direct link or reload),
  // so fill the form once the profile is known.
  useEffect(() => {
    if (!user) return;
    setName((v) => v || (user.name ?? ''));
    setBranch((v) => v ?? user.branch);
    setSemester((v) => v ?? user.semester);
  }, [user]);

  useEffect(() => {
    api
      .config()
      .then((c) => setBranches(c.branches))
      .catch(() => {
        setBranches([]);
        setError('Could not load branches. Check your connection and try again.');
      });
  }, []);

  const save = async () => {
    if (!branch || !semester || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateProfile({ name: name.trim(), branch, semester });
      await refresh();
      if (isEdit) {
        if (router.canGoBack()) router.back();
        else router.replace('/profile');
      } else {
        router.replace('/');
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const valid = name.trim().length >= 2 && branch !== null && semester !== null;

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xxl },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View entering={enter(0)}>
          <Text style={styles.title}>{isEdit ? 'Edit profile' : 'Your profile'}</Text>
          <Text style={styles.sub}>
            This helps us show the right books. Juniors see your name and branch.
          </Text>
        </Animated.View>

        <Animated.View entering={enter(60)} style={styles.section}>
          <Field
            label="Name"
            placeholder="How juniors should see you"
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            returnKeyType="done"
            maxLength={50}
          />
        </Animated.View>

        <Animated.View entering={enter(110)} style={styles.section}>
          <Text style={styles.label}>Branch</Text>
          {branches === null ? (
            <View style={styles.chipsRow}>
              <Skeleton width={110} height={34} radius={radius.pill} />
              <Skeleton width={96} height={34} radius={radius.pill} />
              <Skeleton width={128} height={34} radius={radius.pill} />
            </View>
          ) : (
            <View style={styles.chipsRow}>
              {branches.map((b) => (
                <Chip
                  key={b.code}
                  label={b.label}
                  active={branch === b.code}
                  onPress={() => setBranch(b.code)}
                />
              ))}
            </View>
          )}
        </Animated.View>

        <Animated.View entering={enter(160)} style={styles.section}>
          <Text style={styles.label}>Current semester</Text>
          <View style={styles.chipsRow}>
            {SEMESTERS.map((s) => (
              <Chip
                key={s}
                label={String(s)}
                active={semester === s}
                onPress={() => setSemester(s)}
                compact
              />
            ))}
          </View>
        </Animated.View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Animated.View entering={enter(210)} style={styles.footer}>
          <Button
            label={isEdit ? 'Save changes' : 'Save and continue'}
            onPress={save}
            loading={busy}
            disabled={!valid}
          />
          {isEdit ? null : <Button label="Sign out" onPress={signOut} variant="ghost" />}
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  content: { paddingHorizontal: spacing.xl, flexGrow: 1 },
  title: { fontSize: fontSize.title, fontWeight: '800', color: colors.text },
  sub: {
    fontSize: fontSize.small + 1,
    color: colors.textMuted,
    lineHeight: 20,
    marginTop: spacing.sm,
  },
  section: { marginTop: spacing.xl - 2 },
  label: { fontSize: fontSize.small, fontWeight: '700', color: colors.text, marginBottom: spacing.md - 2 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  error: { color: colors.danger, marginTop: spacing.lg, fontSize: fontSize.small },
  footer: { marginTop: spacing.xxl, gap: spacing.sm },
});
