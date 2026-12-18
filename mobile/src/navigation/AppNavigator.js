import React, { useContext } from 'react';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Image, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import ProUpgradeModal from '../components/ProUpgradeModal';
import ProCelebrationModal from '../components/ProCelebrationModal';
import { AuthContext } from '../context/AuthContext';
import { useSubscription } from '../hooks/useSubscription';
import ActivityDetailScreen from '../screens/ActivityDetailScreen';
import CoachScreen from '../screens/CoachScreen';
import HomeScreen from '../screens/HomeScreen';
import LoginScreen from '../screens/LoginScreen';
import MealPlanScreen from '../screens/MealPlanScreen';
import ProfileScreen from '../screens/ProfileScreen';
import ProgressScreen from '../screens/ProgressScreen';
import ScanMealScreen from '../screens/ScanMealScreen';
import StreakScreen from '../screens/StreakScreen';
import WelcomeOnboardingScreen from '../screens/WelcomeOnboardingScreen';
import { colors, shadows, typography } from '../theme';
import {
  CoachTabIcon,
  MealsTabIcon,
  ProfileTabIcon,
  ProgressTabIcon,
  TodayTabIcon,
} from './TabIcons';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

export const navigationRef = createNavigationContainerRef();

function LoginScreenWrapper(props) {
  const { onLoginSuccess } = useContext(AuthContext);
  return <LoginScreen {...props} onLoginSuccess={onLoginSuccess} />;
}

function HomeScreenWrapper(props) {
  const { user, onLogout } = useContext(AuthContext);
  return <HomeScreen {...props} user={user} onLogout={onLogout} />;
}

function ProfileScreenWrapper(props) {
  const { user, onLogout } = useContext(AuthContext);
  return <ProfileScreen {...props} user={user} onLogout={onLogout} />;
}

function MainTabs({ user }) {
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
        tabBarIcon: ({ focused }) => {
          const iconColor = focused ? colors.primary : colors.textSecondary;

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

          let iconElement = null;
          if (route.name === 'Profile' && user?.avatar_url) {
            iconElement = (
              <Image
                source={{ uri: user.avatar_url }}
                style={[
                  styles.profileAvatar,
                  focused && styles.profileAvatarFocused,
                ]}
              />
            );
          } else if (route.name === 'Today') {
            iconElement = <TodayTabIcon color={iconColor} size={20} />;
          } else if (route.name === 'Meals') {
            iconElement = <MealsTabIcon color={iconColor} size={20} />;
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
      <Tab.Screen name="Progress" component={ProgressScreen} />
      <Tab.Screen name="Profile" component={ProfileScreenWrapper} />
    </Tab.Navigator>
  );
}

function MainTabsWrapper(props) {
  const { user } = useContext(AuthContext);
  return <MainTabs {...props} user={user} />;
}

function SubscriptionLoadingGate() {
  return (
    <View style={styles.subscriptionGateContainer}>
      <StatusBar style="dark" />
      <View style={styles.subscriptionGateCard}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.subscriptionGateTitle}>Setting Up Your Plan</Text>
        <Text style={styles.subscriptionGateSubtitle}>
          Syncing your targets & meals...
        </Text>
      </View>
    </View>
  );
}

export default function AppNavigator({ user }) {
  const { onLogout } = useContext(AuthContext);
  const {
    subResolved,
    subError,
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
    justUpgradedCelebration,
    dismissUpgradeCelebration,
    refreshSubscription,
  } = useSubscription();

  const wasAuthenticatedRef = React.useRef(Boolean(user));
  if (user) {
    wasAuthenticatedRef.current = true;
  }

  React.useEffect(() => {
    if (
      justUpgradedCelebration &&
      user &&
      subResolved &&
      hasAccess &&
      navigationRef.isReady()
    ) {
      try {
        navigationRef.navigate('MainApp', { screen: 'Today' });
      } catch (_err) {
        // Ignore if already on MainApp
      }
    }
  }, [justUpgradedCelebration, user, subResolved, hasAccess]);

  if (user && !subResolved) {
    return <SubscriptionLoadingGate />;
  }

  if (user && subResolved && subError && !hasAccess) {
    return (
      <View style={styles.subscriptionGateContainer}>
        <StatusBar style="dark" />
        <View style={styles.subscriptionGateCard}>
          <Text style={styles.subscriptionGateTitle}>Connection Issue</Text>
          <Text style={styles.subscriptionGateSubtitle}>
            Unable to verify your membership right now. Please check your internet and try again.
          </Text>
          <TouchableOpacity
            style={styles.retryGateBtn}
            onPress={() => refreshSubscription({ force: true })}
            activeOpacity={0.85}
          >
            <Text style={styles.retryGateBtnText}>Retry</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.signOutGateBtn}
            onPress={onLogout}
            activeOpacity={0.8}
          >
            <Text style={styles.signOutGateBtnText}>Sign Out</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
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
          initialRouteName={!user && wasAuthenticatedRef.current ? 'Login' : 'WelcomeOnboarding'}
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
        <>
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
          <ProCelebrationModal
            visible={Boolean(justUpgradedCelebration && isPro)}
            onDismiss={dismissUpgradeCelebration}
          />
        </>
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
    padding: 24,
  },
  subscriptionGateCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 28,
    paddingHorizontal: 22,
    alignItems: 'center',
    ...shadows.card,
  },
  subscriptionGateTitle: {
    marginTop: 14,
    fontSize: typography?.sizes?.lg || 18,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  subscriptionGateSubtitle: {
    marginTop: 6,
    fontSize: typography?.sizes?.sm || 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  profileAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  profileAvatarFocused: {
    borderWidth: 1.5,
    borderColor: colors.primary,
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
  retryGateBtn: {
    marginTop: 16,
    width: '100%',
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  retryGateBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  signOutGateBtn: {
    marginTop: 10,
    width: '100%',
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  signOutGateBtnText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
});
