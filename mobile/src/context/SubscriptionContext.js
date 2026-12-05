import React, {
  createContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createIdempotencyKey,
  getSubscriptionStatus,
  setOnTrialExpiredHandler,
  verifyGooglePlayPurchase,
} from '../services/api';
import {
  ensurePlayConnection,
  isGooglePlayBillingAvailable,
  restorePlayPurchases,
  subscribeToBillingIssues,
  subscribeToPurchaseEvents,
} from '../services/googlePlayBilling';

const PAID_TIERS = new Set(['pro', 'premium', 'lifetime']);
const INACTIVE_SUBSCRIPTION_STATUSES = new Set([
  'expired',
  'trial_expired',
  'revoked',
  'on_hold',
  'paused',
  'suspended',
  'account_hold',
]);
const AUTO_RESTORE_THROTTLE_MS = 60_000;

export const FAIL_CLOSED_FALLBACK_SUBSCRIPTION = Object.freeze({
  subStatus: null,
  loading: false,
  subResolved: false,
  hasAccess: false,
  isTrialActive: false,
  isPro: false,
  isExpired: false,
  isSuspended: false,
  billingIssue: null,
  canUsePlayBilling: false,
  ownsPlayListeners: false,
  daysRemaining: 0,
  trialDaysRemaining: 0,
  hoursRemaining: 0,
  trialHoursRemaining: 0,
  subscriptionTier: null,
  subscriptionStatus: null,
  subscriptionExpiresAt: null,
  trialEndsAt: null,
  refreshSubscription: async () => null,
  recoverPlayPurchases: async () => ({ restored: false, count: 0 }),
  subscribePlayFeedback: () => () => {},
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
  const subStatusLower = status.subscription_status
    ? String(status.subscription_status).toLowerCase()
    : '';
  if (subStatusLower && INACTIVE_SUBSCRIPTION_STATUSES.has(subStatusLower)) {
    return false;
  }
  if (typeof status.has_active_subscription === 'boolean') {
    return status.has_active_subscription;
  }
  const tier = status.subscription_tier
    ? String(status.subscription_tier).toLowerCase()
    : '';
  return PAID_TIERS.has(tier);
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
  const [billingIssue, setBillingIssue] = useState(null);

  const canUsePlayBilling =
    Platform.OS === 'android' && isGooglePlayBillingAvailable();

  const activeUserIdRef = useRef(userId);
  activeUserIdRef.current = userId;

  const requestSeqRef = useRef(0);
  const inFlightRef = useRef(null);
  const playFeedbackListenersRef = useRef(new Set());
  const lastAutoRestoreAtRef = useRef(0);
  const autoRestoreInFlightRef = useRef(null);
  const appStateRef = useRef(AppState.currentState || 'active');
  const isProRef = useRef(false);

  const subscribePlayFeedback = useCallback((listener) => {
    if (typeof listener !== 'function') {
      return () => {};
    }
    playFeedbackListenersRef.current.add(listener);
    return () => {
      playFeedbackListenersRef.current.delete(listener);
    };
  }, []);

  const emitPlayFeedback = useCallback((event) => {
    for (const listener of playFeedbackListenersRef.current) {
      try {
        listener(event);
      } catch (_err) {
        // Ignore subscriber errors
      }
    }
  }, []);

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

  const recoverPlayPurchases = useCallback(
    async ({ force = false, onlyUnacknowledged = undefined } = {}) => {
      const targetUserId = activeUserIdRef.current;
      if (
        !canUsePlayBilling ||
        targetUserId === null ||
        targetUserId === undefined
      ) {
        return { restored: false, count: 0 };
      }

      if (autoRestoreInFlightRef.current) {
        return autoRestoreInFlightRef.current;
      }

      const now = Date.now();
      if (!force && now - lastAutoRestoreAtRef.current < AUTO_RESTORE_THROTTLE_MS) {
        return { restored: false, count: 0, throttled: true };
      }

      lastAutoRestoreAtRef.current = now;
      const useOnlyUnack =
        typeof onlyUnacknowledged === 'boolean'
          ? onlyUnacknowledged
          : isProRef.current;

      const task = (async () => {
        try {
          const res = await restorePlayPurchases(
            (purchase) =>
              verifyGooglePlayPurchase(
                purchase,
                createIdempotencyKey('gp_restore')
              ),
            { onlyUnacknowledged: useOnlyUnack }
          );

          if (activeUserIdRef.current !== targetUserId) {
            return { restored: false, count: 0 };
          }

          if (res?.isSuspended) {
            const suspendedIssue = res.suspendedPurchases?.[0] || {
              isSuspended: true,
              isSuspendedAndroid: true,
            };
            setBillingIssue(suspendedIssue);
            await refreshSubscription({ force: true });
            if (activeUserIdRef.current === targetUserId) {
              emitPlayFeedback({
                type: 'billing-issue',
                purchase: suspendedIssue,
              });
            }
          }

          if (res?.restored) {
            setBillingIssue(null);
            await reconcileCachedUserSubscription({
              has_active_subscription: true,
              subscription_tier: res?.result?.subscription_tier || 'pro',
            });
            await refreshSubscription({ force: true });
            if (activeUserIdRef.current === targetUserId) {
              emitPlayFeedback({ type: 'restored', result: res });
            }
          }

          return res || { restored: false, count: 0 };
        } catch (_err) {
          return { restored: false, count: 0 };
        } finally {
          if (autoRestoreInFlightRef.current === task) {
            autoRestoreInFlightRef.current = null;
          }
        }
      })();

      autoRestoreInFlightRef.current = task;
      return task;
    },
    [canUsePlayBilling, refreshSubscription, emitPlayFeedback]
  );

  // Reset and fetch whenever authenticated user identity changes
  useEffect(() => {
    requestSeqRef.current += 1;
    inFlightRef.current = null;
    lastAutoRestoreAtRef.current = 0;
    autoRestoreInFlightRef.current = null;
    setSubStatus(null);
    setResolvedUserId(null);
    setShowUpgradeModal(false);
    setPaywallReason(null);
    setBillingIssue(null);

    if (!hasUser) {
      setLoading(false);
      return;
    }

    setLoading(true);
    void refreshSubscription({ force: true });
    if (canUsePlayBilling) {
      void recoverPlayPurchases({ force: true, onlyUnacknowledged: false });
    }
  }, [hasUser, userId, canUsePlayBilling, refreshSubscription, recoverPlayPurchases]);

  // App-root Google Play Billing purchase & billing-issue listeners
  useEffect(() => {
    if (!hasUser || !canUsePlayBilling) {
      return undefined;
    }

    const mountedUserId = userId;
    void ensurePlayConnection().catch(() => {});

    const unsubPurchase = subscribeToPurchaseEvents({
      verifyPurchase: (purchase) =>
        verifyGooglePlayPurchase(purchase, createIdempotencyKey('gp_verify')),
      onPurchased: async (normalized, verifyRes) => {
        if (activeUserIdRef.current !== mountedUserId) {
          return;
        }
        setBillingIssue(null);
        await reconcileCachedUserSubscription({
          has_active_subscription: true,
          subscription_tier: verifyRes?.subscription_tier || 'pro',
        });
        await refreshSubscription({ force: true });
        if (activeUserIdRef.current !== mountedUserId) {
          return;
        }
        emitPlayFeedback({
          type: 'purchased',
          purchase: normalized,
          verifyRes,
        });
      },
      onPending: (pending) => {
        if (activeUserIdRef.current !== mountedUserId) {
          return;
        }
        if (pending?.isSuspended) {
          setBillingIssue(pending);
          void refreshSubscription({ force: true });
          emitPlayFeedback({ type: 'billing-issue', purchase: pending });
        } else {
          emitPlayFeedback({ type: 'pending', purchase: pending });
        }
      },
      onCancelled: (payload) => {
        if (activeUserIdRef.current !== mountedUserId) {
          return;
        }
        emitPlayFeedback({ type: 'cancelled', payload });
      },
      onError: (err) => {
        if (activeUserIdRef.current !== mountedUserId) {
          return;
        }
        emitPlayFeedback({ type: 'error', error: err });
      },
    });

    const unsubBillingIssue = subscribeToBillingIssues((issue) => {
      if (activeUserIdRef.current !== mountedUserId) {
        return;
      }
      const normalizedIssue = issue || {
        isSuspended: true,
        isSuspendedAndroid: true,
      };
      setBillingIssue(normalizedIssue);
      void refreshSubscription({ force: true });
      emitPlayFeedback({
        type: 'billing-issue',
        purchase: normalizedIssue,
      });
    });

    return () => {
      unsubPurchase?.();
      unsubBillingIssue?.();
    };
  }, [
    hasUser,
    userId,
    canUsePlayBilling,
    refreshSubscription,
    emitPlayFeedback,
  ]);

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
    appStateRef.current = AppState.currentState || 'active';
    const subscription = AppState.addEventListener('change', (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;
      if (
        nextState === 'active' &&
        prevState !== 'active' &&
        activeUserIdRef.current !== null &&
        activeUserIdRef.current !== undefined
      ) {
        void refreshSubscription({ force: true });
        void recoverPlayPurchases({ force: false });
      }
    });

    return () => {
      subscription?.remove?.();
    };
  }, [refreshSubscription, recoverPlayPurchases]);

  const openUpgradeModal = useCallback((reason = null) => {
    setPaywallReason(reason);
    setShowUpgradeModal(true);
  }, []);

  const closeUpgradeModal = useCallback(() => {
    setShowUpgradeModal(false);
    setPaywallReason(null);
  }, []);

  const isPro = Boolean(subResolved && isPaidStatus(subStatus));
  isProRef.current = isPro;
  const subStateLower = String(subStatus?.subscription_status || '').toLowerCase();
  const isBackendSuspended =
    Boolean(subStatus?.is_suspended) ||
    subStateLower === 'on_hold' ||
    subStateLower === 'account_hold' ||
    subStateLower === 'suspended';
  const isSuspended = Boolean(!isPro && (isBackendSuspended || billingIssue));

  useEffect(() => {
    if (isPro && billingIssue) {
      setBillingIssue(null);
    }
  }, [isPro, billingIssue]);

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
      isSuspended,
      billingIssue,
      canUsePlayBilling,
      ownsPlayListeners: true,
      daysRemaining,
      trialDaysRemaining: daysRemaining,
      hoursRemaining,
      trialHoursRemaining: hoursRemaining,
      subscriptionTier,
      subscriptionStatus,
      subscriptionExpiresAt,
      trialEndsAt,
      refreshSubscription,
      recoverPlayPurchases,
      subscribePlayFeedback,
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
      isSuspended,
      billingIssue,
      canUsePlayBilling,
      daysRemaining,
      hoursRemaining,
      subscriptionTier,
      subscriptionStatus,
      subscriptionExpiresAt,
      trialEndsAt,
      refreshSubscription,
      recoverPlayPurchases,
      subscribePlayFeedback,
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
