import { useCallback, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, errorText } from '@/lib/api';
import { colors, fontSize, radius, spacing } from '@/theme';
import { Button } from '@/components/button';
import { ErrorBanner } from '@/components/error-banner';

export default function ScanCode() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);

  const submit = useCallback(
    async (token: string) => {
      if (!id || busy) return;
      setBusy(true);
      setError(null);
      try {
        await api.completeExchange(id, token.trim());
        if (Platform.OS !== 'web') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
        // Go back to the request screen itself, not a second copy of it. A copy
        // would keep the old "scan the code" state and show it on back.
        const target = { pathname: '/exchange/[id]' as const, params: { id: id!, done: '1' } };
        if (router.canGoBack()) router.dismissTo(target);
        else router.replace(target);
      } catch (e) {
        locked.current = false;
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [busy, id, router]
  );

  const onScanned = ({ data }: { data: string }) => {
    if (locked.current) return;
    locked.current = true;
    submit(data);
  };

  const cameraReady = Platform.OS !== 'web' && permission?.granted;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <Stack.Screen options={{ title: 'Scan code' }} />

      {Platform.OS !== 'web' ? (
        cameraReady ? (
          <View style={styles.cameraWrap}>
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={busy ? undefined : onScanned}
            />
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.title}>Camera needed</Text>
            <Text style={styles.body}>
              Allow the camera to scan the other student's QR code.
            </Text>
            <Button label="Allow camera" onPress={() => requestPermission()} style={styles.stack} />
          </View>
        )
      ) : null}

      <View style={styles.card}>
        <Text style={styles.title}>Or type the code</Text>
        <Text style={styles.body}>
          The other student can read the 6 letters and digits under their QR image.
        </Text>
        <TextInput
          style={styles.input}
          placeholder="Type the code"
          placeholderTextColor={colors.textMuted}
          value={code}
          onChangeText={(v) => setCode(v.toUpperCase())}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={10}
        />
        <Button
          label="Confirm handoff"
          onPress={() => submit(code)}
          loading={busy}
          disabled={code.trim().length === 0}
          style={styles.stack}
        />
      </View>

      {error ? <ErrorBanner message={error} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  content: { padding: spacing.lg, gap: spacing.lg },
  cameraWrap: {
    height: 320,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.wine,
  },
  camera: { flex: 1 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  title: { fontSize: fontSize.body + 1, fontWeight: '800', color: colors.text },
  body: { fontSize: fontSize.small, color: colors.textMuted, marginTop: 4, lineHeight: 19 },
  input: {
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md - 3,
    fontSize: fontSize.body,
    color: colors.text,
  },
  stack: { marginTop: spacing.md },
});
