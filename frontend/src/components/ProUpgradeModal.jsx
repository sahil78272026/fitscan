"use client";

import { useState, useCallback, useRef, useEffect, useId } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { validateCoupon, redeemCoupon, deleteAccount } from "@/lib/api";
import { auth, deleteUser } from "@/lib/firebase";
import SafeActionModal from "@/components/SafeActionModal";
import {
  CrownIcon,
  CheckIcon,
  LockIcon,
  ShieldIcon,
  RefreshIcon,
  TargetIcon,
  SparkleIcon,
  TagIcon,
  AlertTriangleIcon,
  ClockIcon,
  CloseIcon,
} from "@/components/ui/Icons";
import styles from "./ProUpgradeModal.module.css";

const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.fitscan.wellness";

function generateIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `fs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`.slice(0, 128);
}

function getOrCreateAttemptKey(keyRef, scope) {
  if (keyRef.current && keyRef.current.scope === scope) {
    return keyRef.current.key;
  }
  const key = generateIdempotencyKey();
  keyRef.current = { scope, key };
  return key;
}

export default function ProUpgradeModal({
  isOpen,
  visible,
  onClose,
  currentTier = "free",
  subscriptionStatus = null,
  isSuspended = false,
  daysRemaining = 0,
  hoursRemaining = 0,
  paywallReason = null,
  reason = null,
  hardWall = false,
  user: userProp = null,
  onSuccess,
  onSignOut,
  onDeleteAccount,
}) {
  const open = Boolean(isOpen ?? visible);
  const router = useRouter();
  const { user: authUser, token, login, logout } = useAuth();
  const effectiveUser = userProp || authUser;

  const [promoExpanded, setPromoExpanded] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [couponError, setCouponError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successNotice, setSuccessNotice] = useState(null);
  const [deleteAccountModalOpen, setDeleteAccountModalOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const dialogRef = useRef(null);
  const titleId = useId();
  const applyCouponInFlightRef = useRef(false);
  const redeemInFlightRef = useRef(false);
  const deleteAccountInFlightRef = useRef(false);
  const completedRef = useRef(false);
  const closeTimerRef = useRef(null);
  const isMountedRef = useRef(true);
  const redeemAttemptRef = useRef(null);

  const isPro = ["pro", "premium", "lifetime"].includes(
    (currentTier || "free").toLowerCase()
  );
  const normalizedSubStatus = String(subscriptionStatus || "").toLowerCase();
  const effectiveSuspended = Boolean(
    !isPro &&
      (isSuspended ||
        normalizedSubStatus === "on_hold" ||
        normalizedSubStatus === "account_hold" ||
        normalizedSubStatus === "suspended")
  );
  const effectiveReason = paywallReason || reason || null;
  const effectiveEmail = (effectiveUser?.email || auth?.currentUser?.email || "").trim();

  const discountPercent = appliedCoupon?.discount_percentage || 0;
  const isHundredPercent = discountPercent === 100;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    redeemAttemptRef.current = null;
    if (!open) {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      applyCouponInFlightRef.current = false;
      redeemInFlightRef.current = false;
      completedRef.current = false;
    }
  }, [open, appliedCoupon?.code]);

  // Manage native <dialog> top-layer presentation
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const shouldShowDialog = open && !deleteAccountModalOpen;
    if (shouldShowDialog) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore in non-supporting environments
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, deleteAccountModalOpen]);

  const handleClose = useCallback(() => {
    if (hardWall || loading) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    redeemAttemptRef.current = null;
    applyCouponInFlightRef.current = false;
    redeemInFlightRef.current = false;
    completedRef.current = false;
    onClose?.();
  }, [hardWall, loading, onClose]);

  const handleApplyCoupon = useCallback(
    async (overrideCode = null) => {
      if (
        applyCouponInFlightRef.current ||
        redeemInFlightRef.current ||
        completedRef.current
      ) {
        return;
      }
      const cleanCode = (typeof overrideCode === "string" ? overrideCode : couponCode)
        .trim()
        .toUpperCase();
      if (!cleanCode) {
        setCouponError("Please enter a promo code.");
        return;
      }

      applyCouponInFlightRef.current = true;
      setValidatingCoupon(true);
      setCouponError(null);
      try {
        const result = await validateCoupon(cleanCode, "annual");
        if (!isMountedRef.current) return;
        if (result?.valid || result?.is_valid) {
          redeemAttemptRef.current = null;
          setAppliedCoupon(result);
          setCouponCode(cleanCode);
          setPromoExpanded(true);
          setError(null);
        } else {
          setAppliedCoupon(null);
          setCouponError(result?.message || "This promo code is not valid.");
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        setAppliedCoupon(null);
        setCouponError(err?.message || "Invalid or expired promo code.");
      } finally {
        applyCouponInFlightRef.current = false;
        if (isMountedRef.current) {
          setValidatingCoupon(false);
        }
      }
    },
    [couponCode]
  );

  const handleRemoveCoupon = useCallback(() => {
    if (redeemInFlightRef.current) return;
    redeemAttemptRef.current = null;
    setAppliedCoupon(null);
    setCouponCode("");
    setCouponError(null);
  }, []);

  const handleRedeemFreeAccess = useCallback(async () => {
    if (!appliedCoupon || !isHundredPercent) return;
    if (redeemInFlightRef.current || completedRef.current) return;

    redeemInFlightRef.current = true;
    setLoading(true);
    setError(null);
    const idempotencyKey = getOrCreateAttemptKey(
      redeemAttemptRef,
      `pro_annual:${appliedCoupon.code}`
    );
    try {
      const redeemResult = await redeemCoupon(appliedCoupon.code, "annual", idempotencyKey);
      if (!isMountedRef.current) return;
      completedRef.current = true;
      redeemAttemptRef.current = null;
      if (token && effectiveUser) {
        login({
          token,
          user: { ...effectiveUser, subscription_tier: "pro", is_subscription_active: true },
        });
      }
      setSuccessNotice("CoreControl Pro activated!");
      if (onSuccess) await onSuccess(redeemResult);
      if (!hardWall) {
        if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
        closeTimerRef.current = setTimeout(() => {
          closeTimerRef.current = null;
          if (isMountedRef.current) {
            onClose?.();
          }
        }, 900);
      }
    } catch (err) {
      if (err?.status === 409) {
        redeemAttemptRef.current = null;
      }
      if (isMountedRef.current) {
        setError(err?.message || "Failed to redeem promo code.");
      }
    } finally {
      redeemInFlightRef.current = false;
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [
    appliedCoupon,
    isHundredPercent,
    token,
    effectiveUser,
    login,
    onSuccess,
    hardWall,
    onClose,
  ]);

  const handleSignOutClick = useCallback(() => {
    if (typeof onSignOut === "function") {
      onSignOut();
      return;
    }
    logout();
    router.replace("/welcome");
  }, [onSignOut, logout, router]);

  const handleConfirmDeleteAccount = async ({ confirmation, email }) => {
    if (deleteAccountInFlightRef.current) return;
    deleteAccountInFlightRef.current = true;
    try {
      if (confirmation !== "DELETE") {
        throw new Error('Confirmation string must be "DELETE" in capital letters.');
      }
      const expectedEmail = effectiveEmail.toLowerCase();
      if (expectedEmail && (email || "").trim().toLowerCase() !== expectedEmail) {
        throw new Error("Entered email does not match your account email.");
      }

      setDeletingAccount(true);
      if (typeof onDeleteAccount === "function") {
        await onDeleteAccount({ confirmation, email });
      } else {
        let freshToken = null;
        if (auth && auth.currentUser) {
          try {
            freshToken = await auth.currentUser.getIdToken(true);
          } catch {
            // Proceed with active session token
          }
        }
        await deleteAccount(freshToken);
        if (auth && auth.currentUser) {
          try {
            await deleteUser(auth.currentUser);
          } catch {
            // Firebase requires recent login in some cases; backend account is already erased
          }
        }
        handleSignOutClick();
      }
      if (isMountedRef.current) {
        setDeleteAccountModalOpen(false);
      }
    } finally {
      deleteAccountInFlightRef.current = false;
      if (isMountedRef.current) {
        setDeletingAccount(false);
      }
    }
  };

  if (!open) return null;

  const trialSubtitle = isPro
    ? "Your membership gives you full AI intelligence and unlimited operations."
    : hardWall
      ? effectiveReason ||
        "Your 7-day web trial has ended. Download the FitScan app on Google Play to continue or upgrade."
      : daysRemaining > 0
        ? `Free trial active: ${daysRemaining} day${daysRemaining === 1 ? "" : "s"} remaining. Download the FitScan app for a more personalized experience.`
        : hoursRemaining > 0
          ? `Free trial active: ${hoursRemaining} hour${hoursRemaining === 1 ? "" : "s"} remaining. Download the FitScan app for a more personalized experience.`
          : effectiveReason ||
            "Download the FitScan app on Google Play to continue or upgrade for a more personalized experience.";

  const handleBackdropClick = (e) => {
    if (hardWall || loading || deletingAccount) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    const clickedOutside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    if (clickedOutside) {
      handleClose();
    }
  };

  return (
    <>
      <dialog
        ref={dialogRef}
        className={`${styles.dialog} ${hardWall ? styles.dialogHardWall : ""}`}
        aria-labelledby={titleId}
        onCancel={(e) => {
          if (hardWall || loading || deletingAccount) {
            e.preventDefault();
            return;
          }
          handleClose();
        }}
        onClick={handleBackdropClick}
      >
        <div className={`${styles.modal} ${hardWall ? styles.modalHardWall : ""}`}>
          {!hardWall ? (
            <button
              type="button"
              className={styles.closeBtn}
              onClick={handleClose}
              aria-label="Close app download modal"
            >
              <CloseIcon size={16} />
            </button>
          ) : null}

          <div className={styles.header}>
            <div className={styles.crownCircle}>
              <CrownIcon size={26} color="var(--color-primary)" />
            </div>

            {hardWall && !isPro ? (
              <div className={styles.trialEndedPill}>7-DAY FREE TRIAL ENDED</div>
            ) : null}

            {daysRemaining > 0 && !isPro && !hardWall ? (
              <div className={styles.trialActivePill}>
                <ClockIcon size={13} color="var(--color-primary)" />
                <span>
                  {daysRemaining} day{daysRemaining === 1 ? "" : "s"} left in trial
                </span>
              </div>
            ) : null}

            <h1 id={titleId} className={styles.title}>
              {isPro
                ? "CoreControl Pro Active"
                : hardWall
                  ? "Continue on the FitScan App"
                  : "Get the FitScan Android App"}
            </h1>
            <p className={styles.subtitle}>{trialSubtitle}</p>
          </div>

          {effectiveSuspended ? (
            <div className={styles.suspendedBanner} role="alert">
              <strong>Subscription On Hold — Payment Issue</strong>
              <p>
                Your subscription is currently paused due to a billing issue. Open the FitScan
                Android app on Google Play to update your payment method and restore access.
              </p>
            </div>
          ) : null}

          {error ? (
            <div className={styles.errorBanner} role="alert">
              <AlertTriangleIcon size={16} color="var(--color-danger-text)" />
              <span>{error}</span>
            </div>
          ) : null}

          {successNotice ? (
            <div className={styles.successBanner} role="status">
              <CheckIcon size={16} color="var(--color-primary)" />
              <span>{successNotice}</span>
            </div>
          ) : null}

          <div className={styles.featuresList}>
            <div className={styles.featureItem}>
              <div className={styles.featureIconBox}>
                <RefreshIcon size={18} color="var(--color-primary)" />
              </div>
              <div className={styles.featureText}>
                <strong>Unlimited Meal Plan Rotations</strong>
                <p>Generate personalized recipes and shift goals on demand without waiting.</p>
              </div>
            </div>

            <div className={styles.featureItem}>
              <div className={styles.featureIconBox}>
                <TargetIcon size={18} color="var(--color-primary)" />
              </div>
              <div className={styles.featureText}>
                <strong>Deep Macro & Calorie Precision</strong>
                <p>Sub-dish macro breakdowns calibrated for sustainable fitness progress.</p>
              </div>
            </div>

            <div className={styles.featureItem}>
              <div className={styles.featureIconBox}>
                <SparkleIcon size={16} color="var(--color-primary)" />
              </div>
              <div className={styles.featureText}>
                <strong>Instant AI Photo Nutritionist</strong>
                <p>High-accuracy visual scanning for complex plates, mixed dishes, and ingredients.</p>
              </div>
            </div>

            <div className={styles.featureItem}>
              <div className={styles.featureIconBox}>
                <ShieldIcon size={18} color="var(--color-primary)" />
              </div>
              <div className={styles.featureText}>
                <strong>Streak Protection & Full History</strong>
                <p>Permanent calendar logs, daily reminders, and Health Connect sync on Android.</p>
              </div>
            </div>
          </div>

          {!isPro ? (
            <>
              <div className={styles.promoWrapper}>
                <button
                  type="button"
                  className={styles.promoToggleBtn}
                  onClick={() => setPromoExpanded((prev) => !prev)}
                >
                  <TagIcon size={14} color="var(--color-primary)" />
                  <span>{promoExpanded ? "Hide promo code" : "Have a promo code?"}</span>
                </button>

                {promoExpanded ? (
                  <div className={styles.couponSection}>
                    {appliedCoupon ? (
                      <div className={styles.appliedCouponRow}>
                        <span className={styles.appliedPill}>
                          <CheckIcon size={14} color="var(--color-primary)" />
                          <span>
                            {appliedCoupon.code} (
                            {isHundredPercent
                              ? "100% OFF — Free Pro Access"
                              : `${discountPercent}% OFF in Android app`}
                            )
                          </span>
                        </span>
                        <button
                          type="button"
                          className={styles.removeCouponBtn}
                          onClick={handleRemoveCoupon}
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className={styles.couponInputRow}>
                          <input
                            type="text"
                            className={styles.couponInput}
                            placeholder="Enter promo code (e.g. TESTFREE)"
                            value={couponCode}
                            onChange={(e) => {
                              redeemAttemptRef.current = null;
                              setCouponCode(e.target.value.toUpperCase());
                              setCouponError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleApplyCoupon();
                              }
                            }}
                            disabled={validatingCoupon}
                          />
                          <button
                            type="button"
                            className={styles.applyCouponBtn}
                            onClick={() => handleApplyCoupon()}
                            disabled={!couponCode.trim() || validatingCoupon}
                          >
                            {validatingCoupon ? "Checking..." : "Apply"}
                          </button>
                        </div>
                        <div className={styles.promoQuickRow}>
                          <button
                            type="button"
                            className={styles.promoQuickBtn}
                            onClick={() => {
                              setCouponCode("TESTFREE");
                              handleApplyCoupon("TESTFREE");
                            }}
                            disabled={validatingCoupon}
                          >
                            Apply Early-Bird Code: TESTFREE
                          </button>
                        </div>
                      </>
                    )}

                    {couponError ? (
                      <p className={styles.couponError}>{couponError}</p>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className={styles.actionSection}>
                {isHundredPercent ? (
                  <button
                    type="button"
                    className={styles.upgradeBtn}
                    onClick={handleRedeemFreeAccess}
                    disabled={loading}
                  >
                    {loading ? "Activating Pro..." : "Activate Promo Access (Free)"}
                  </button>
                ) : (
                  <a
                    href={PLAY_STORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.upgradeBtn}
                  >
                    Download on Google Play
                  </a>
                )}

                <p className={styles.guaranteeNote}>
                  <LockIcon size={13} color="var(--color-text-tertiary)" />
                  <span>
                    {appliedCoupon && !isHundredPercent
                      ? `Apply ${appliedCoupon.code} (${discountPercent}% OFF) when upgrading in the Android app.`
                      : "Sign in with the same account in the Android app to continue or upgrade."}
                  </span>
                </p>
              </div>
            </>
          ) : (
            <div className={styles.proActiveBox}>
              <div className={styles.proActivePill}>
                <CheckIcon size={18} color="var(--color-primary)" />
                <span>Pro Membership Active</span>
              </div>
              {!hardWall ? (
                <button type="button" className={styles.secondaryActionBtn} onClick={handleClose}>
                  Continue
                </button>
              ) : null}
            </div>
          )}

          {hardWall || typeof onSignOut === "function" || typeof onDeleteAccount === "function" ? (
            <div className={styles.accountComplianceSection}>
              <button
                type="button"
                className={styles.signOutBtn}
                onClick={handleSignOutClick}
                disabled={loading || deletingAccount}
              >
                Sign Out / Switch Account
              </button>
              <button
                type="button"
                className={styles.deleteAccountBtn}
                onClick={() => setDeleteAccountModalOpen(true)}
                disabled={loading || deletingAccount}
              >
                Delete Account
              </button>
            </div>
          ) : null}
        </div>
      </dialog>

      <SafeActionModal
        visible={deleteAccountModalOpen}
        onClose={() => setDeleteAccountModalOpen(false)}
        onConfirm={handleConfirmDeleteAccount}
        title="Delete CoreControl Account"
        description="This permanently erases your account, profile, meal logs, weight history, and subscription records."
        itemizedWarnings={[
          "All logged meals, photos, and nutrition history",
          "All weight logs, streak records, and AI meal plans",
          "Your CoreControl account authentication identity",
        ]}
        requiredKeyword="DELETE"
        confirmButtonText="Delete Account Permanently"
        requiresEmail={Boolean(effectiveEmail)}
        requiresPassword={false}
        userEmail={effectiveEmail}
        loading={deletingAccount}
      />
    </>
  );
}
