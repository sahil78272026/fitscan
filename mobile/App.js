import React, { useState, useEffect, useContext, useMemo, createContext } from 'react';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Alert, View, StyleSheet, Text, Image, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SplashScreen from 'expo-splash-screen';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
let Notifications = null;
try {
  Notifications = require('expo-notifications');
} catch (e) {
  // Gracefully fallback when expo-notifications is not installed
}
import {
  initNotifications,
  registerForPushNotificationsAsync,
  unregisterPushNotificationsAsync,
} from './src/services/notifications';

// Keep the native splash screen visible while loading resources and verifying auth state
SplashScreen.preventAutoHideAsync().catch(() => {});

// Initialize notifications foreground presentation options
initNotifications();

export const navigationRef = createNavigationContainerRef();

// Cap accessibility text scaling globally to prevent mid-word breaks and layout clipping
if (Text.defaultProps == null) Text.defaultProps = {};
Text.defaultProps.maxFontSizeMultiplier = 1.25;

import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect, Circle, Line } from 'react-native-svg';
import { ToastProvider } from './src/context/ToastContext';
import { AlertProvider } from './src/context/AlertContext';
import { SubscriptionProvider } from './src/context/SubscriptionContext';
import { useSubscription } from './src/hooks/useSubscription';
import { auth } from './src/services/firebase';
import { getMe, updateUserGoals, getSuggestedMealPlans, selectMealPlan, setOnAuthExpiredHandler } from './src/services/api';
import { colors, typography, shadows } from './src/theme';

let GoogleSignin = null;
try {
  GoogleSignin = require('@react-native-google-signin/google-signin').GoogleSignin;
} catch (e) {
  // Gracefully fallback when running inside Expo Go
}

import WelcomeOnboardingScreen, { PENDING_ONBOARDING_KEY } from './src/screens/WelcomeOnboardingScreen';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import MealPlanScreen from './src/screens/MealPlanScreen';
import StoreScreen from './src/screens/StoreScreen';
import ProgressScreen from './src/screens/ProgressScreen';
import CoachScreen from './src/screens/CoachScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import ScanMealScreen from './src/screens/ScanMealScreen';
import ActivityDetailScreen from './src/screens/ActivityDetailScreen';
import StreakScreen from './src/screens/StreakScreen';
import ErrorBoundary from './src/components/ErrorBoundary';
import ProUpgradeModal from './src/components/ProUpgradeModal';
import { logOutRevenueCat } from './src/services/revenueCat';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

export const AuthContext = createContext({
  user: null,
  onLogout: () => {},
  onLoginSuccess: () => {},
});

function LoginScreenWrapper(props) {
  const { onLoginSuccess } = useContext(AuthContext);
  return <LoginScreen {...props} onLoginSuccess={onLoginSuccess} />;
}

function MainTabsWrapper(props) {
  const { user, onLogout } = useContext(AuthContext);
  return <MainTabs {...props} user={user} onLogout={onLogout} />;
}

function HomeScreenWrapper(props) {
  const { user, onLogout } = useContext(AuthContext);
  return <HomeScreen {...props} user={user} onLogout={onLogout} />;
}

function ProfileScreenWrapper(props) {
  const { user, onLogout } = useContext(AuthContext);
  return <ProfileScreen {...props} user={user} onLogout={onLogout} />;
}

// Zero-Emoji Vector SVG Tab Icons
function TodayTabIcon({ color, size = 20 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 2v6a3 3 0 0 1-3 3 3 3 0 0 1-3-3V2" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M15 11v11" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M5 2v4a3 3 0 0 0 3 3h0a3 3 0 0 0 3-3V2" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M8 9v13" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function MealsTabIcon({ color, size = 20 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Rect x="8" y="2" width="8" height="4" rx="1" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M9 12h6M9 16h4" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function StoreTabIcon({ color, size = 20 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="3" y1="6" x2="21" y2="6" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M16 10a4 4 0 0 1-8 0" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ProgressTabIcon({ color, size = 20 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="18" y1="20" x2="18" y2="10" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="12" y1="20" x2="12" y2="4" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="6" y1="20" x2="6" y2="14" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CoachTabIcon({ color, size = 20 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12 8.5l.8 2.2L15 11.5l-2.2.8L12 14.5l-.8-2.2L9 11.5l2.2-.8L12 8.5z"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ProfileTabIcon({ color, size = 20 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="12" cy="7" r="4" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function MainTabs({ user, onLogout }) {
  const insets = useSafeAreaInsets();
  const bottomMargin = Platform.select({
    ios: Math.max(insets.bottom, 16),
    android: insets.bottom > 0 ? insets.bottom + 8 : 16,
    default: 16,
  });

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarHideOnKeyboard: true,
        tabBarStyle: {
          position: 'absolute',
          left: 16,
          right: 16,
          bottom: bottomMargin,
          height: 64,
          borderRadius: 32,
          backgroundColor: colors.tabBarBackground || 'rgba(255, 255, 255, 0.95)',
          borderWidth: 1,
          borderColor: colors.border,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          paddingBottom: 6,
          paddingTop: 6,
          ...shadows.floatingBar,
        },
        tabBarLabelStyle: {
          fontSize: typography?.sizes?.xs || 11,
          fontWeight: '600',
          fontFamily: typography?.fontFamily,
          marginBottom: 3,
        },
        tabBarItemStyle: {
          justifyContent: 'center',
          alignItems: 'center',
          paddingVertical: 2,
        },
        tabBarIcon: ({ color, focused }) => {
          const iconColor = focused ? colors.primary : colors.textSecondary;
          let iconElement = null;

          if (route.name === 'Coach') {
            return (
              <View
                style={[
                  styles.coachFloatingBtn,
                  focused && styles.coachFloatingBtnActive,
                ]}
              >
                <CoachTabIcon color={colors.textOnPrimary} size={23} />
              </View>
            );
          }

          if (route.name === 'Profile' && user?.avatar_url) {
            iconElement = (
              <Image
                source={{ uri: user.avatar_url }}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  borderWidth: focused ? 1.5 : 1,
                  borderColor: focused ? colors.primary : colors.border,
                }}
              />
            );
          } else if (route.name === 'Today') {
            iconElement = <TodayTabIcon color={iconColor} size={20} />;
          } else if (route.name === 'Meals') {
            iconElement = <MealsTabIcon color={iconColor} size={20} />;
          } else if (route.name === 'Store') {
            iconElement = <StoreTabIcon color={iconColor} size={20} />;
          } else if (route.name === 'Progress') {
            iconElement = <ProgressTabIcon color={iconColor} size={20} />;
          } else if (route.name === 'Profile') {
            iconElement = <ProfileTabIcon color={iconColor} size={20} />;
          }

          return (
            <View
              style={[
                styles.tabIconCapsule,
                focused && styles.tabIconCapsuleActive,
              ]}
            >
              {iconElement}
            </View>
          );
        },
      })}
    >
      <Tab.Screen name="Today" component={HomeScreenWrapper} />
      <Tab.Screen name="Meals" component={MealPlanScreen} />
      <Tab.Screen name="Coach" component={CoachScreen} />
      {/* Store tab temporarily hidden while preserving component in codebase */}
      {/* <Tab.Screen name="Store" component={StoreScreen} /> */}
      <Tab.Screen name="Progress" component={ProgressScreen} />
      <Tab.Screen name="Profile" component={ProfileScreenWrapper} />
    </Tab.Navigator>
  );
}

const isClientError = (err) => {
  const status = err?.status;
  return typeof status === 'number' && status >= 400 && status < 500;
};

const isSessionExpiredError = async (err) => {
  if (
    err?.status === 401 ||
    err?.response?.status === 401 ||
    /session expired/i.test(err?.message || '')
  ) {
    return true;
  }
  try {
    const token = await AsyncStorage.getItem('fitscan_token');
    return !token;
  } catch (storageErr) {
    return false;
  }
};

async function syncPendingOnboardingGoals({ showAlertOnFailure = false } = {}) {
  let pendingRaw = null;
  try {
    pendingRaw = await AsyncStorage.getItem(PENDING_ONBOARDING_KEY);
  } catch (readErr) {
    console.warn('Pending onboarding read error:', readErr);
    return { synced: false, sessionExpired: false };
  }
  if (!pendingRaw) return { synced: false, sessionExpired: false };

  let pendingGoals = null;
  try {
    pendingGoals = JSON.parse(pendingRaw);
  } catch (parseErr) {
    await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY).catch(() => {});
    return { synced: false, sessionExpired: false };
  }
  if (!pendingGoals || typeof pendingGoals !== 'object' || Array.isArray(pendingGoals)) {
    await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY).catch(() => {});
    return { synced: false, sessionExpired: false };
  }

  try {
    await updateUserGoals(pendingGoals);
    await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY);
    return { synced: true, sessionExpired: false };
  } catch (firstErr) {
    if (await isSessionExpiredError(firstErr)) {
      console.warn('Session expired while syncing pending onboarding goals:', firstErr);
      await AsyncStorage.removeItem('fitscan_token').catch(() => {});
      await AsyncStorage.removeItem('fitscan_user').catch(() => {});
      return { synced: false, sessionExpired: true };
    }
    if (isClientError(firstErr)) {
      console.warn('Discarding invalid pending onboarding goals:', firstErr);
      await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY).catch(() => {});
      return { synced: false, sessionExpired: false };
    }
    try {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await updateUserGoals(pendingGoals);
      await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY);
      return { synced: true, sessionExpired: false };
    } catch (retryErr) {
      console.warn('Pending onboarding sync error after retry:', retryErr);
      if (await isSessionExpiredError(retryErr)) {
        await AsyncStorage.removeItem('fitscan_token').catch(() => {});
        await AsyncStorage.removeItem('fitscan_user').catch(() => {});
        return { synced: false, sessionExpired: true };
      }
      if (isClientError(retryErr)) {
        await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY).catch(() => {});
        return { synced: false, sessionExpired: false };
      }
      if (showAlertOnFailure) {
        Alert.alert(
          'Plan Sync Incomplete',
          'You are signed in, but we could not sync your onboarding plan right now. It will retry automatically on next launch, or you can update your goals in Profile.'
        );
      }
      return { synced: false, sessionExpired: false };
    }
  }
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function checkAuth() {
      try {
        const storedUser = await AsyncStorage.getItem('fitscan_user');
        const storedToken = await AsyncStorage.getItem('fitscan_token');
        if (storedUser && storedToken) {
          const parsed = JSON.parse(storedUser);
          setUser(parsed);
          // Background refresh to pick up avatar or updated profile
          getMe()
            .then((fresh) => {
              if (fresh && fresh.id) {
                setUser(fresh);
                AsyncStorage.setItem('fitscan_user', JSON.stringify(fresh));
              }
            })
            .catch(() => {});
          // Silently recover any pending onboarding goals that failed to sync earlier
          syncPendingOnboardingGoals({ showAlertOnFailure: false })
            .then(async (syncResult) => {
              if (syncResult?.sessionExpired) {
                await AsyncStorage.removeItem('fitscan_token').catch(() => {});
                await AsyncStorage.removeItem('fitscan_user').catch(() => {});
                setUser(null);
              }
            })
            .catch(() => {});
        }
      } catch (e) {
        console.warn('Auth restore error:', e);
      } finally {
        setLoading(false);
        await SplashScreen.hideAsync().catch(() => {});
      }
    }
    checkAuth();

    const unsubscribeAuthExpired = setOnAuthExpiredHandler(() => {
      setUser(null);
    });
    return () => {
      unsubscribeAuthExpired();
    };
  }, []);

  // Register push notifications when user signs in or restores session
  useEffect(() => {
    if (user) {
      registerForPushNotificationsAsync().catch((err) => {
        console.warn('Push registration error on auth:', err);
      });
    }
  }, [user]);

  // Handle notification tap responses and deep linking (both cold-start and active sessions)
  useEffect(() => {
    const handleNotificationData = (data) => {
      if (data?.screen) {
        const params = data.params || { mealType: data.meal_type };
        if (navigationRef.isReady()) {
          navigationRef.navigate(data.screen, params);
        } else {
          // If navigation container is not ready yet, retry briefly
          setTimeout(() => {
            if (navigationRef.isReady()) {
              navigationRef.navigate(data.screen, params);
            }
          }, 300);
        }
      }
    };

    if (!Notifications) {
      return;
    }

    // Cold-start notification deep linking check
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        try {
          const data = response?.notification?.request?.content?.data;
          if (data) {
            handleNotificationData(data);
          }
        } catch (e) {
          console.warn('Cold-start notification handling error:', e);
        }
      })
      .catch(() => {});

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      try {
        const data = response?.notification?.request?.content?.data;
        if (data) {
          handleNotificationData(data);
        }
      } catch (navErr) {
        console.warn('Notification response handling error:', navErr);
      }
    });

    return () => {
      subscription?.remove?.();
    };
  }, []);

  const handleLogout = async () => {
    try {
      await unregisterPushNotificationsAsync();
    } catch (pushErr) {
      console.warn('Push unregistration error on logout:', pushErr);
    }

    try {
      if (GoogleSignin && typeof GoogleSignin.signOut === 'function') {
        await GoogleSignin.signOut();
      }
    } catch (e) {
      console.warn('Google sign out error:', e);
    }

    try {
      if (auth && typeof auth.signOut === 'function') {
        await auth.signOut();
      }
    } catch (e) {
      console.warn('Firebase sign out error:', e);
    }

    await AsyncStorage.removeItem('fitscan_token');
    await AsyncStorage.removeItem('fitscan_user');
    await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY);
    await logOutRevenueCat();
    setUser(null);
  };

  const handleLoginSuccess = async (loggedInUser) => {
    const syncResult = await syncPendingOnboardingGoals({ showAlertOnFailure: true });
    let hasToken = false;
    try {
      hasToken = Boolean(await AsyncStorage.getItem('fitscan_token'));
    } catch (e) {
      hasToken = false;
    }
    if (syncResult?.sessionExpired || !hasToken) {
      await AsyncStorage.removeItem('fitscan_token').catch(() => {});
      await AsyncStorage.removeItem('fitscan_user').catch(() => {});
      Alert.alert('Session Expired', 'Please sign in again to save your plan.');
      return;
    }
    if (syncResult?.synced && !loggedInUser?.selected_meal_plan) {
      getSuggestedMealPlans()
        .then((res) => {
          const firstPlan = res?.plans?.[0];
          if (firstPlan) {
            return selectMealPlan(firstPlan);
          }
          return null;
        })
        .catch(() => {});
    }
    setUser(loggedInUser);
  };

  const authContextValue = useMemo(
    () => ({
      user,
      onLogout: handleLogout,
      onLoginSuccess: handleLoginSuccess,
    }),
    [user]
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
                <AppContent user={user} />
              </SubscriptionProvider>
            </AuthContext.Provider>
          </ToastProvider>
        </AlertProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

function SubscriptionLoadingGate() {
  return (
    <View style={styles.subscriptionGateContainer}>
      <StatusBar style="dark" />
      <View style={styles.subscriptionGateCard}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.subscriptionGateTitle}>Verifying Membership</Text>
        <Text style={styles.subscriptionGateSubtitle}>
          Checking your CoreControl trial and subscription status...
        </Text>
      </View>
    </View>
  );
}

function AppContent({ user }) {
  const { onLogout } = useContext(AuthContext);
  const {
    subResolved,
    hasAccess,
    isPro,
    isSuspended,
    subscriptionTier,
    subscriptionStatus,
    trialDaysRemaining,
    trialHoursRemaining,
    paywallReason,
    isPaywallOpen,
    closePaywall,
    refreshSubscription,
  } = useSubscription();

  if (user && !subResolved) {
    return <SubscriptionLoadingGate />;
  }

  if (user && subResolved && !hasAccess) {
    return (
      <View style={styles.hardPaywallRoot}>
        <StatusBar style="dark" />
        <ProUpgradeModal
          visible={true}
          hardWall={true}
          onClose={() => {}}
          currentTier={isPro ? (subscriptionTier || 'pro') : 'free'}
          subscriptionStatus={subscriptionStatus}
          isSuspended={isSuspended}
          daysRemaining={trialDaysRemaining}
          hoursRemaining={trialHoursRemaining}
          paywallReason={paywallReason}
          user={user}
          onSuccess={() => refreshSubscription({ force: true })}
          onSignOut={onLogout}
        />
      </View>
    );
  }

  return (
    <>
      <NavigationContainer ref={navigationRef}>
        <StatusBar style="dark" />
        <Stack.Navigator
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
          }}
        >
          {!user ? (
            <>
              <Stack.Screen name="WelcomeOnboarding" component={WelcomeOnboardingScreen} />
              <Stack.Screen name="Login" component={LoginScreenWrapper} />
            </>
          ) : (
            <>
              <Stack.Screen name="MainApp" component={MainTabsWrapper} />
              <Stack.Screen name="Scan" component={ScanMealScreen} />
              <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} />
              <Stack.Screen name="Streak" component={StreakScreen} />
            </>
          )}
        </Stack.Navigator>
      </NavigationContainer>

      {user && subResolved && hasAccess && (
        <ProUpgradeModal
          visible={isPaywallOpen}
          hardWall={false}
          onClose={closePaywall}
          currentTier={isPro ? (subscriptionTier || 'pro') : 'free'}
          subscriptionStatus={subscriptionStatus}
          isSuspended={isSuspended}
          daysRemaining={trialDaysRemaining}
          hoursRemaining={trialHoursRemaining}
          paywallReason={paywallReason}
          user={user}
          onSuccess={() => refreshSubscription({ force: true })}
          onSignOut={onLogout}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  hardPaywallRoot: {
    flex: 1,
    backgroundColor: colors.background,
  },
  subscriptionGateContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  subscriptionGateCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: 'center',
    ...shadows.md,
  },
  subscriptionGateTitle: {
    marginTop: 18,
    fontSize: typography?.sizes?.lg || 20,
    fontWeight: '700',
    fontFamily: typography?.fontFamilyDisplay,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  subscriptionGateSubtitle: {
    marginTop: 8,
    fontSize: typography?.sizes?.sm || 13,
    fontFamily: typography?.fontFamily,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  tabIconCapsule: {
    width: 40,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tabIconCapsuleActive: {
    backgroundColor: colors.tabActivePill || colors.primaryLight,
    borderColor: colors.primaryBorder,
    ...Platform.select({
      ios: {
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.16,
        shadowRadius: 4,
      },
      android: {
        elevation: 2,
      },
      default: {
        elevation: 2,
      },
    }),
  },
  coachFloatingBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    marginTop: -22,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: colors.surface,
    ...Platform.select({
      ios: {
        shadowColor: colors.primary,
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.30,
        shadowRadius: 10,
      },
      android: {
        elevation: 8,
      },
      default: {
        elevation: 8,
      },
    }),
  },
  coachFloatingBtnActive: {
    backgroundColor: colors.surfaceDark || '#1C3D24',
    borderColor: colors.primaryLight,
    transform: [{ scale: 1.06 }],
  },
});
