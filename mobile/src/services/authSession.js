import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PENDING_ONBOARDING_KEY } from '../screens/WelcomeOnboardingScreen';
import {
  getMe,
  getSuggestedMealPlans,
  selectMealPlan,
  updateUserGoals,
} from './api';
import { auth } from './firebase';
import { unregisterPushNotificationsAsync } from './notifications';
import { logOutRevenueCat } from './revenueCat';

let GoogleSignin = null;
try {
  GoogleSignin = require('@react-native-google-signin/google-signin').GoogleSignin;
} catch (_err) {
  // Gracefully fallback when running inside Expo Go
}

function isClientError(err) {
  const status = err?.status;
  return typeof status === 'number' && status >= 400 && status < 500;
}

async function isSessionExpiredError(err) {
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
  } catch (_err) {
    return false;
  }
}

async function clearStoredSession() {
  await AsyncStorage.removeItem('fitscan_token').catch(() => {});
  await AsyncStorage.removeItem('fitscan_user').catch(() => {});
}

export async function syncPendingOnboardingGoals({ showAlertOnFailure = false } = {}) {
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
  } catch (_parseErr) {
    await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY).catch(() => {});
    return { synced: false, sessionExpired: false };
  }
  if (!pendingGoals || typeof pendingGoals !== 'object' || Array.isArray(pendingGoals)) {
    await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY).catch(() => {});
    return { synced: false, sessionExpired: false };
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await updateUserGoals(pendingGoals);
      await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY);
      return { synced: true, sessionExpired: false };
    } catch (err) {
      if (await isSessionExpiredError(err)) {
        console.warn('Session expired while syncing pending onboarding goals:', err);
        await clearStoredSession();
        return { synced: false, sessionExpired: true };
      }
      if (isClientError(err)) {
        console.warn('Discarding invalid pending onboarding goals:', err);
        await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY).catch(() => {});
        return { synced: false, sessionExpired: false };
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      } else {
        console.warn('Pending onboarding sync error after retry:', err);
      }
    }
  }

  if (showAlertOnFailure) {
    Alert.alert(
      'Plan Sync Incomplete',
      'You are signed in, but we could not sync your onboarding plan right now. It will retry automatically on next launch, or you can update your goals in Profile.'
    );
  }
  return { synced: false, sessionExpired: false };
}

export async function restoreStoredSession({ onProfileRefreshed, onSessionExpired }) {
  const storedUser = await AsyncStorage.getItem('fitscan_user');
  const storedToken = await AsyncStorage.getItem('fitscan_token');
  if (!storedUser || !storedToken) {
    return null;
  }

  const parsedUser = JSON.parse(storedUser);

  getMe()
    .then((fresh) => {
      if (fresh && fresh.id) {
        onProfileRefreshed?.(fresh);
        AsyncStorage.setItem('fitscan_user', JSON.stringify(fresh)).catch(() => {});
      }
    })
    .catch(() => {});

  syncPendingOnboardingGoals({ showAlertOnFailure: false })
    .then(async (syncResult) => {
      if (syncResult?.sessionExpired) {
        await clearStoredSession();
        onSessionExpired?.();
      }
    })
    .catch(() => {});

  return parsedUser;
}

export async function completeLoginSession(loggedInUser) {
  const syncResult = await syncPendingOnboardingGoals({ showAlertOnFailure: true });
  let hasToken = false;
  try {
    hasToken = Boolean(await AsyncStorage.getItem('fitscan_token'));
  } catch (_err) {
    hasToken = false;
  }

  if (syncResult?.sessionExpired || !hasToken) {
    await clearStoredSession();
    Alert.alert('Session Expired', 'Please sign in again to save your plan.');
    return false;
  }

  if (syncResult?.synced && !loggedInUser?.selected_meal_plan) {
    getSuggestedMealPlans()
      .then((res) => {
        const firstPlan = res?.plans?.[0];
        return firstPlan ? selectMealPlan(firstPlan) : null;
      })
      .catch(() => {});
  }

  return true;
}

export async function performLogout() {
  try {
    await unregisterPushNotificationsAsync();
  } catch (pushErr) {
    console.warn('Push unregistration error on logout:', pushErr);
  }

  try {
    if (GoogleSignin && typeof GoogleSignin.signOut === 'function') {
      await GoogleSignin.signOut();
    }
  } catch (err) {
    console.warn('Google sign out error:', err);
  }

  try {
    if (auth && typeof auth.signOut === 'function') {
      await auth.signOut();
    }
  } catch (err) {
    console.warn('Firebase sign out error:', err);
  }

  await clearStoredSession();
  await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY).catch(() => {});
  await logOutRevenueCat();
}
