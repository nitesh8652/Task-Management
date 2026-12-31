import { Figtree_400Regular } from '@expo-google-fonts/figtree/400Regular';
import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium';
import { Figtree_600SemiBold } from '@expo-google-fonts/figtree/600SemiBold';
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import { Slot, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Login } from '../components/Login';
import { Menu } from '../components/Menu';
import { ErrorMessage } from '../components/ui';
import { registerPhone } from '../lib/push';
import { queryClient, reloadAll, useLoad } from '../lib/query';
import { SessionProvider, useSession } from '../lib/session';
import { loadTheme, useColors, useIsDark } from '../lib/theme';

SplashScreen.preventAutoHideAsync();
const INBOX_CHECK_MS = 30_000;

function SignedIn({ token }: { token: string }) {
  const c = useColors();
  const router = useRouter();
  const { data } = useLoad<{ unread: number }>('/inbox/unread', INBOX_CHECK_MS);
  const tapped = Notifications.useLastNotificationResponse();

  useEffect(() => { registerPhone(); }, [token]); // again after a new password, which ends the old registration
  useEffect(() => {
    const listener = Notifications.addNotificationReceivedListener(() => { reloadAll(); });
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (!tapped) return;
    router.navigate(tapped.notification.request.content.data?.path === '/inbox' ? '/inbox' : '/');
    Notifications.clearLastNotificationResponse();
    reloadAll();
  }, [tapped, router]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.surface }}>
      <Menu unread={data?.unread ?? 0} />
      <View style={{ flex: 1, backgroundColor: c.canvas }}><Slot /></View>
    </SafeAreaView>
  );
}

function Root() {
  const c = useColors();
  const dark = useIsDark();
  const { user, token, error, retry } = useSession();
  const [fontsLoaded, fontError] = useFonts({ Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold });
  const [themeLoaded, setThemeLoaded] = useState(false);
  useEffect(() => { loadTheme().finally(() => setThemeLoaded(true)); }, []);

  const ready = (fontsLoaded || fontError) && themeLoaded && (user !== undefined || error);
  useEffect(() => { if (ready) SplashScreen.hideAsync(); }, [ready]);
  if (!ready) return <View style={{ flex: 1, backgroundColor: c.canvas }} />;
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {error ? (
        <View style={{ flex: 1, justifyContent: 'center', padding: 16, backgroundColor: c.canvas }}><ErrorMessage onRetry={retry}>{error}</ErrorMessage></View>
      ) : user && token ? <SignedIn key={user.id} token={token} /> : <Login />}
    </>
  );
}

export default function Layout() {
  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider><SessionProvider><Root /></SessionProvider></SafeAreaProvider>
    </QueryClientProvider>
  );
}
