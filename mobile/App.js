import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Text } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ErrorBoundary from './src/components/ErrorBoundary';
import { AlertProvider } from './src/context/AlertContext';
import { AuthContext } from './src/context/AuthContext';
import { SubscriptionProvider } from './src/context/SubscriptionContext';
import { ToastProvider } from './src/context/ToastContext';
import AppNavigator, { navigationRef } from './src/navigation/AppNavigator';
import { setOnAuthExpiredHandler } from './src/services/api';
import {
  completeLoginSession,
  performLogout,
  restoreStoredSession,
} from './src/services/authSession';
import {
  initNotifications,
  registerForPushNotificationsAsync,
} from './src/services/notifications';

let Notifications = null;
try {
  Notifications = require('expo-notifications');
} catch (_err) {
  // Gracefully fallback when expo-notifications is not installed
}

SplashScreen.preventAutoHideAsync().catch(() => {});
initNotifications();

if (Text.defaultProps == null) Text.defaultProps = {};
Text.defaultProps.maxFontSizeMultiplier = 1.25;

export { AuthContext, navigationRef };

function navigateFromNotificationData(data) {
  if (!data?.screen) return;
  const params = data.params || { mealType: data.meal_type };
  if (navigationRef.isReady()) {
    navigationRef.navigate(data.screen, params);
    return;
  }
  setTimeout(() => {
    if (navigationRef.isReady()) {
      navigationRef.navigate(data.screen, params);
    }
  }, 300);
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function bootstrapAuth() {
      try {
        const restoredUser = await restoreStoredSession({
          onProfileRefreshed: (freshUser) => setUser(freshUser),
          onSessionExpired: () => setUser(null),
        });
        if (restoredUser) {
          setUser(restoredUser);
        }
      } catch (err) {
        console.warn('Auth restore error:', err);
      } finally {
        setLoading(false);
        await SplashScreen.hideAsync().catch(() => {});
      }
    }

    bootstrapAuth();
    return setOnAuthExpiredHandler(() => setUser(null));
  }, []);

  useEffect(() => {
    if (!user) return;
    registerForPushNotificationsAsync().catch((err) => {
      console.warn('Push registration error on auth:', err);
    });
  }, [user]);

  useEffect(() => {
    if (!Notifications) return undefined;

    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        navigateFromNotificationData(response?.notification?.request?.content?.data);
      })
      .catch(() => {});

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      try {
        navigateFromNotificationData(response?.notification?.request?.content?.data);
      } catch (navErr) {
        console.warn('Notification response handling error:', navErr);
      }
    });

    return () => {
      subscription?.remove?.();
    };
  }, []);

  const handleLogout = useCallback(async () => {
    await performLogout();
    setUser(null);
  }, []);

  const handleLoginSuccess = useCallback(async (loggedInUser) => {
    const ok = await completeLoginSession(loggedInUser);
    if (ok) {
      setUser(loggedInUser);
    }
  }, []);

  const authContextValue = useMemo(
    () => ({
      user,
      onLogout: handleLogout,
      onLoginSuccess: handleLoginSuccess,
    }),
    [user, handleLogout, handleLoginSuccess]
  );

  if (loading) {
    return null;
  }

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <AlertProvider>
          <ToastProvider>
            <AuthContext.Provider value={authContextValue}>
              <SubscriptionProvider user={user}>
                <AppNavigator user={user} />
              </SubscriptionProvider>
            </AuthContext.Provider>
          </ToastProvider>
        </AlertProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}
