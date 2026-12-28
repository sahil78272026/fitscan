"use client";

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
  getSubscriptionStatus,
  setOnTrialExpiredHandler,
} from "@/lib/api";
import ProUpgradeModal from "@/components/ProUpgradeModal";
import ProCelebrationModal from "@/components/ProCelebrationModal";
import { AlertTriangleIcon, CloseIcon, RefreshIcon } from "@/components/ui/Icons";

const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.fitscan.wellness";

function getTodayDateKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const PAID_TIERS = new Set([
  "pro",
  "pro_monthly",
  "pro_annual",
  "monthly",
  "annual",
  "premium",
  "lifetime",
]);

const INACTIVE_SUBSCRIPTION_STATUSES = new Set([
  "expired",
  "trial_expired",
  "revoked",
  "on_hold",
  "paused",
  "suspended",
  "account_hold",
]);

const SKIP_SUB_FETCH_ROUTES = new Set([
  "/welcome",
  "/login",
  "/privacy",
  "/delete-account",
]);

const HARD_WALL_WORKSPACE_ROUTES = new Set([
  "/",
  "/meal-plan",
  "/progress",
  "/scan",
  "/activity",
  "/streak",
]);

export const FAIL_CLOSED_FALLBACK_SUBSCRIPTION = Object.freeze({
  subStatus: null,
  loading: false,
  subResolved: false,
  subError: null,
  hasAccess: false,
  isTrialActive: false,
  isPro: false,
  isExpired: false,
  isSuspended: false,
  billingIssue: null,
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
  justUpgradedCelebration: false,
  triggerUpgradeCelebration: () => {},
  dismissUpgradeCelebration: () => {},
  paywallReason: null,
  handleApiError: () => false,
});

export const SubscriptionContext = createContext(null);

function isPaidStatus(status) {
  if (!status || typeof status !== "object") return false;
  const subStatusLower = status.subscription_status
    ? String(status.subscription_status).toLowerCase()
    : "";
  if (subStatusLower && INACTIVE_SUBSCRIPTION_STATUSES.has(subStatusLower)) {
    return false;
  }
  if (typeof status.has_active_subscription === "boolean") {
    return status.has_active_subscription;
  }
  const tier = status.subscription_tier
    ? String(status.subscription_tier).toLowerCase()
    : "";
  return PAID_TIERS.has(tier);
}

function reconcileCachedUserSubscription(data) {
  if (typeof window === "undefined" || !data) return;
  try {
    const raw = localStorage.getItem("fitscan_user");
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return;
    const paid = isPaidStatus(data);
    const nextTier = paid
      ? data.subscription_tier || "pro"
      : data.subscription_tier || "expired";
    const nextActive = paid;
    if (
      parsed.subscription_tier !== nextTier ||
      Boolean(parsed.is_subscription_active) !== nextActive
    ) {
      parsed.subscription_tier = nextTier;
      parsed.is_subscription_active = nextActive;
      localStorage.setItem("fitscan_user", JSON.stringify(parsed));
    }
  } catch {
    // Ignore storage errors
  }
}

export function SubscriptionProvider({ children }) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const { user, token, isAuthenticated, loading: authLoading, logout } = useAuth();
  const userId = user?.id ?? user?.email ?? null;
  const shouldSkipRoute = SKIP_SUB_FETCH_ROUTES.has(pathname);
  const canFetch = Boolean(!authLoading && isAuthenticated && token && userId && !shouldSkipRoute);

  const [subStatus, setSubStatus] = useState(null);
  const [resolvedUserId, setResolvedUserId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [subError, setSubError] = useState(null);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [justUpgradedCelebration, setJustUpgradedCelebration] = useState(false);
  const [paywallReason, setPaywallReason] = useState(null);
  const [dismissedNudgeKey, setDismissedNudgeKey] = useState(null);

  const activeUserIdRef = useRef(userId);
  const requestSeqRef = useRef(0);
  const inFlightRef = useRef(null);

  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  const todayDateKey = getTodayDateKey();
  const nudgeStorageKey = userId ? `fitscan_web_app_nudge_date_${userId}` : null;
  let nudgeDismissedToday = !userId || typeof window === "undefined";
  if (!nudgeDismissedToday) {
    if (dismissedNudgeKey === `${userId}:${todayDateKey}`) {
      nudgeDismissedToday = true;
    } else {
      try {
        nudgeDismissedToday =
          localStorage.getItem(nudgeStorageKey) === todayDateKey;
      } catch {
        nudgeDismissedToday = false;
      }
    }
  }

  const dismissAppNudgeForToday = useCallback(() => {
    if (!userId) return;
    const today = getTodayDateKey();
    setDismissedNudgeKey(`${userId}:${today}`);
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(`fitscan_web_app_nudge_date_${userId}`, today);
    } catch {
      // Ignore storage failures
    }
  }, [userId]);

  const subResolved = Boolean(canFetch && resolvedUserId === userId);

  const refreshSubscription = useCallback(
    async ({ force = false } = {}) => {
      const targetUserId = activeUserIdRef.current;
      if (!targetUserId || SKIP_SUB_FETCH_ROUTES.has(pathname)) {
        return null;
      }

      if (!force && inFlightRef.current) {
        return inFlightRef.current;
      }

      const seq = ++requestSeqRef.current;
      setLoading(true);
      setSubError(null);

      const task = (async () => {
        try {
          const savedToken =
            typeof window !== "undefined" ? localStorage.getItem("fitscan_token") : null;
          if (!savedToken) {
            if (seq === requestSeqRef.current && activeUserIdRef.current === targetUserId) {
              setSubStatus(null);
              setResolvedUserId(targetUserId);
              setSubError(null);
            }
            return null;
          }

          const data = await getSubscriptionStatus();
          if (seq !== requestSeqRef.current || activeUserIdRef.current !== targetUserId) {
            return null;
          }

          setSubStatus(data || null);
          setResolvedUserId(targetUserId);
          setSubError(null);
          if (data) {
            reconcileCachedUserSubscription(data);
          }
          return data || null;
        } catch (err) {
          if (seq === requestSeqRef.current && activeUserIdRef.current === targetUserId) {
            // Keep subStatus untouched if transient error occurs, mark subError separately
            setSubError(
              err?.message || "Unable to verify membership status. Check your connection."
            );
            setResolvedUserId(targetUserId);
          }
          return null;
        } finally {
          if (seq === requestSeqRef.current && activeUserIdRef.current === targetUserId) {
            setLoading(false);
          }
          if (inFlightRef.current === task) {
            inFlightRef.current = null;
          }
        }
      })();

      inFlightRef.current = task;
      return task;
    },
    [pathname]
  );

  useEffect(() => {
    let active = true;
    requestSeqRef.current += 1;
    inFlightRef.current = null;

    if (!canFetch) {
      Promise.resolve().then(() => {
        if (!active) return;
        if (!isAuthenticated) {
          setSubStatus(null);
          setResolvedUserId(null);
          setSubError(null);
          setShowUpgradeModal(false);
          setPaywallReason(null);
        }
        setLoading(false);
      });
      return () => {
        active = false;
      };
    }

    Promise.resolve().then(() => {
      if (!active) return;
      void refreshSubscription({ force: true });
    });

    return () => {
      active = false;
    };
  }, [canFetch, isAuthenticated, userId, refreshSubscription]);

  // Global 402 TRIAL_EXPIRED listener
  useEffect(() => {
    const unsubscribe = setOnTrialExpiredHandler((event) => {
      if (!activeUserIdRef.current) return;
      setPaywallReason(
        event?.error?.message ||
          "Your 7-day free trial has ended. Download the CoreControl app to continue or upgrade."
      );
      setShowUpgradeModal(true);
      void refreshSubscription({ force: true });
    });
    return () => {
      unsubscribe?.();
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

  const triggerUpgradeCelebration = useCallback(() => {
    setJustUpgradedCelebration(true);
  }, []);

  const dismissUpgradeCelebration = useCallback(() => {
    setJustUpgradedCelebration(false);
  }, []);

  const isPro = Boolean(subResolved && !subError && isPaidStatus(subStatus));
  const subStateLower = String(subStatus?.subscription_status || "").toLowerCase();
  const isSuspended = Boolean(
    !isPro &&
      (Boolean(subStatus?.is_suspended) ||
        subStateLower === "on_hold" ||
        subStateLower === "account_hold" ||
        subStateLower === "suspended")
  );
  const isTrialActive = Boolean(subResolved && !subError && subStatus && !isPro && subStatus.is_trial_active);
  const hasAccess = Boolean(
    !subResolved ||
      subError ||
      (subStatus &&
        (typeof subStatus.can_access_premium === "boolean"
          ? subStatus.can_access_premium
          : isPro || isTrialActive))
  );
  const isExpired = Boolean(subResolved && !subError && !hasAccess);

  const daysRemaining = subStatus ? Number(subStatus.trial_days_remaining ?? 0) : 0;
  const hoursRemaining = subStatus ? Number(subStatus.trial_hours_remaining ?? 0) : 0;
  const subscriptionTier = subStatus?.subscription_tier ?? null;
  const subscriptionStatus = subStatus?.subscription_status ?? null;
  const subscriptionExpiresAt = subStatus?.subscription_expires_at ?? null;
  const trialEndsAt = subStatus?.trial_ends_at ?? null;

  const requireAccess = useCallback(
    (reason = null) => {
      if (hasAccess && !isExpired) {
        return true;
      }
      openUpgradeModal(
        reason ||
          "Your 7-day free trial has ended. Download the CoreControl app to continue or upgrade."
      );
      return false;
    },
    [hasAccess, isExpired, openUpgradeModal]
  );

  const handleApiError = useCallback(
    (err, reason = null) => {
      if (err?.status === 402 || err?.code === "TRIAL_EXPIRED") {
        openUpgradeModal(
          reason ||
            err?.message ||
            "Your 7-day free trial has ended. Download the CoreControl app to continue or upgrade."
        );
        void refreshSubscription({ force: true });
        return true;
      }
      return false;
    },
    [openUpgradeModal, refreshSubscription]
  );

  const isWorkspaceRoute = HARD_WALL_WORKSPACE_ROUTES.has(pathname);
  const hardWallActive = Boolean(
    canFetch &&
      isWorkspaceRoute &&
      subResolved &&
      !subError &&
      subStatus &&
      !hasAccess
  );

  const handleSignOut = useCallback(() => {
    setShowUpgradeModal(false);
    logout();
    router.replace("/login");
  }, [logout, router]);

  const contextValue = useMemo(
    () => ({
      subStatus,
      loading: authLoading || loading,
      subResolved,
      subError,
      hasAccess,
      isTrialActive,
      isPro,
      isExpired,
      isSuspended,
      billingIssue: null,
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
      justUpgradedCelebration,
      triggerUpgradeCelebration,
      dismissUpgradeCelebration,
      paywallReason,
      handleApiError,
    }),
    [
      subStatus,
      authLoading,
      loading,
      subResolved,
      subError,
      hasAccess,
      isTrialActive,
      isPro,
      isExpired,
      isSuspended,
      daysRemaining,
      hoursRemaining,
      subscriptionTier,
      subscriptionStatus,
      subscriptionExpiresAt,
      trialEndsAt,
      refreshSubscription,
      requireAccess,
      showUpgradeModal,
      justUpgradedCelebration,
      openUpgradeModal,
      closeUpgradeModal,
      triggerUpgradeCelebration,
      dismissUpgradeCelebration,
      paywallReason,
      handleApiError,
    ]
  );

  const showTrialAppNudge = Boolean(
    canFetch &&
      isWorkspaceRoute &&
      subResolved &&
      !subError &&
      isTrialActive &&
      !isPro &&
      !hardWallActive &&
      !nudgeDismissedToday
  );

  return (
    <SubscriptionContext.Provider value={contextValue}>
      {canFetch && subError && isWorkspaceRoute ? (
        <div
          role="alert"
          style={{
            position: "sticky",
            top: 0,
            zIndex: 50,
            background: "var(--color-warning-subtle)",
            borderBottom: "1px solid rgba(223, 160, 53, 0.35)",
            padding: "10px 16px",
          }}
        >
          <div
            style={{
              maxWidth: "560px",
              margin: "0 auto",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
              <AlertTriangleIcon size={16} color="var(--color-warning)" />
              <span style={{ fontSize: "13px", fontWeight: 600, color: "var(--color-text-primary)" }}>
                Unable to verify membership status.
              </span>
            </div>
            <button
              type="button"
              onClick={() => refreshSubscription({ force: true })}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 12px",
                borderRadius: "9999px",
                border: "1px solid var(--color-primary-border)",
                background: "var(--color-surface)",
                color: "var(--color-primary)",
                fontSize: "12px",
                fontWeight: 700,
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <RefreshIcon size={13} color="var(--color-primary)" />
              <span>Retry</span>
            </button>
          </div>
        </div>
      ) : null}

      {showTrialAppNudge ? (
        <div
          role="region"
          aria-label="Download the CoreControl Android app"
          style={{
            background: "var(--color-primary-light, #EDF4E8)",
            borderBottom: "1px solid var(--color-primary-border, rgba(46, 107, 52, 0.22))",
            padding: "10px 16px",
          }}
        >
          <div
            style={{
              maxWidth: "560px",
              margin: "0 auto",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
            }}
          >
            <span
              style={{
                fontSize: "13px",
                fontWeight: 600,
                color: "var(--color-text-primary)",
                lineHeight: 1.35,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {daysRemaining <= 1
                ? "Last day of your web trial — get the CoreControl app for a more personalized experience."
                : `${daysRemaining}d left in trial — get the CoreControl app for a more personalized experience.`}
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
              <a
                href={PLAY_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "6px 12px",
                  borderRadius: "9999px",
                  background: "var(--color-primary)",
                  color: "var(--color-text-on-primary)",
                  fontSize: "12px",
                  fontWeight: 700,
                  textDecoration: "none",
                }}
              >
                Get App
              </a>
              <button
                type="button"
                onClick={dismissAppNudgeForToday}
                aria-label="Dismiss app download reminder for today"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "28px",
                  height: "28px",
                  borderRadius: "9999px",
                  border: "1px solid var(--color-border)",
                  background: "var(--color-surface)",
                  color: "var(--color-text-secondary)",
                  cursor: "pointer",
                }}
              >
                <CloseIcon size={14} />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {children}

      {canFetch && (hardWallActive || showUpgradeModal) ? (
        <ProUpgradeModal
          isOpen={hardWallActive || showUpgradeModal}
          hardWall={hardWallActive}
          onClose={closeUpgradeModal}
          currentTier={isPro ? subscriptionTier || "pro" : "free"}
          subscriptionStatus={subscriptionStatus}
          isSuspended={isSuspended}
          daysRemaining={daysRemaining}
          hoursRemaining={hoursRemaining}
          paywallReason={paywallReason}
          user={user}
          onSuccess={() => refreshSubscription({ force: true })}
          onSignOut={handleSignOut}
        />
      ) : null}

      {canFetch && justUpgradedCelebration && isPro ? (
        <ProCelebrationModal
          visible={true}
          onDismiss={dismissUpgradeCelebration}
        />
      ) : null}
    </SubscriptionContext.Provider>
  );
}

export default SubscriptionContext;
