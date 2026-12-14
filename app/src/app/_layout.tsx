import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View, useColorScheme } from 'react-native';
import { AuthProvider, useAuth } from '@/lib/auth';
import { colors } from '@/theme';

function RootStack() {
  const colorScheme = useColorScheme();
  const { loading } = useAuth();

  // Wait for the saved session before any screen calls the API.
  if (loading) return <View style={{ flex: 1, backgroundColor: colors.wine }} />;

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.wine },
          headerTintColor: colors.surface,
          headerTitleStyle: { fontWeight: '700' },
          headerShadowVisible: false,
          headerBackTitle: 'Back',
          contentStyle: { backgroundColor: colors.cream },
          animation: 'slide_from_right',
          animationDuration: 220,
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Rebound' }} />
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="setup" options={{ headerShown: false }} />
        <Stack.Screen name="profile" options={{ title: 'You' }} />
        <Stack.Screen name="my-listings" options={{ title: 'My listings' }} />
        <Stack.Screen name="listing/new" options={{ title: 'List something' }} />
        <Stack.Screen name="listing/[id]" options={{ title: 'Listing' }} />
        <Stack.Screen name="requests" options={{ title: 'Requests' }} />
        <Stack.Screen name="notifications" options={{ title: 'Alerts' }} />
        <Stack.Screen name="wishlists" options={{ title: 'Saved searches' }} />
        <Stack.Screen name="wanted" options={{ title: 'Wanted board' }} />
        <Stack.Screen name="record" options={{ title: 'Lending record' }} />
        <Stack.Screen name="banks" options={{ title: 'Course banks' }} />
        <Stack.Screen name="bank/[id]" options={{ title: 'Course bank' }} />
        <Stack.Screen name="safety" options={{ title: 'Blocked students' }} />
        <Stack.Screen name="exchange/[id]" options={{ title: 'Request' }} />
        <Stack.Screen name="exchange/scan" options={{ title: 'Scan code' }} />
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootStack />
    </AuthProvider>
  );
}
