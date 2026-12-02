import React, { useState, useEffect, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Platform,
  Alert,
  Switch,
  Image,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path, Circle, Rect, Line } from 'react-native-svg';
import { colors, typography, spacing, radius, shadows } from '../theme';
import { ScreenHeader, Card, Button, Badge } from '../components/ui';
import {
  getSettings,
  updateMorningBriefingPreferences,
  deleteAccount,
  resetUserData,
  getNotificationPreferences,
  updateNotificationPreferences,
  testDispatchNotification,
  verifyGooglePlayPurchase,
} from '../services/api';
import {
  isGooglePlayBillingAvailable,
  restorePlayPurchases,
  openPlaySubscriptionManagement,
  PLAY_SUBSCRIPTION_SKUS,
  getFriendlyBillingError,
} from '../services/googlePlayBilling';
import { scheduleLocalNotification } from '../services/notifications';
import { auth, EmailAuthProvider, reauthenticateWithCredential, deleteUser } from '../services/firebase';
import OnboardingModal from '../components/OnboardingModal';
import MealPlanSelectorModal from '../components/MealPlanSelectorModal';
import ConfirmPlanChangeModal from '../components/ConfirmPlanChangeModal';
import SafeActionModal from '../components/SafeActionModal';
import useSubscription from '../hooks/useSubscription';

// Zero-Emoji Vector SVG Icons for Notifications & Settings
function BellIcon({ size = 18, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M13.73 21a2 2 0 0 1-3.46 0"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ClockIcon({ size = 14, color = colors.textSecondary || '#667766' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" />
      <Path d="M12 6v6l4 2" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CheckCircleIcon({ size = 14, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" />
      <Path d="M8 12l2.5 2.5L16 9" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function FlameIcon({ size = 14, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M8.5 14.5A2.5 2.5 0 0 0 11 17c1.38 0 2.5-1.12 2.5-2.5 0-1.63-1.07-2.71-1.6-3.32-.42-.48-.9-.98-.9-1.68 0-.32.06-.63.17-.92-1.39.73-2.67 2.13-2.67 4.42z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12 2c0 4-5 6.5-5 11a5 5 0 0 0 10 0c0-3.5-3-6-3-9 0-.7-.2-1.4-.5-2h-1.5z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function TargetIcon({ size = 14, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" />
      <Circle cx="12" cy="12" r="6" stroke={color} strokeWidth="1.8" />
      <Circle cx="12" cy="12" r="2" fill={color} />
    </Svg>
  );
}

function CloseIcon({ size = 16, color = colors.textSecondary || '#667766' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M18 6L6 18M6 6l12 12" />
    </Svg>
  );
}

export default function ProfileScreen({ navigation, user, onLogout }) {
  const {
    isPro,
    isTrialActive,
    isExpired,
    hasAccess,
    daysRemaining,
    hoursRemaining,
    trialDaysRemaining,
    subscriptionTier,
    subscriptionStatus,
    subscriptionExpiresAt,
    trialEndsAt,
    refreshSubscription,
    requireAccess,
    handleApiError,
    openPaywall,
  } = useSubscription(user);

  const [userSettings, setUserSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [planSelectorOpen, setPlanSelectorOpen] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [restoringPurchases, setRestoringPurchases] = useState(false);
  const [managingSub, setManagingSub] = useState(false);
  const [deleteAccountModalOpen, setDeleteAccountModalOpen] = useState(false);
  const [resetDataModalOpen, setResetDataModalOpen] = useState(false);
  const [resetScope, setResetScope] = useState('all_logs');
  const [dangerZoneModalOpen, setDangerZoneModalOpen] = useState(false);

  // Push Notification Preferences State
  const [notificationPrefs, setNotificationPrefs] = useState({
    notifications_enabled: true,
    meal_reminders_enabled: true,
    breakfast_reminder_time: '09:00',
    lunch_reminder_time: '13:30',
    dinner_reminder_time: '20:00',
    snack_reminder_time: '17:00',
    streak_reminders_enabled: true,
    streak_reminder_time: '21:30',
    macro_adherence_reminders_enabled: true,
    timezone: 'UTC',
  });
  const [testingDispatch, setTestingDispatch] = useState(false);
  const [testNotificationFeedback, setTestNotificationFeedback] = useState(null);
  const [editingTimeKey, setEditingTimeKey] = useState(null);
  const [timePickerValue, setTimePickerValue] = useState('');

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const settings = await getSettings();
      setUserSettings(settings);
    } catch (err) {
      console.warn('Profile load error:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchNotificationPrefs = async () => {
    try {
      const prefs = await getNotificationPreferences();
      if (prefs) {
        setNotificationPrefs(prefs);
      }
    } catch (err) {
      console.warn('Profile notification preferences fetch error:', err);
    }
  };

  useEffect(() => {
    fetchSettings();
    fetchNotificationPrefs();
    refreshSubscription();
  }, [refreshSubscription]);

  useFocusEffect(
    useCallback(() => {
      getSettings()
        .then((settings) => {
          if (settings) setUserSettings(settings);
        })
        .catch(() => {});
      refreshSubscription();
    }, [refreshSubscription])
  );

  const handleTogglePref = async (key) => {
    const updatedValue = !notificationPrefs[key];
    const newPrefs = { ...notificationPrefs, [key]: updatedValue };
    setNotificationPrefs(newPrefs);
    try {
      await updateNotificationPreferences({ [key]: updatedValue });
    } catch (err) {
      console.warn('Failed to update notification preference:', err);
      setNotificationPrefs(notificationPrefs);
      Alert.alert('Error', 'Unable to update notification preference. Please check connection.');
    }
  };

  const handleOpenTimeModal = (key, currentVal) => {
    setEditingTimeKey(key);
    setTimePickerValue(currentVal || '09:00');
  };

  const handleSaveReminderTime = async () => {
    if (!editingTimeKey) return;
    const trimmed = (timePickerValue || '').trim();
    if (!/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/.test(trimmed)) {
      Alert.alert('Invalid Time Format', 'Please enter a valid 24-hour time in HH:MM format (e.g. 09:00 or 13:30).');
      return;
    }
    const key = editingTimeKey;
    const newPrefs = { ...notificationPrefs, [key]: trimmed };
    setNotificationPrefs(newPrefs);
    setEditingTimeKey(null);
    try {
      await updateNotificationPreferences({ [key]: trimmed });
    } catch (err) {
      console.warn('Failed to save reminder time:', err);
      setNotificationPrefs(notificationPrefs);
      Alert.alert('Error', 'Failed to save updated reminder time.');
    }
  };

  const handleSendTestNotification = async () => {
    setTestingDispatch(true);
    setTestNotificationFeedback(null);
    try {
      // 1. Dispatch immediate local notification directly to the device tray
      await scheduleLocalNotification({
        title: 'CoreControl Reminder',
        body: 'Your custom nutrition reminders and streak alerts are active!',
        data: { screen: 'Today' },
      });

      // 2. Also trigger backend push notification dispatch
      try {
        await testDispatchNotification({
          title: 'CoreControl Push Reminder',
          body: 'Your custom nutrition reminders and streak alerts are active!',
          data: { screen: 'Today' },
        });
      } catch (backendErr) {
        console.warn('Backend push dispatch note:', backendErr);
      }

      setTestNotificationFeedback({
        type: 'success',
        message: 'Test notification sent! Check your device notification tray.',
      });
    } catch (err) {
      console.warn('Test notification dispatch error:', err);
      setTestNotificationFeedback({
        type: 'error',
        message: err.message || 'Unable to display test notification.',
      });
    } finally {
      setTestingDispatch(false);
      setTimeout(() => {
        setTestNotificationFeedback(null);
      }, 5000);
    }
  };

  const getPresetsForKey = (key) => {
    switch (key) {
      case 'breakfast_reminder_time':
        return ['07:30', '08:00', '08:30', '09:00', '09:30', '10:00'];
      case 'lunch_reminder_time':
        return ['12:00', '12:30', '13:00', '13:30', '14:00', '14:30'];
      case 'snack_reminder_time':
        return ['16:00', '16:30', '17:00', '17:30', '18:00'];
      case 'dinner_reminder_time':
        return ['19:00', '19:30', '20:00', '20:30', '21:00', '21:30'];
      case 'streak_reminder_time':
        return ['20:30', '21:00', '21:30', '22:00', '22:30'];
      default:
        return ['09:00', '13:00', '17:00', '20:00', '21:30'];
    }
  };

  const getLabelForKey = (key) => {
    switch (key) {
      case 'breakfast_reminder_time':
        return 'Breakfast Reminder Time';
      case 'lunch_reminder_time':
        return 'Lunch Reminder Time';
      case 'snack_reminder_time':
        return 'Snack Reminder Time';
      case 'dinner_reminder_time':
        return 'Dinner Reminder Time';
      case 'streak_reminder_time':
        return 'Streak Protection Alert Time';
      default:
        return 'Reminder Time';
    }
  };

  const handleOpenPlanSelector = () => {
    if (!requireAccess('Upgrade to CoreControl Pro to change your meal plan.')) {
      return;
    }
    if (userSettings && userSettings.can_change_plan === false && !isPro) {
      const hours = userSettings.hours_until_next_plan_change || 1;
      Alert.alert(
        'Daily Meal Plan Limit',
        `Meal plans can be updated once every 24 hours to optimize AI generation.\n\nNext update available in ${hours} hour(s).`,
        [{ text: 'OK' }]
      );
      return;
    }
    setConfirmModalOpen(true);
  };

  const handleConfirmPlanChange = () => {
    setConfirmModalOpen(false);
    setPlanSelectorOpen(true);
  };

  const handleOpenWizard = () => {
    if (!requireAccess('Upgrade to CoreControl Pro to customize your nutrition goals.')) {
      return;
    }
    setWizardOpen(true);
  };

  const handleWizardComplete = async (updatedSettings) => {
    setUserSettings(updatedSettings);
    setWizardOpen(false);
    if (hasAccess) {
      setPlanSelectorOpen(true);
    }
  };

  const handleManageSubscription = async () => {
    if (managingSub) return;
    setManagingSub(true);
    try {
      const sku =
        subscriptionTier === 'annual' || subscriptionTier === 'pro_annual'
          ? PLAY_SUBSCRIPTION_SKUS.annual
          : PLAY_SUBSCRIPTION_SKUS.monthly;
      const opened = await openPlaySubscriptionManagement(sku);
      if (!opened) {
        Alert.alert(
          'Subscription Management',
          'Unable to open Google Play Subscriptions automatically. Please open the Google Play Store app and select Payments & subscriptions.'
        );
      }
    } catch (err) {
      Alert.alert(
        'Subscription Management',
        'Unable to open Google Play subscription settings right now.'
      );
    } finally {
      setManagingSub(false);
    }
  };

  const handleRestorePurchases = async () => {
    if (restoringPurchases) return;
    if (!isGooglePlayBillingAvailable()) {
      Alert.alert(
        'Google Play Unavailable',
        'Restoring Google Play purchases is only available on Android builds installed via Google Play.'
      );
      return;
    }
    setRestoringPurchases(true);
    try {
      const res = await restorePlayPurchases(verifyGooglePlayPurchase);
      await refreshSubscription({ force: true });
      if (res?.restored) {
        Alert.alert(
          'Purchases Restored',
          'Your CoreControl Pro subscription has been restored.'
        );
      } else {
        Alert.alert(
          'No Active Subscription Found',
          'No active Google Play subscription was found for this Google account.'
        );
      }
    } catch (err) {
      if (handleApiError(err)) return;
      Alert.alert(
        'Restore Failed',
        getFriendlyBillingError(
          err,
          err?.message || 'Could not restore Google Play purchases.'
        )
      );
    } finally {
      setRestoringPurchases(false);
    }
  };

  const handlePlanSelected = (updatedSettings) => {
    setUserSettings(updatedSettings);
    setPlanSelectorOpen(false);
  };

  const handleConfirmDeleteAccount = async ({ confirmation, email }) => {
    if (confirmation !== 'DELETE') {
      throw new Error('Confirmation string must be "DELETE" in capital letters.');
    }

    const expectedEmail = (user?.email || auth?.currentUser?.email || '').trim().toLowerCase();
    if (expectedEmail && (email || '').trim().toLowerCase() !== expectedEmail) {
      throw new Error('Entered email does not match your account email.');
    }

    setDeleting(true);
    try {
      let freshToken = null;
      if (auth && auth.currentUser) {
        try {
          freshToken = await auth.currentUser.getIdToken(true);
        } catch (tokErr) {
          console.warn('Could not refresh ID token:', tokErr);
        }
      }

      // 1. Delete all personal logs and profile from PostgreSQL backend
      await deleteAccount(freshToken);

      // 2. Delete user authentication identity from Firebase Auth
      if (auth && auth.currentUser) {
        try {
          await deleteUser(auth.currentUser);
        } catch (fbErr) {
          console.warn('Firebase user deletion warning:', fbErr);
        }
      }

      setDeleteAccountModalOpen(false);
      Alert.alert('Account Deleted', 'Your account and personal data have been permanently removed.');
      if (onLogout) {
        await onLogout();
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmResetData = async ({ confirmation, email }) => {
    if (confirmation !== 'RESET') {
      throw new Error('Confirmation string must be "RESET" in capital letters.');
    }

    const expectedEmail = (user?.email || auth?.currentUser?.email || '').trim().toLowerCase();
    if (expectedEmail && (email || '').trim().toLowerCase() !== expectedEmail) {
      throw new Error('Entered email does not match your account email.');
    }

    setResetting(true);
    try {
      let freshToken = null;
      if (auth && auth.currentUser) {
        try {
          freshToken = await auth.currentUser.getIdToken(true);
        } catch (tokErr) {
          console.warn('Could not refresh ID token:', tokErr);
        }
      }

      await resetUserData(resetScope, 'RESET', freshToken);
      setResetDataModalOpen(false);
      Alert.alert(
        'Data Reset Successful',
        `Your ${resetScope === 'all_logs' ? 'all personal logs' : resetScope} have been erased. Your account remains active.`
      );
      await fetchSettings();
    } finally {
      setResetting(false);
    }
  };


  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loaderText}>Loading Profile...</Text>
        </View>
      </SafeAreaView>
    );
  }

  const rawSelectedPlan = userSettings?.selected_meal_plan;
  let selectedPlan = null;
  if (rawSelectedPlan) {
    if (typeof rawSelectedPlan === 'object') {
      selectedPlan = Object.keys(rawSelectedPlan).length > 0 ? rawSelectedPlan : null;
    } else if (typeof rawSelectedPlan === 'string') {
      try {
        const parsed = JSON.parse(rawSelectedPlan);
        selectedPlan = parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0 ? parsed : null;
      } catch {
        selectedPlan = null;
      }
    }
  }
  const selectedPlanTitle =
    selectedPlan?.title || selectedPlan?.plan_name || selectedPlan?.name || (selectedPlan ? 'Active Meal Plan' : null);

  const effectiveDays = Number(daysRemaining ?? trialDaysRemaining ?? 0);
  const effectiveHours = Number(hoursRemaining ?? 0);
  const shortTrialBadgeText =
    effectiveDays > 0
      ? `Free Trial: ${effectiveDays} day${effectiveDays === 1 ? '' : 's'} remaining`
      : effectiveHours > 0
        ? `Free Trial: ${effectiveHours} hour${effectiveHours === 1 ? '' : 's'} remaining`
        : 'Free Trial: <1h remaining';

  const trialCountdownDetail =
    effectiveDays > 0
      ? `${effectiveDays} day${effectiveDays === 1 ? '' : 's'} remaining (${effectiveHours}h left)`
      : effectiveHours > 0
        ? `${effectiveHours} hour${effectiveHours === 1 ? '' : 's'} remaining`
        : 'Less than 1 hour remaining';

  const formattedTierLabel = isPro
    ? (subscriptionTier || 'PRO').toUpperCase()
    : isTrialActive
      ? 'FREE TRIAL'
      : 'EXPIRED';

  const formattedStatusLabel = isPro
    ? subscriptionStatus === 'canceled_grace'
      ? 'Canceled (Grace Period)'
      : subscriptionStatus === 'active_coupon'
        ? 'Promo Access Active'
        : 'Google Play Active'
    : isTrialActive
      ? '7-Day Free Trial Active'
      : isExpired
        ? '7-Day Free Trial Expired'
        : 'Membership Pending';

  const formatMembershipDate = (isoStr) => {
    if (!isoStr) return null;
    const parsed = new Date(isoStr);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };
  const formattedExpiryDate = formatMembershipDate(
    isPro ? subscriptionExpiresAt : trialEndsAt
  );

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      {/* Onboarding Wizard Modal */}
      <OnboardingModal
        visible={wizardOpen}
        initialSettings={userSettings}
        onClose={() => setWizardOpen(false)}
        onComplete={handleWizardComplete}
      />

      {/* Confirm Plan Change Warning Modal */}
      <ConfirmPlanChangeModal
        visible={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        onConfirm={handleConfirmPlanChange}
        currentPlan={selectedPlan}
      />

      {/* AI Meal Plan Generator Modal */}
      <MealPlanSelectorModal
        visible={planSelectorOpen}
        onClose={() => setPlanSelectorOpen(false)}
        onPlanSelected={handlePlanSelected}
        onBackToWizard={() => {
          setPlanSelectorOpen(false);
          setWizardOpen(true);
        }}
      />

      {/* Navigation Header */}
      <ScreenHeader
        title="Profile & Goals"
        subtitle="Personal metrics & account"
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* User Card */}
        <Card variant="default" style={styles.userCard}>
          <View style={styles.avatar}>
            {user?.avatar_url ? (
              <Image
                source={{ uri: user.avatar_url }}
                style={styles.avatarImage}
                resizeMode="cover"
              />
            ) : (
              <Text style={styles.avatarText}>
                {(user?.name || user?.email || user?.phone || 'U')[0].toUpperCase()}
              </Text>
            )}
          </View>
          <View style={styles.userInfo}>
            <View style={styles.userHeaderRow}>
              <Text style={styles.userName}>{user?.name || 'CoreControl User'}</Text>
              {isPro && (
                <View style={styles.proCrownBadge}>
                  <Text style={styles.proCrownBadgeText}>PRO</Text>
                </View>
              )}
            </View>
            <Text style={styles.userPhone}>{user?.email || user?.phone || 'Account Active'}</Text>

            {/* Subscription & Trial Status Badge */}
            <View style={styles.subStatusRow}>
              <View
                style={[
                  styles.subBadge,
                  isPro
                    ? styles.subBadgePro
                    : isTrialActive
                    ? styles.subBadgeTrial
                    : styles.subBadgeExpired,
                ]}
              >
                <Text
                  style={[
                    styles.subBadgeText,
                    isPro
                      ? styles.subBadgeTextPro
                      : isTrialActive
                      ? styles.subBadgeTextTrial
                      : styles.subBadgeTextExpired,
                  ]}
                  maxFontSizeMultiplier={1.15}
                >
                  {isPro
                    ? 'Pro Member'
                    : isTrialActive
                    ? shortTrialBadgeText
                    : 'Trial Expired'}
                </Text>
              </View>

              {!isPro && (
                <TouchableOpacity
                  style={styles.upgradeBtnTrigger}
                  onPress={() =>
                    openPaywall(
                      'Upgrade to CoreControl Pro for unlimited AI meal scanning, coaching, and insights.'
                    )
                  }
                  activeOpacity={0.8}
                >
                  <Text style={styles.upgradeBtnTriggerText} maxFontSizeMultiplier={1.15}>Upgrade →</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </Card>

        {/* Subscription & Billing Management Card */}
        <Card variant="default" style={styles.billingCard}>
          <View style={styles.billingHeaderRow}>
            <View>
              <Text style={styles.billingTitle}>Subscription & Billing</Text>
              <Text style={styles.billingStatusLine}>{formattedStatusLabel}</Text>
            </View>
            <View
              style={[
                styles.billingTierPill,
                isPro
                  ? styles.billingTierPillPro
                  : isTrialActive
                    ? styles.billingTierPillTrial
                    : styles.billingTierPillExpired,
              ]}
            >
              <Text
                style={[
                  styles.billingTierPillText,
                  isPro
                    ? styles.billingTierPillTextPro
                    : isTrialActive
                      ? styles.billingTierPillTextTrial
                      : styles.billingTierPillTextExpired,
                ]}
              >
                {formattedTierLabel}
              </Text>
            </View>
          </View>

          <View style={styles.billingMetaBox}>
            <View style={styles.billingMetaRow}>
              <Text style={styles.billingMetaLabel}>Plan Status</Text>
              <Text style={styles.billingMetaValue}>
                {subscriptionStatus || (isPro ? 'active_paid' : isTrialActive ? 'trial_active' : 'trial_expired')}
              </Text>
            </View>
            {isTrialActive && !isPro && (
              <View style={styles.billingMetaRow}>
                <Text style={styles.billingMetaLabel}>Trial Remaining</Text>
                <Text style={styles.billingMetaValue}>{trialCountdownDetail}</Text>
              </View>
            )}
            {formattedExpiryDate && (
              <View style={styles.billingMetaRow}>
                <Text style={styles.billingMetaLabel}>
                  {isPro ? 'Renews / Expires' : 'Trial Ends'}
                </Text>
                <Text style={styles.billingMetaValue}>{formattedExpiryDate}</Text>
              </View>
            )}
          </View>

          <View style={styles.billingActionsColumn}>
            {!isPro && (
              <TouchableOpacity
                style={styles.billingPrimaryBtn}
                onPress={() =>
                  openPaywall(
                    'Upgrade to CoreControl Pro for unlimited AI meal scanning, coaching, and insights.'
                  )
                }
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <Text style={styles.billingPrimaryBtnText}>Upgrade to Pro</Text>
              </TouchableOpacity>
            )}

            <View style={styles.billingSecondaryRow}>
              <TouchableOpacity
                style={styles.billingSecondaryBtn}
                onPress={handleManageSubscription}
                disabled={managingSub}
                activeOpacity={0.75}
                accessibilityRole="button"
              >
                {managingSub ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Text style={styles.billingSecondaryBtnText}>Manage Subscription</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.billingSecondaryBtn}
                onPress={handleRestorePurchases}
                disabled={restoringPurchases}
                activeOpacity={0.75}
                accessibilityRole="button"
              >
                {restoringPurchases ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Text style={styles.billingSecondaryBtnText}>Restore Purchases</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </Card>

        {/* Active Selected Meal Plan Section */}
        <Card variant="highlight" style={styles.activePlanCard}>
          <View style={styles.planBadgeRow}>
            <Badge label="Active Meal Plan" variant="primary" size="sm" />
            {userSettings?.can_change_plan === false && (
              <Badge
                label={`Cooldown: ${userSettings.hours_until_next_plan_change || 1}h left`}
                variant="warning"
                size="sm"
              />
            )}
          </View>

          <Text style={styles.planTitle}>{selectedPlanTitle || 'No Meal Plan Selected'}</Text>
          <Text style={styles.planTagline}>
            {selectedPlan?.tagline || 'Set your physical metrics to generate AI daily meal plans'}
          </Text>

          {selectedPlan && (
            <View style={styles.macroPills}>
              <Badge label={`Target: ${userSettings?.calorie_goal || selectedPlan.daily_calories || selectedPlan.total_calories || 0} kcal`} variant="neutral" size="sm" />
              <Badge label={`Protein: ${userSettings?.protein_goal || selectedPlan.protein_g || selectedPlan.total_protein || 0}g`} variant="protein" size="sm" />
              <Badge label={`Carbs: ${userSettings?.carbs_goal || selectedPlan.carbs_g || selectedPlan.total_carbs || 0}g`} variant="carbs" size="sm" />
              <Badge label={`Fat: ${userSettings?.fat_goal || selectedPlan.fat_g || selectedPlan.total_fat || 0}g`} variant="fat" size="sm" />
            </View>
          )}

          {/* Action Buttons */}
          <View style={styles.actionBtnStack}>
            {selectedPlan && (
              <Button
                variant="primary"
                size="md"
                fullWidth
                title="View Full Meal Plan Schedule →"
                onPress={() => navigation.navigate('Meals')}
              />
            )}

            <Button
              variant={selectedPlan ? 'secondary' : 'primary'}
              size="md"
              fullWidth
              title={
                selectedPlan
                  ? userSettings?.can_change_plan === false
                    ? `Change Plan (${userSettings.hours_until_next_plan_change || 1}h cooldown)`
                    : 'Change AI Meal Plan'
                  : 'Generate AI Meal Plans'
              }
              onPress={handleOpenPlanSelector}
            />

            <Button
              variant="outline"
              size="md"
              fullWidth
              title="Re-run Onboarding & Goals"
              onPress={handleOpenWizard}
            />
          </View>
        </Card>

        {/* Personal Metrics Grid */}
        <Text style={styles.sectionTitle}>Personal Metrics & Preferences</Text>
        <View style={styles.metricsGrid}>
          <Card variant="elevated" style={styles.metricCard}>
            <Text style={styles.metricLabel}>Goal Type</Text>
            <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
              {(userSettings?.goal_type || 'fat_loss').replace('_', ' ').toUpperCase()}
            </Text>
          </Card>

          <Card variant="elevated" style={styles.metricCard}>
            <Text style={styles.metricLabel}>Diet Type</Text>
            <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
              {(userSettings?.diet_type || 'veg').replace('_', ' ').toUpperCase()}
            </Text>
          </Card>

          <Card variant="elevated" style={styles.metricCard}>
            <Text style={styles.metricLabel}>Budget Tier</Text>
            <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
              {(userSettings?.budget_tier || 'moderate').replace('_', ' ').toUpperCase()}
            </Text>
          </Card>

          <Card variant="elevated" style={styles.metricCard}>
            <Text style={styles.metricLabel}>Current Weight</Text>
            <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
              {userSettings?.weight_kg ? `${userSettings.weight_kg} kg` : 'Not Set'}
            </Text>
          </Card>

          <Card variant="elevated" style={styles.metricCard}>
            <Text style={styles.metricLabel}>Height</Text>
            <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
              {userSettings?.height_cm ? `${userSettings.height_cm} cm` : 'Not Set'}
            </Text>
          </Card>

          <Card variant="elevated" style={styles.metricCard}>
            <Text style={styles.metricLabel}>Activity</Text>
            <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
              {(userSettings?.activity_level || 'moderate').replace('_', ' ').toUpperCase()}
            </Text>
          </Card>
        </View>

        {/* Push Notifications & Reminders Section */}
        <View style={styles.sectionHeaderRow}>
          <BellIcon size={18} color={colors.primary} />
          <Text style={styles.sectionTitleWithIcon}>Push Notifications & Reminders</Text>
        </View>

        <Card variant="elevated" style={styles.notificationCard}>
          {/* Master Notification Toggle */}
          <View style={styles.settingRow}>
            <View style={styles.settingTextContainer}>
              <Text style={styles.settingTitle}>Push Notifications</Text>
              <Text style={styles.settingSubtitle}>
                Master switch for remote alerts, meal prompts, and streak reminders
              </Text>
            </View>
            <Switch
              value={Boolean(notificationPrefs.notifications_enabled)}
              onValueChange={() => handleTogglePref('notifications_enabled')}
              trackColor={{ false: colors.border || '#E8E2D8', true: colors.primaryLight || '#EDF4E8' }}
              thumbColor={notificationPrefs.notifications_enabled ? (colors.primary || '#2E6B34') : (colors.textSecondary || '#667766')}
            />
          </View>

          {notificationPrefs.notifications_enabled && (
            <>
              <View style={styles.settingDivider} />

              {/* Meal Reminders Toggle */}
              <View style={styles.settingRow}>
                <View style={styles.settingTextContainer}>
                  <View style={styles.settingHeaderWithIcon}>
                    <ClockIcon size={15} color={colors.primary || '#2E6B34'} />
                    <Text style={styles.settingTitle}>Meal Reminders</Text>
                  </View>
                  <Text style={styles.settingSubtitle}>
                    Smart alerts suppressed automatically once today's meal is logged
                  </Text>
                </View>
                <Switch
                  value={Boolean(notificationPrefs.meal_reminders_enabled)}
                  onValueChange={() => handleTogglePref('meal_reminders_enabled')}
                  trackColor={{ false: colors.border || '#E8E2D8', true: colors.primaryLight || '#EDF4E8' }}
                  thumbColor={notificationPrefs.meal_reminders_enabled ? (colors.primary || '#2E6B34') : (colors.textSecondary || '#667766')}
                />
              </View>

              {/* Meal Reminder Times Grid */}
              {notificationPrefs.meal_reminders_enabled && (
                <View style={styles.mealTimesContainer}>
                  <Text style={styles.subSectionTitle}>Custom Reminder Times (24H)</Text>

                  <View style={styles.mealTimeGrid}>
                    {/* Breakfast */}
                    <View style={styles.mealTimeItem}>
                      <View style={styles.mealTimeLabelRow}>
                        <View style={[styles.mealDot, { backgroundColor: colors.fat || '#DFA035' }]} />
                        <Text style={styles.mealTimeName}>Breakfast</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.timePill}
                        onPress={() => handleOpenTimeModal('breakfast_reminder_time', notificationPrefs.breakfast_reminder_time)}
                        activeOpacity={0.7}
                      >
                        <ClockIcon size={12} color={colors.fat || '#DFA035'} />
                        <Text style={styles.timePillText}>{notificationPrefs.breakfast_reminder_time || '09:00'}</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Lunch */}
                    <View style={styles.mealTimeItem}>
                      <View style={styles.mealTimeLabelRow}>
                        <View style={[styles.mealDot, { backgroundColor: colors.primary || '#2E6B34' }]} />
                        <Text style={styles.mealTimeName}>Lunch</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.timePill}
                        onPress={() => handleOpenTimeModal('lunch_reminder_time', notificationPrefs.lunch_reminder_time)}
                        activeOpacity={0.7}
                      >
                        <ClockIcon size={12} color={colors.primary || '#2E6B34'} />
                        <Text style={styles.timePillText}>{notificationPrefs.lunch_reminder_time || '13:30'}</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Snack */}
                    <View style={styles.mealTimeItem}>
                      <View style={styles.mealTimeLabelRow}>
                        <View style={[styles.mealDot, { backgroundColor: colors.carbs || '#3B82C4' }]} />
                        <Text style={styles.mealTimeName}>Snack</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.timePill}
                        onPress={() => handleOpenTimeModal('snack_reminder_time', notificationPrefs.snack_reminder_time)}
                        activeOpacity={0.7}
                      >
                        <ClockIcon size={12} color={colors.carbs || '#3B82C4'} />
                        <Text style={styles.timePillText}>{notificationPrefs.snack_reminder_time || '17:00'}</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Dinner */}
                    <View style={styles.mealTimeItem}>
                      <View style={styles.mealTimeLabelRow}>
                        <View style={[styles.mealDot, { backgroundColor: colors.protein || '#D95D4E' }]} />
                        <Text style={styles.mealTimeName}>Dinner</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.timePill}
                        onPress={() => handleOpenTimeModal('dinner_reminder_time', notificationPrefs.dinner_reminder_time)}
                        activeOpacity={0.7}
                      >
                        <ClockIcon size={12} color={colors.protein || '#D95D4E'} />
                        <Text style={styles.timePillText}>{notificationPrefs.dinner_reminder_time || '20:00'}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              )}

              <View style={styles.settingDivider} />

              {/* Streak Protection Toggle & Time */}
              <View style={styles.settingRow}>
                <View style={styles.settingTextContainer}>
                  <View style={styles.settingHeaderWithIcon}>
                    <FlameIcon size={15} color={colors.primary || '#2E6B34'} />
                    <Text style={styles.settingTitle}>Streak Protection</Text>
                  </View>
                  <Text style={styles.settingSubtitle}>
                    Evening alert if no meals have been logged today to keep streak active
                  </Text>
                </View>
                <Switch
                  value={Boolean(notificationPrefs.streak_reminders_enabled)}
                  onValueChange={() => handleTogglePref('streak_reminders_enabled')}
                  trackColor={{ false: colors.border || '#E8E2D8', true: colors.primaryLight || '#EDF4E8' }}
                  thumbColor={notificationPrefs.streak_reminders_enabled ? (colors.primary || '#2E6B34') : (colors.textSecondary || '#667766')}
                />
              </View>

              {notificationPrefs.streak_reminders_enabled && (
                <View style={styles.streakTimeRow}>
                  <Text style={styles.streakTimeLabel}>Protection Alert Time</Text>
                  <TouchableOpacity
                    style={styles.timePill}
                    onPress={() => handleOpenTimeModal('streak_reminder_time', notificationPrefs.streak_reminder_time)}
                    activeOpacity={0.7}
                  >
                    <ClockIcon size={12} color={colors.primary || '#2E6B34'} />
                    <Text style={styles.timePillText}>{notificationPrefs.streak_reminder_time || '21:30'}</Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.settingDivider} />

              {/* Test Notification Trigger & Feedback */}
              <View style={styles.testDispatchSection}>
                <Button
                  variant="secondary"
                  size="md"
                  fullWidth
                  title={testingDispatch ? 'Dispatching Test Alert...' : 'Send Test Notification'}
                  loading={testingDispatch}
                  onPress={handleSendTestNotification}
                  style={styles.testNotificationBtn}
                />
                <Text style={styles.testNotificationHint}>
                  Dispatches an immediate remote push to test token registration & routing.
                </Text>

                {testNotificationFeedback && (
                  <View
                    style={[
                      styles.feedbackBanner,
                      testNotificationFeedback.type === 'success' && styles.feedbackBannerSuccess,
                      testNotificationFeedback.type === 'error' && styles.feedbackBannerError,
                      testNotificationFeedback.type === 'info' && styles.feedbackBannerInfo,
                    ]}
                  >
                    <View style={styles.feedbackBannerContent}>
                      {testNotificationFeedback.type === 'success' && <CheckCircleIcon size={16} color={colors.primary || '#2E6B34'} />}
                      <Text
                        style={[
                          styles.feedbackBannerText,
                          testNotificationFeedback.type === 'success' && styles.feedbackBannerTextSuccess,
                          testNotificationFeedback.type === 'error' && styles.feedbackBannerTextError,
                          testNotificationFeedback.type === 'info' && styles.feedbackBannerTextInfo,
                        ]}
                      >
                        {testNotificationFeedback.message}
                      </Text>
                    </View>
                  </View>
                )}
              </View>
            </>
          )}
        </Card>

        {/* Account Session & Management */}
        <View style={styles.accountSection}>
          <Button
            title="Logout of Account"
            variant="secondary"
            size="md"
            fullWidth
            onPress={onLogout}
            style={styles.logoutBtn}
            textStyle={styles.logoutBtnText}
          />

          <TouchableOpacity
            style={styles.dangerZoneTrigger}
            onPress={() => setDangerZoneModalOpen(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Open Data and Account Options"
          >
            <Text style={styles.dangerZoneTriggerText}>Data & Account Options (Danger Zone)</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Danger Zone Management Modal */}
      <Modal
        visible={dangerZoneModalOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setDangerZoneModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.dangerModalContainer}>
            <View style={styles.dangerModalHeader}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.dangerModalTitle}>Data & Account Options</Text>
                <Text style={styles.dangerModalSubtitle}>
                  Manage sensitive data operations and permanent account deletion.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setDangerZoneModalOpen(false)}
                style={styles.dangerModalCloseBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close Danger Zone options"
              >
                <CloseIcon size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.dangerActionBlock}>
              <Text style={styles.dangerActionTitle}>Reset Personal Activity Logs</Text>
              <Text style={styles.dangerActionDesc}>
                Clear all meal logs and weight history while keeping your login and profile active.
              </Text>
              <Button
                title="Reset Personal Activity Logs"
                variant="outline"
                size="md"
                fullWidth
                loading={resetting}
                onPress={() => {
                  setDangerZoneModalOpen(false);
                  setResetScope('all_logs');
                  setResetDataModalOpen(true);
                }}
                style={styles.resetLogsBtn}
                textStyle={{ color: colors.warning }}
              />
            </View>

            <View style={styles.dangerDivider} />

            <View style={styles.dangerActionBlock}>
              <Text style={[styles.dangerActionTitle, { color: colors.error || '#F43F5E' }]}>
                Delete Account & All Data
              </Text>
              <Text style={styles.dangerActionDesc}>
                Permanently erases your user profile, meal photos, weights, and health metrics. This action is irreversible.
              </Text>
              <Button
                title="Delete Account & All Data"
                variant="outline"
                size="md"
                fullWidth
                loading={deleting}
                onPress={() => {
                  setDangerZoneModalOpen(false);
                  setDeleteAccountModalOpen(true);
                }}
                style={styles.deleteAccountBtn}
                textStyle={{ color: colors.error || '#F43F5E' }}
              />
            </View>

            <Button
              title="Close"
              variant="secondary"
              size="md"
              fullWidth
              onPress={() => setDangerZoneModalOpen(false)}
              style={styles.dangerModalDismissBtn}
            />
          </View>
        </View>
      </Modal>

      {/* Account Deletion Modal */}
      <SafeActionModal
        visible={deleteAccountModalOpen}
        onClose={() => setDeleteAccountModalOpen(false)}
        onConfirm={handleConfirmDeleteAccount}
        title="Permanently Delete Account"
        description="This will permanently delete your account, authentication identity, and all personal records. This action is irreversible."
        itemizedWarnings={[
          'All meal photos, nutrition logs, and food item breakdowns',
          'All weight logs, trajectory records, and trend curves',
          'Custom calorie and macro goals, and AI-generated meal plans',
          'Your authentication account and profile data will be permanently removed',
        ]}
        requiredKeyword="DELETE"
        confirmButtonText="Permanently Delete Account"
        requiresEmail={true}
        requiresPassword={false}
        userEmail={user?.email || auth?.currentUser?.email || ''}
        loading={deleting}
      />

      {/* Bulk Data Reset Modal */}
      <SafeActionModal
        visible={resetDataModalOpen}
        onClose={() => setResetDataModalOpen(false)}
        onConfirm={handleConfirmResetData}
        title="Reset Personal Activity Logs"
        description="This will wipe your selected activity logs and restart your history from scratch. Your account and login credentials will remain active."
        itemizedWarnings={[
          'All logged meals, recipes, and food breakdown entries',
          'All weight entries and trend trajectory history',
          'Note: Your account profile, login, and goals will be preserved',
        ]}
        requiredKeyword="RESET"
        confirmButtonText="Reset Log History"
        requiresEmail={true}
        requiresPassword={false}
        userEmail={user?.email || auth?.currentUser?.email || ''}
        loading={resetting}
      />

      {/* Time Picker Modal */}
      <Modal
        visible={editingTimeKey !== null}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setEditingTimeKey(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.timeModalContainer}>
            <Text style={styles.timeModalTitle}>{getLabelForKey(editingTimeKey)}</Text>
            <Text style={styles.timeModalSubtitle}>
              Select a quick preset or enter a custom 24-hour time (HH:MM).
            </Text>

            {/* Quick Presets */}
            <View style={styles.presetsContainer}>
              {getPresetsForKey(editingTimeKey).map((preset) => {
                const isSelected = timePickerValue === preset;
                return (
                  <TouchableOpacity
                    key={preset}
                    style={[styles.presetPill, isSelected && styles.presetPillActive]}
                    onPress={() => setTimePickerValue(preset)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.presetPillText, isSelected && styles.presetPillTextActive]}>
                      {preset}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Custom Input */}
            <View style={styles.customInputContainer}>
              <Text style={styles.customInputLabel}>Custom Time (HH:MM)</Text>
              <TextInput
                style={styles.timeInput}
                value={timePickerValue}
                onChangeText={setTimePickerValue}
                placeholder="HH:MM"
                placeholderTextColor={colors.textSecondary || '#667766'}
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                autoCapitalize="none"
              />
            </View>

            {/* Modal Action Buttons */}
            <View style={styles.modalBtnRow}>
              <Button
                variant="outline"
                size="md"
                title="Cancel"
                onPress={() => setEditingTimeKey(null)}
                style={styles.modalCancelBtn}
              />
              <Button
                variant="primary"
                size="md"
                title="Save Time"
                onPress={handleSaveReminderTime}
                style={styles.modalSaveBtn}
              />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background || '#FAF7F2',
  },
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loaderText: {
    color: colors.textSecondary || '#667766',
    fontSize: 14,
    marginTop: 10,
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surface || '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border || '#E8E2D8',
  },
  backBtn: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'flex-start',
    paddingHorizontal: 4,
  },
  backBtnText: {
    color: colors.primary || '#2E6B34',
    fontSize: 13,
    fontWeight: '600',
  },
  pageTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
  },
  mealPlanBtn: {
    padding: 6,
  },
  mealPlanBtnText: {
    color: colors.textSecondary || '#667766',
    fontSize: 13,
    fontWeight: '600',
  },
  scroll: {
    padding: 16,
    paddingBottom: 140,
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    overflow: 'hidden',
  },
  avatarImage: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  avatarText: {
    color: colors.primary || '#2E6B34',
    fontSize: 20,
    fontWeight: 'bold',
  },
  userInfo: {
    flex: 1,
  },
  userHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  userName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    flex: 1,
  },
  proBadgePill: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  proBadgeText: {
    color: colors.primary || '#2E6B34',
    fontSize: 11,
    fontWeight: 'bold',
  },
  freeBadgePill: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  freeBadgeText: {
    color: colors.textSecondary || '#667766',
    fontSize: 11,
    fontWeight: '600',
  },
  proCrownBadge: {
    backgroundColor: colors.primary || '#2E6B34',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  proCrownBadgeText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  subStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  subBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    flexShrink: 1,
  },
  subBadgePro: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  subBadgeTrial: {
    backgroundColor: colors.infoSubtle || '#EBF3FA',
    borderColor: colors.info || '#3B82C4',
  },
  subBadgeExpired: {
    backgroundColor: colors.dangerSubtle || '#FCEBE8',
    borderColor: colors.danger || '#D95D4E',
  },
  subBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  subBadgeTextPro: {
    color: colors.primary || '#2E6B34',
  },
  subBadgeTextTrial: {
    color: colors.info || '#3B82C4',
  },
  subBadgeTextExpired: {
    color: colors.dangerText || '#C04537',
  },
  upgradeBtnTrigger: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: colors.primary || '#2E6B34',
  },
  upgradeBtnTriggerText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  userPhone: {
    fontSize: 13,
    color: colors.textSecondary || '#667766',
    marginTop: 2,
  },
  activePlanCard: {
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  planBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  planBadge: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  planBadgeText: {
    color: colors.primary || '#2E6B34',
    fontSize: 11,
    fontWeight: 'bold',
  },
  rotationBadgePro: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  rotationBadgeTextPro: {
    color: colors.primary || '#2E6B34',
    fontSize: 11,
    fontWeight: 'bold',
  },
  rotationBadgeReady: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  rotationBadgeTextReady: {
    color: colors.primary || '#2E6B34',
    fontSize: 11,
    fontWeight: 'bold',
  },
  rotationBadgeCooldown: {
    backgroundColor: colors.warningSubtle || '#FCF6E8',
    borderWidth: 1,
    borderColor: colors.warningBorder || 'rgba(223, 160, 53, 0.35)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  rotationBadgeTextCooldown: {
    color: colors.warning || '#DFA035',
    fontSize: 11,
    fontWeight: 'bold',
  },
  planTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 4,
  },
  planTagline: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    marginBottom: 12,
  },
  macroPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 14,
  },
  macroPill: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  macroPillText: {
    color: colors.textPrimary || '#1A241A',
    fontSize: 11,
  },
  actionBtnStack: {
    gap: 8,
  },
  primaryBtn: {
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  generatorBtn: {
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  generatorBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  secondaryBtn: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  secondaryBtnText: {
    color: colors.textPrimary || '#1A241A',
    fontSize: 13,
    fontWeight: '600',
  },
  cooldownHintBox: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    marginTop: 4,
  },
  cooldownHintText: {
    color: colors.textSecondary || '#667766',
    fontSize: 12,
    lineHeight: 17,
  },
  boldText: {
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
  },
  proPerksBtn: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
    marginTop: 4,
  },
  proPerksBtnText: {
    color: colors.primary || '#2E6B34',
    fontSize: 13,
    fontWeight: 'bold',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 10,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  metricCard: {
    width: '48%',
    minHeight: 70,
    justifyContent: 'center',
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  metricLabel: {
    fontSize: 11,
    color: colors.textSecondary || '#667766',
    marginBottom: 4,
  },
  metricValue: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
  },
  card: {
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  weightRow: {
    flexDirection: 'row',
    gap: 10,
  },
  input: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    color: colors.textPrimary || '#1A241A',
    padding: 10,
    fontSize: 14,
  },
  saveBtn: {
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 8,
    paddingHorizontal: 18,
    justifyContent: 'center',
  },
  saveBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  briefingToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  briefingToggleTitle: {
    color: colors.textPrimary || '#1A241A',
    fontSize: 14,
    fontWeight: '700',
  },
  briefingToggleSub: {
    color: colors.textSecondary || '#667766',
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
  briefingOptions: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border || '#E8E2D8',
  },
  briefingOptionLabel: {
    color: colors.textSecondary || '#667766',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  frequencyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  frequencyPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  frequencyPillActive: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderColor: colors.primary || '#2E6B34',
  },
  frequencyPillText: {
    color: colors.textSecondary || '#667766',
    fontSize: 12,
    fontWeight: '600',
  },
  frequencyPillTextActive: {
    color: colors.primary || '#2E6B34',
    fontWeight: '700',
  },
  accountSection: {
    marginTop: 20,
    gap: 12,
  },
  logoutBtn: {
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  logoutBtnText: {
    color: colors.textPrimary || '#1A241A',
    fontSize: 14,
    fontWeight: '700',
  },
  dangerZoneTrigger: {
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerZoneTriggerText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary || '#667766',
    textDecorationLine: 'underline',
  },
  dangerModalContainer: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(217, 93, 78, 0.35)',
    padding: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
  },
  dangerModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  dangerModalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
  },
  dangerModalSubtitle: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    marginTop: 3,
    lineHeight: 16,
  },
  dangerModalCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerModalCloseText: {
    color: colors.textSecondary || '#667766',
    fontSize: 14,
    fontWeight: '700',
  },
  dangerActionBlock: {
    marginVertical: 4,
  },
  dangerActionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 4,
  },
  dangerActionDesc: {
    fontSize: 11,
    color: colors.textSecondary || '#667766',
    marginBottom: 10,
    lineHeight: 16,
  },
  dangerDivider: {
    height: 1,
    backgroundColor: colors.border || '#E8E2D8',
    marginVertical: 12,
  },
  dangerModalDismissBtn: {
    marginTop: 14,
  },
  resetLogsBtn: {
    borderColor: colors.warning || '#DFA035',
    marginBottom: 6,
  },
  deleteAccountBtn: {
    backgroundColor: colors.dangerSubtle || '#FCEBE8',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(217, 93, 78, 0.35)',
    marginTop: 6,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 8,
    gap: 8,
  },
  sectionTitleWithIcon: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    letterSpacing: 0.3,
  },
  notificationCard: {
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    padding: 16,
    marginBottom: 16,
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  settingTextContainer: {
    flex: 1,
    marginRight: 12,
  },
  settingHeaderWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  settingTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
  },
  settingSubtitle: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    marginTop: 3,
    lineHeight: 16,
  },
  settingDivider: {
    height: 1,
    backgroundColor: colors.border || '#E8E2D8',
    marginVertical: 14,
  },
  mealTimesContainer: {
    marginTop: 10,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  subSectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary || '#667766',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  mealTimeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
  },
  mealTimeItem: {
    width: '48%',
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  mealTimeLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 6,
  },
  mealDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  mealTimeName: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary || '#1A241A',
  },
  timePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  timePillText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    letterSpacing: 0.5,
  },
  streakTimeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 8,
  },
  streakTimeLabel: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    fontWeight: '600',
  },
  testDispatchSection: {
    marginTop: 4,
  },
  testNotificationBtn: {
    marginBottom: 6,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderColor: colors.border || '#E8E2D8',
  },
  testNotificationHint: {
    fontSize: 11,
    color: colors.textSecondary || '#667766',
    textAlign: 'center',
    lineHeight: 15,
  },
  feedbackBanner: {
    marginTop: 10,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  feedbackBannerSuccess: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderColor: colors.primary || '#2E6B34',
  },
  feedbackBannerError: {
    backgroundColor: colors.dangerSubtle || '#FCEBE8',
    borderColor: colors.danger || '#D95D4E',
  },
  feedbackBannerInfo: {
    backgroundColor: colors.infoSubtle || '#EBF3FA',
    borderColor: colors.info || '#3B82C4',
  },
  feedbackBannerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  feedbackBannerText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  feedbackBannerTextSuccess: {
    color: colors.primary || '#2E6B34',
  },
  feedbackBannerTextError: {
    color: colors.dangerText || '#C04537',
  },
  feedbackBannerTextInfo: {
    color: colors.info || '#3B82C4',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.surfaceOverlay || 'rgba(24, 38, 25, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  timeModalContainer: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    padding: 20,
  },
  timeModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 4,
  },
  timeModalSubtitle: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    marginBottom: 16,
    lineHeight: 16,
  },
  presetsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  presetPill: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  presetPillActive: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderColor: colors.primary || '#2E6B34',
  },
  presetPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary || '#667766',
  },
  presetPillTextActive: {
    color: colors.primary || '#2E6B34',
    fontWeight: '700',
  },
  customInputContainer: {
    marginBottom: 20,
  },
  customInputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary || '#667766',
    marginBottom: 6,
  },
  timeInput: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary || '#1A241A',
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  modalCancelBtn: {
    flex: 1,
  },
  modalSaveBtn: {
    flex: 1,
  },
  billingCard: {
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  billingHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  billingTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
  },
  billingStatusLine: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    marginTop: 2,
  },
  billingTierPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  billingTierPillPro: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  billingTierPillTrial: {
    backgroundColor: colors.infoSubtle || '#EBF3FA',
    borderColor: colors.info || '#3B82C4',
  },
  billingTierPillExpired: {
    backgroundColor: colors.dangerSubtle || '#FCEBE8',
    borderColor: colors.danger || '#D95D4E',
  },
  billingTierPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  billingTierPillTextPro: {
    color: colors.primary || '#2E6B34',
  },
  billingTierPillTextTrial: {
    color: colors.info || '#3B82C4',
  },
  billingTierPillTextExpired: {
    color: colors.dangerText || '#C04537',
  },
  billingMetaBox: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    gap: 8,
    marginBottom: 12,
  },
  billingMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  billingMetaLabel: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    fontWeight: '500',
  },
  billingMetaValue: {
    fontSize: 12,
    color: colors.textPrimary || '#1A241A',
    fontWeight: '700',
  },
  billingActionsColumn: {
    gap: 8,
  },
  billingPrimaryBtn: {
    minHeight: 48,
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  billingPrimaryBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  billingSecondaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  billingSecondaryBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  billingSecondaryBtnText: {
    color: colors.primary || '#2E6B34',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
});

