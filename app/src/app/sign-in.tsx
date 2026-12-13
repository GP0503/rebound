import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/lib/auth';
import { api, errorText } from '@/lib/api';
import { colors, fontSize, radius, shadow, spacing } from '@/theme';
import { Button } from '@/components/button';
import { Field } from '@/components/field';

const enter = (delay = 0) =>
  Platform.OS === 'web' ? undefined : FadeInDown.delay(delay).duration(340);

export default function SignIn() {
  const { signIn } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [email, setEmail] = useState('');
  const [stage, setStage] = useState<'email' | 'otp'>('email');
  const [code, setCode] = useState('');
  const [devHint, setDevHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitEmail = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.requestOtp(email.trim().toLowerCase());
      setDevHint(res.devOtp ? `Dev mode — your code: ${res.devOtp}` : null);
      if (res.devOtp) setCode(res.devOtp);
      setStage('otp');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { token, user, needsProfile } = await api.verifyOtp(
        email.trim().toLowerCase(),
        code.trim()
      );
      await signIn(token, user);
      router.replace(needsProfile ? '/setup' : '/');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.xxl, paddingBottom: insets.bottom + spacing.xl },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View entering={enter(0)} style={styles.brand}>
          <Text style={styles.brandMark}>Rebound</Text>
          <Text style={styles.tagline}>Pass books to your juniors. Get notes from your seniors.</Text>
        </Animated.View>

        <Animated.View entering={enter(90)} style={styles.card}>
          <Text style={styles.title}>
            {stage === 'email' ? 'Sign in with college email' : 'Enter the code'}
          </Text>

          <Animated.View
            key={stage}
            entering={Platform.OS === 'web' ? undefined : FadeIn.duration(240)}
            style={styles.stage}
          >
            {stage === 'email' ? (
              <>
                <Field
                  placeholder="yourname@snuchennai.edu.in"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  value={email}
                  onChangeText={setEmail}
                  onSubmitEditing={submitEmail}
                  returnKeyType="go"
                  editable={!busy}
                />
                <Button
                  label="Send code"
                  onPress={submitEmail}
                  loading={busy}
                  disabled={!email.includes('@')}
                  style={styles.button}
                />
              </>
            ) : (
              <>
                <Text style={styles.subtitle}>
                  6-digit code sent to {email}. It works for 10 minutes.
                </Text>
                {devHint ? <Text style={styles.devHint}>{devHint}</Text> : null}
                <Field
                  placeholder="123456"
                  keyboardType="number-pad"
                  maxLength={6}
                  value={code}
                  onChangeText={setCode}
                  onSubmitEditing={submitCode}
                  returnKeyType="go"
                  autoFocus
                  editable={!busy}
                  style={styles.codeInput}
                />
                <Button
                  label="Verify code"
                  onPress={submitCode}
                  loading={busy}
                  disabled={code.length !== 6}
                  style={styles.button}
                />
                <Button
                  label="Use a different email"
                  onPress={() => {
                    setStage('email');
                    setCode('');
                    setError(null);
                  }}
                  variant="ghost"
                  style={styles.ghost}
                />
              </>
            )}
          </Animated.View>

          {error ? <Text style={styles.error}>{error}</Text> : null}
        </Animated.View>

        <Animated.Text entering={enter(180)} style={styles.footnote}>
          Only @snuchennai.edu.in emails can sign in.
        </Animated.Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.wine },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  brand: { marginBottom: spacing.xl },
  brandMark: {
    fontSize: fontSize.display,
    fontWeight: '900',
    color: colors.cream,
    letterSpacing: -0.5,
  },
  tagline: {
    fontSize: fontSize.small + 1,
    color: 'rgba(246,244,238,0.72)',
    marginTop: spacing.sm,
    lineHeight: 20,
    maxWidth: 300,
  },
  card: {
    backgroundColor: colors.cream,
    borderRadius: radius.xl,
    padding: spacing.xl,
    ...shadow.raised,
  },
  title: { fontSize: fontSize.heading + 1, fontWeight: '800', color: colors.text, marginBottom: spacing.lg },
  stage: { gap: spacing.md },
  subtitle: { fontSize: fontSize.small, color: colors.textSoft, lineHeight: 19 },
  devHint: {
    fontSize: fontSize.small,
    color: colors.text,
    backgroundColor: colors.goldSoft,
    borderRadius: radius.sm,
    padding: spacing.md,
    fontWeight: '600',
  },
  codeInput: {
    fontSize: 24,
    letterSpacing: 8,
    textAlign: 'center',
    fontWeight: '700',
  },
  button: { marginTop: spacing.xs },
  ghost: { marginTop: -spacing.sm },
  error: { color: colors.danger, marginTop: spacing.md, fontSize: fontSize.small },
  footnote: {
    color: 'rgba(246,244,238,0.55)',
    fontSize: fontSize.tiny + 1,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});
