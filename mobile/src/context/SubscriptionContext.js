import React, {
  createContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getSubscriptionStatus,
  setOnTrialExpiredHandler,
} from '../services/api';

const PAID_TIERS = new Set(['pro', 'premium', 'lifetime']);

export const FAIL_CLOSED_FALLBACK_SUBSCRIPTION = Object.freeze({
  subStatus: null,
  loading: false,
  subResolved: false,
  hasAccess: false,
  isTrialActive: false,
  isPro: false,
  isExpired: false,
  daysRemaining: 0,
  trialDaysRemaining: 0,
  hoursRemaining: 0,
  trialHoursRemaining: 0,
  subscriptionTier: null,
  subscriptionStatus: null,
  subscriptionExpiresAt: null,
  trialEndsAt: null,
  refreshSubscription: async () => null,
  requireAccess: () => false,
  showUpgradeModal: false,
  isPaywallOpen: false,
  setShowUpgradeModal: () => {},
  openUpgradeModal: () => {},
  openPaywall: () => {},
  closeUpgradeModal: () => {},
  closePaywall: () => {},
  paywallReason: null,
  handleApiError: () => false,
});

export const SubscriptionContext = createContext(null);

function isPaidStatus(status) {
  if (!status || typeof status !== 'object') {
    return false;
  }
  const tier = status.subscription_tier
    ? String(status.subscription_tier).toLowerCase()
    : '';
  return Boolean(status.has_active_subscription || PAID_TIERS.has(tier));
}

async function reconcileCachedUserSubscription(data) {
  try {
    const raw = await AsyncStorage.getItem('fitscan_user');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;

    const paid = isPaidStatus(data);
    const nextTier = paid
      ? data?.subscription_tier || 'pro'
      : data?.subscription_tier || 'expired';
    const nextActive = paid;

    const prevTier = parsed.subscription_tier ?? null;
    const prevActive = Boolean(parsed.is_subscription_active);

    if (prevTier !== nextTier || prevActive !== nextActive) {
      parsed.subscription_tier = nextTier;
      parsed.is_subscription_active = nextActive;
      await AsyncStorage.setItem('fitscan_user', JSON.stringify(parsed));
    }
  } catch (err) {
    // Ignore storage reconciliation errors
  }
}

export function SubscriptionProvider({ user = null, children }) {
  const userId = user?.id ?? null;
  const hasUser = userId !== null && userId !== undefined;

  const [subStatus, setSubStatus] = useState(null);
  const [resolvedUserId, setResolvedUserId] = useState(null);
  const [loading, setLoading] = useState(hasUser);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [paywallReason, setPaywallReason] = useState(null);

  const activeUserIdRef = useRef(userId);
  activeUserIdRef.current = userId;

  const requestSeqRef = useRef(0);
  const inFlightRef = useRef(null);

  const subResolved = Boolean(hasUser && resolvedUserId === userId);

  const refreshSubscription = useCallback(async ({ force = false } = {}) => {
    const targetUserId = activeUserIdRef.current;
    if (targetUserId === null || targetUserId === undefined) {
      return null;
    }

    if (!force && inFlightRef.current) {
      return inFlightRef.current;
    }

    const seq = ++requestSeqRef.current;
    setLoading(true);

    const task = (async () => {
      try {
        const token = await AsyncStorage.getItem('fitscan_token').catch(() => null);
        if (!token) {
          if (
            seq === requestSeqRef.current &&
            activeUserIdRef.current === targetUserId
          ) {
            setSubStatus(null);
            setResolvedUserId(targetUserId);
          }
          return null;
        }

        const data = await getSubscriptionStatus();
        if (
          seq !== requestSeqRef.current ||
          activeUserIdRef.current !== targetUserId
        ) {
          return null;
        }

        setSubStatus(data || null);
        setResolvedUserId(targetUserId);
        if (data) {
          await reconcileCachedUserSubscription(data);
        }
        return data || null;
      } catch (err) {
        if (
          seq === requestSeqRef.current &&
          activeUserIdRef.current === targetUserId
        ) {
          // Fail closed: never synthesize access on network/server failure
          setSubStatus(null);
          setResolvedUserId(targetUserId);
        }
        return null;
      } finally {
        if (
          seq === requestSeqRef.current &&
          activeUserIdRef.current === targetUserId
        ) {
          setLoading(false);
        }
        if (inFlightRef.current === task) {
          inFlightRef.current = null;
        }
      }
    })();

    inFlightRef.current = task;
    return task;
  }, []);

  // Reset and fetch whenever authenticated user identity changes
  useEffect(() => {
    requestSeqRef.current += 1;
    inFlightRef.current = null;
    setSubStatus(null);
    setResolvedUserId(null);
    setShowUpgradeModal(false);
    setPaywallReason(null);

    if (!hasUser) {
      setLoading(false);
      return;
    }

    setLoading(true);
    void refreshSubscription({ force: true });
  }, [hasUser, userId, refreshSubscription]);

  // Global 402 TRIAL_EXPIRED listener from api.js
  useEffect(() => {
    const unsubscribe = setOnTrialExpiredHandler((event) => {
      const eventUserId = activeUserIdRef.current;
      if (eventUserId === null || eventUserId === undefined) {
        return;
      }
      if (activeUserIdRef.current === eventUserId) {
        setPaywallReason(
          event?.error?.message ||
            'Your 7-day free trial has ended. Upgrade to continue.'
        );
        setShowUpgradeModal(true);
      }
      const refreshPromise = refreshSubscription({ force: true });
      const triggeredSeq = requestSeqRef.current;
      void refreshPromise.then((fresh) => {
        if (
          !fresh &&
          eventUserId !== null &&
          eventUserId !== undefined &&
          activeUserIdRef.current === eventUserId &&
          requestSeqRef.current === triggeredSeq
        ) {
          setSubStatus({
            is_trial_active: false,
            trial_days_remaining: 0,
            trial_hours_remaining: 0,
            trial_ends_at: null,
            has_active_subscription: false,
            subscription_tier: 'expired',
            subscription_status: 'trial_expired',
            subscription_expires_at: null,
            can_access_premium: false,
          });
        }
      });
    });

    return () => {
      unsubscribe?.();
    };
  }, [refreshSubscription]);

  // Refresh subscription state when returning to foreground
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (
        nextState === 'active' &&
        activeUserIdRef.current !== null &&
        activeUserIdRef.current !== undefined
      ) {
        void refreshSubscription({ force: true });
      }
    });

    return () => {
      subscription?.remove?.();
    };
  }, [refreshSubscription]);

  const openUpgradeModal = useCallback((reason = null) => {
    setPaywallReason(reason);
    setShowUpgradeModal(true);
  }, []);

  const closeUpgradeModal = useCallback(() => {
    setShowUpgradeModal(false);
    setPaywallReason(null);
  }, []);

  const isPro = Boolean(subResolved && isPaidStatus(subStatus));
  const isTrialActive = Boolean(
    subResolved && subStatus && !isPro && subStatus.is_trial_active
  );
  const hasAccess = Boolean(
    subResolved &&
      subStatus &&
      (typeof subStatus.can_access_premium === 'boolean'
        ? subStatus.can_access_premium
        : isPro || isTrialActive)
  );
  const isExpired = Boolean(subResolved && !hasAccess);

  const daysRemaining = subStatus
    ? Number(subStatus.trial_days_remaining ?? 0)
    : 0;
  const hoursRemaining = subStatus
    ? Number(subStatus.trial_hours_remaining ?? 0)
    : 0;
  const subscriptionTier = subStatus?.subscription_tier ?? null;
  const subscriptionStatus = subStatus?.subscription_status ?? null;
  const subscriptionExpiresAt = subStatus?.subscription_expires_at ?? null;
  const trialEndsAt = subStatus?.trial_ends_at ?? null;

  const requireAccess = useCallback(
    (reason = null) => {
      if (hasAccess) {
        return true;
      }
      openUpgradeModal(
        reason || 'Your 7-day free trial has ended. Upgrade to continue.'
      );
      return false;
    },
    [hasAccess, openUpgradeModal]
  );

  const handleApiError = useCallback(
    (err, reason = null) => {
      if (err?.status === 402 || err?.code === 'TRIAL_EXPIRED') {
        openUpgradeModal(
          reason ||
            err?.message ||
            'Your 7-day free trial has ended. Upgrade to continue.'
        );
        void refreshSubscription({ force: true });
        return true;
      }
      return false;
    },
    [openUpgradeModal, refreshSubscription]
  );

  const contextValue = useMemo(
    () => ({
      subStatus,
      loading,
      subResolved,
      hasAccess,
      isTrialActive,
      isPro,
      isExpired,
      daysRemaining,
      trialDaysRemaining: daysRemaining,
      hoursRemaining,
      trialHoursRemaining: hoursRemaining,
      subscriptionTier,
      subscriptionStatus,
      subscriptionExpiresAt,
      trialEndsAt,
      refreshSubscription,
      requireAccess,
      showUpgradeModal,
      isPaywallOpen: showUpgradeModal,
      setShowUpgradeModal,
      openUpgradeModal,
      openPaywall: openUpgradeModal,
      closeUpgradeModal,
      closePaywall: closeUpgradeModal,
      paywallReason,
      handleApiError,
    }),
    [
      subStatus,
      loading,
      subResolved,
      hasAccess,
      isTrialActive,
      isPro,
      isExpired,
      daysRemaining,
      hoursRemaining,
      subscriptionTier,
      subscriptionStatus,
      subscriptionExpiresAt,
      trialEndsAt,
      refreshSubscription,
      requireAccess,
      showUpgradeModal,
      openUpgradeModal,
      closeUpgradeModal,
      paywallReason,
      handleApiError,
    ]
  );

  return (
    <SubscriptionContext.Provider value={contextValue}>
      {children}
    </SubscriptionContext.Provider>
  );
}

export default SubscriptionContext;
