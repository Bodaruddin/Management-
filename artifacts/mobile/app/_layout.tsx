import React, { useEffect, useRef } from 'react';
import '@/utils/teacherAutoCheckout';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppState, Platform, View } from 'react-native';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AuthProvider } from '@/context/AuthContext';
import { AppProvider } from '@/context/AppContext';
import { DbSetupProvider } from '@/context/DbSetupContext';
import { getApiBase } from '@/constants/api';
import { useAuth } from '@/context/AuthContext';
import { setBaseUrl } from '@workspace/api-client-react';
import { useRegisterTeacherNotificationDevice } from '@workspace/api-client-react';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { router, Stack } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import {
  configureAndroidNotificationChannel,
  getExpoPushToken,
  isAndroidExpoGo,
  requestPushPermission,
  showLocalPopupNotification,
  syncTeacherScheduledNotifications,
} from '@/utils/pushNotifications';

SplashScreen.preventAutoHideAsync();

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2 * 60_000,
      gcTime: 15 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
const ALERTED_NOTIFICATIONS_KEY = '@alerted_notification_ids_v1';

function RootLayoutNav() {
  const { user, authenticatedFetch } = useAuth();
  const registerDeviceMutation = useRegisterTeacherNotificationDevice();
  const registerDeviceRef = useRef(registerDeviceMutation.mutateAsync);
  const authenticatedFetchRef = useRef(authenticatedFetch);
  const isRegisteringDevice = useRef(false);
  const lastRegisteredTokenRef = useRef<string | null>(null);
  registerDeviceRef.current = registerDeviceMutation.mutateAsync;
  authenticatedFetchRef.current = authenticatedFetch;

  useEffect(() => {
    setBaseUrl(getApiBase() || null);
    if (Platform.OS === 'web') return;

    // Immediately configure Android notification channels on app startup
    void configureAndroidNotificationChannel();

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response?.notification?.request?.content?.data as Record<string, unknown> | undefined;
      if (data?.screen === 'admin-payment-gateway') {
        router.push('/admin-payment-gateway' as any);
      } else if (data?.screen === 'student-notices') {
        router.push('/student/notices' as any);
      } else {
        router.push('/notifications' as any);
      }
    });

    return () => subscription.remove();
  }, []);

  // Proactively check for new unread notifications and trigger mobile popup alert (teachers & admins)
  useEffect(() => {
    if (Platform.OS === 'web' || !user || (user.role !== 'teacher' && user.role !== 'admin')) return;

    let isPolling = false;
    const checkInboxAndAlert = async () => {
      if (isPolling) return;
      isPolling = true;
      try {
        const apiBase = getApiBase();
        if (!apiBase) return;
        const authData = await AsyncStorage.getItem('@school_auth_session_token');
        if (!authData) return;

        if (user.role === 'admin') {
          const res = await fetch(`${apiBase}/api/notifications/admin/alerts`, {
            headers: { Authorization: `Bearer ${authData}` },
          });
          if (!res.ok) return;

          const data = await res.json() as {
            alerts?: Array<{ id: string; title: string; body: string; read?: boolean; paymentId?: string | null; screen?: string }>;
          };
          const items = Array.isArray(data.alerts) ? data.alerts : [];
          const unreadItems = items.filter((n) => !n.read);

          await Notifications.setBadgeCountAsync(unreadItems.length).catch(() => undefined);

          const rawAlerted = await AsyncStorage.getItem(ALERTED_NOTIFICATIONS_KEY);
          const alertedIds = new Set<string>(rawAlerted ? JSON.parse(rawAlerted) : []);
          let updated = false;

          for (const item of unreadItems) {
            if (!alertedIds.has(item.id)) {
              alertedIds.add(item.id);
              updated = true;
              await showLocalPopupNotification(item.title, item.body, {
                notificationId: item.id,
                screen: item.screen || 'admin-payment-gateway',
                paymentId: item.paymentId ?? undefined,
              });
            }
          }

          if (updated) {
            const idsArray = Array.from(alertedIds).slice(-100);
            await AsyncStorage.setItem(ALERTED_NOTIFICATIONS_KEY, JSON.stringify(idsArray));
          }
          return;
        }

        const res = await fetch(`${apiBase}/api/notifications/inbox`, {
          headers: { Authorization: `Bearer ${authData}` },
        });
        if (!res.ok) return;

        const data = await res.json() as {
          notifications?: Array<{ id: string; title: string; body: string; read?: boolean }>;
          activeSchedules?: Array<{ id: string; title: string; body: string; time: string }>;
        };
        if (Array.isArray(data.activeSchedules)) {
          void syncTeacherScheduledNotifications(data.activeSchedules);
        }
        const items = Array.isArray(data.notifications) ? data.notifications : [];
        const unreadItems = items.filter((n) => !n.read);

        // Update device app badge
        await Notifications.setBadgeCountAsync(unreadItems.length).catch(() => undefined);

        // Check which items haven't been alerted locally yet
        const rawAlerted = await AsyncStorage.getItem(ALERTED_NOTIFICATIONS_KEY);
        const alertedIds = new Set<string>(rawAlerted ? JSON.parse(rawAlerted) : []);
        let updated = false;

        for (const item of unreadItems) {
          if (!alertedIds.has(item.id)) {
            alertedIds.add(item.id);
            updated = true;
            await showLocalPopupNotification(item.title, item.body, {
              notificationId: item.id,
              screen: 'notifications',
            });
          }
        }

        if (updated) {
          // Keep the alerted set trimmed
          const idsArray = Array.from(alertedIds).slice(-100);
          await AsyncStorage.setItem(ALERTED_NOTIFICATIONS_KEY, JSON.stringify(idsArray));
        }
      } catch (error) {
        // Background notification sync failures should not interrupt UI
      } finally {
        isPolling = false;
      }
    };

    let lastCheckAt = 0;
    const runCheckWithCooldown = (force = false) => {
      if (AppState.currentState && AppState.currentState !== 'active') return;
      const now = Date.now();
      if (!force && now - lastCheckAt < 60_000) return;
      lastCheckAt = now;
      void checkInboxAndAlert();
    };

    runCheckWithCooldown(true);
    const interval = setInterval(() => runCheckWithCooldown(false), 180_000);
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') runCheckWithCooldown(false);
    });

    return () => {
      clearInterval(interval);
      appStateSub.remove();
    };
  }, [user?.id, user?.role]);

  // Register push token for teachers, admins, and students
  useEffect(() => {
    if (Platform.OS === 'web' || !user || isAndroidExpoGo()) return;
    let mounted = true;

    const registerDevice = async () => {
      if (!mounted || isRegisteringDevice.current) return;
      isRegisteringDevice.current = true;
      try {
        let permission = await Notifications.getPermissionsAsync();
        if (!permission.granted) {
          permission = await requestPushPermission();
        }
        if (!mounted || !permission.granted) return;

        const token = await getExpoPushToken();
        if (!mounted || !token) return;

        const registrationKey = `${user.role}:${user.id}:${token}`;
        if (lastRegisteredTokenRef.current === registrationKey) {
          return;
        }

        if (user.role === 'student') {
          const res = await authenticatedFetchRef.current('/student/notifications/device', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token }),
          });
          if (res.ok) {
            lastRegisteredTokenRef.current = registrationKey;
          }
        } else {
          await registerDeviceRef.current({ data: { token } });
          lastRegisteredTokenRef.current = registrationKey;
        }
      } catch (error) {
        console.warn(
          '[push] Device registration will retry when the app is reopened.',
          error instanceof Error ? error.message : 'Unknown notification error',
        );
      } finally {
        isRegisteringDevice.current = false;
      }
    };

    void registerDevice();
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void registerDevice();
    });

    return () => {
      mounted = false;
      appStateSubscription.remove();
    };
  }, [user?.id, user?.role]);

  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="db-setup" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="login" options={{ animation: 'fade' }} />
        <Stack.Screen name="teacher" />
        <Stack.Screen name="student" />
        <Stack.Screen name="admin-student-portal" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="admin-payment-gateway" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="class-routine" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="messaging" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="db-manager" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="notifications" options={{ animation: 'slide_from_right' }} />
      </Stack>
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync();
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <DbSetupProvider>
          <AuthProvider>
            <AppProvider>
              <QueryClientProvider client={queryClient}>
                <GestureHandlerRootView style={{ flex: 1 }}>
                  <KeyboardProvider>
                    <RootLayoutNav />
                  </KeyboardProvider>
                </GestureHandlerRootView>
              </QueryClientProvider>
            </AppProvider>
          </AuthProvider>
        </DbSetupProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
