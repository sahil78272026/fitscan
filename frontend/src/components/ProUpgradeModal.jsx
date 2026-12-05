"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import {
  validateCoupon,
  redeemCoupon,
  createPaymentOrder,
  verifyPaymentSignature,
} from "@/lib/api";
import { loadRazorpayScript } from "@/lib/razorpay";
import styles from "./ProUpgradeModal.module.css";

// Clean SVG Icons conforming strictly to NO EMOJIS IN UI rule
function CrownIcon({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 4l3 12h14l3-12-6 7-4-7-4 7-6-7z" />
      <path d="M5 20h14" />
    </svg>
  );
}

function CheckIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function LockIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

function ShieldIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

function RefreshIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21.5 2v6h-6" />
      <path d="M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
    </svg>
  );
}

function TargetIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}

function CartIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
      <line x1="3" y1="6" x2="21" y2="6" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </svg>
  );
}

function MicroscopeIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 18h8" />
      <path d="M3 22h18" />
      <path d="M14 22a7 7 0 1 0 0-14h-1" />
      <path d="M9 14h2" />
      <path d="M9 12a2 2 0 0 1-2-2V6h6v4a2 2 0 0 1-2 2Z" />
      <path d="M12 6V3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v3" />
    </svg>
  );
}

function CouponIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </svg>
  );
}

function AlertIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function ClockIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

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
  onClose,
  currentTier = "free",
  daysRemaining = 0,
  onSuccess,
  showDirectCheckout = false,
}) {
  const { user, token, login } = useAuth();
  const [billingCycle, setBillingCycle] = useState("annual"); // "annual" | "monthly"
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [couponError, setCouponError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successNotice, setSuccessNotice] = useState(null);

  const applyCouponInFlightRef = useRef(false);
  const redeemInFlightRef = useRef(false);
  const paymentInFlightRef = useRef(false);
  const verifyInFlightRef = useRef(false);
  const completedRef = useRef(false);
  const closeTimerRef = useRef(null);
  const isMountedRef = useRef(true);
  const redeemAttemptRef = useRef(null);
  const orderAttemptRef = useRef(null);
  const verifyAttemptRef = useRef(null);

  const isPro = (currentTier || "free").toLowerCase() === "pro";

  // Base pricing
  const basePrice = billingCycle === "annual" ? 999 : 149;
  const planId = billingCycle === "annual" ? "pro_annual" : "pro_monthly";

  // Price with coupon calculation
  const discountPercent = appliedCoupon?.discount_percentage || 0;
  const isHundredPercent = discountPercent === 100;
  const discountAmount = Math.round(basePrice * (discountPercent / 100));
  const payableAmount = isHundredPercent ? 0 : Math.max(0, basePrice - discountAmount);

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
    orderAttemptRef.current = null;
    if (!isOpen) {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      verifyAttemptRef.current = null;
      applyCouponInFlightRef.current = false;
      redeemInFlightRef.current = false;
      paymentInFlightRef.current = false;
      verifyInFlightRef.current = false;
      completedRef.current = false;
    }
  }, [isOpen, planId, appliedCoupon?.code]);

  const handleClose = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    redeemAttemptRef.current = null;
    orderAttemptRef.current = null;
    verifyAttemptRef.current = null;
    applyCouponInFlightRef.current = false;
    redeemInFlightRef.current = false;
    paymentInFlightRef.current = false;
    verifyInFlightRef.current = false;
    completedRef.current = false;
    onClose();
  }, [onClose]);

  // Apply Coupon
  const handleApplyCoupon = useCallback(async (overrideCode = null) => {
    if (
      applyCouponInFlightRef.current ||
      redeemInFlightRef.current ||
      paymentInFlightRef.current ||
      verifyInFlightRef.current ||
      completedRef.current
    ) {
      return;
    }
    const cleanCode = (typeof overrideCode === "string" ? overrideCode : couponCode).trim().toUpperCase();
    if (!cleanCode) return;

    applyCouponInFlightRef.current = true;
    setValidatingCoupon(true);
    setCouponError(null);
    try {
      const result = await validateCoupon(cleanCode, billingCycle);
      if (!isMountedRef.current) return;
      if (result.valid) {
        redeemAttemptRef.current = null;
        orderAttemptRef.current = null;
        setAppliedCoupon(result);
        setCouponCode(cleanCode);
        setError(null);
      } else {
        setAppliedCoupon(null);
        setCouponError("This coupon code is not valid for this plan.");
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setAppliedCoupon(null);
      setCouponError(err.message || "Invalid or expired coupon code.");
    } finally {
      applyCouponInFlightRef.current = false;
      if (isMountedRef.current) {
        setValidatingCoupon(false);
      }
    }
  }, [couponCode, billingCycle]);

  // Remove Applied Coupon
  const handleRemoveCoupon = useCallback(() => {
    if (redeemInFlightRef.current || paymentInFlightRef.current || verifyInFlightRef.current) {
      return;
    }
    redeemAttemptRef.current = null;
    orderAttemptRef.current = null;
    setAppliedCoupon(null);
    setCouponCode("");
    setCouponError(null);
  }, []);

  // Instant 100% Coupon Redemption (Zero payment gateway involved!)
  const handleRedeemFreeAccess = useCallback(async () => {
    if (!appliedCoupon || !isHundredPercent) return;
    if (redeemInFlightRef.current || paymentInFlightRef.current || completedRef.current) return;

    redeemInFlightRef.current = true;
    setLoading(true);
    setError(null);
    const idempotencyKey = getOrCreateAttemptKey(
      redeemAttemptRef,
      `${planId}:${appliedCoupon.code}`
    );
    try {
      const redeemResult = await redeemCoupon(appliedCoupon.code, billingCycle, idempotencyKey);
      if (!isMountedRef.current) return;
      completedRef.current = true;
      redeemAttemptRef.current = null;
      if (token && user) {
        login({ token, user: { ...user, subscription_tier: "pro" } });
      }
      setSuccessNotice("100% Free Pro Access Activated!");
      if (onSuccess) onSuccess(redeemResult);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = setTimeout(() => {
        closeTimerRef.current = null;
        if (isMountedRef.current) {
          handleClose();
        }
      }, 1000);
    } catch (err) {
      if (err?.status === 409) {
        redeemAttemptRef.current = null;
      }
      if (isMountedRef.current) {
        setError(err.message || "Failed to redeem free access coupon.");
      }
    } finally {
      redeemInFlightRef.current = false;
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [appliedCoupon, isHundredPercent, planId, billingCycle, token, user, login, onSuccess, handleClose]);

  // Standard Razorpay Checkout Flow
  const handleRazorpayPayment = useCallback(async () => {
    if (
      paymentInFlightRef.current ||
      verifyInFlightRef.current ||
      redeemInFlightRef.current ||
      completedRef.current
    ) {
      return;
    }

    paymentInFlightRef.current = true;
    setLoading(true);
    setError(null);
    const orderScope = `${planId}:${appliedCoupon?.code || ""}`;
    const orderIdempotencyKey = getOrCreateAttemptKey(orderAttemptRef, orderScope);

    try {
      // 1. Ensure dynamic Razorpay script is loaded safely
      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        throw new Error("Unable to connect to payment checkout. Please check your internet connection.");
      }

      // 2. Create order on backend
      const order = await createPaymentOrder(
        planId,
        appliedCoupon?.code || null,
        orderIdempotencyKey
      );

      // 3. Launch Razorpay modal
      const keyId = order.key_id || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
      const options = {
        key: keyId,
        amount: order.amount,
        currency: order.currency || "INR",
        name: "FitScan CoreControl",
        description: `${billingCycle === "annual" ? "Annual" : "Monthly"} Pro Subscription`,
        order_id: order.razorpay_order_id,
        prefill: {
          name: user?.name || "",
          email: user?.email || "",
          contact: user?.phone || "",
        },
        theme: {
          color: "#E8A020",
        },
        handler: async function (response) {
          if (verifyInFlightRef.current || completedRef.current) return;
          verifyInFlightRef.current = true;
          const verifyScope = `${response.razorpay_order_id || ""}:${response.razorpay_payment_id || ""}`;
          const verifyIdempotencyKey = getOrCreateAttemptKey(verifyAttemptRef, verifyScope);
          try {
            if (isMountedRef.current) {
              setLoading(true);
            }
            const verifyRes = await verifyPaymentSignature(
              {
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              },
              verifyIdempotencyKey
            );
            if (!isMountedRef.current) return;

            if (verifyRes.success) {
              completedRef.current = true;
              orderAttemptRef.current = null;
              verifyAttemptRef.current = null;
              if (token && user) {
                login({ token, user: { ...user, subscription_tier: "pro" } });
              }
              setSuccessNotice("Payment verified! Pro subscription activated.");
              if (onSuccess) onSuccess(verifyRes);
              if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
              closeTimerRef.current = setTimeout(() => {
                closeTimerRef.current = null;
                if (isMountedRef.current) {
                  handleClose();
                }
              }, 1200);
            } else {
              setError("Payment verification failed. Please contact support.");
            }
          } catch (verifyErr) {
            if (verifyErr?.status === 409) {
              verifyAttemptRef.current = null;
            }
            if (isMountedRef.current) {
              setError(verifyErr.message || "Payment verification failed.");
            }
          } finally {
            verifyInFlightRef.current = false;
            paymentInFlightRef.current = false;
            if (isMountedRef.current) {
              setLoading(false);
            }
          }
        },
        modal: {
          ondismiss: function () {
            if (verifyInFlightRef.current) {
              return;
            }
            paymentInFlightRef.current = false;
            if (!completedRef.current) {
              orderAttemptRef.current = null;
              verifyAttemptRef.current = null;
            }
            if (isMountedRef.current) {
              setLoading(false);
            }
          },
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.on("payment.failed", function (failResponse) {
        if (verifyInFlightRef.current) return;
        paymentInFlightRef.current = false;
        orderAttemptRef.current = null;
        verifyAttemptRef.current = null;
        if (isMountedRef.current) {
          setError(failResponse.error?.description || "Payment failed. Please try again.");
          setLoading(false);
        }
      });
      rzp.open();
    } catch (err) {
      if (err?.status === 409) {
        orderAttemptRef.current = null;
      }
      paymentInFlightRef.current = false;
      if (isMountedRef.current) {
        setError(err.message || "Failed to initialize payment.");
        setLoading(false);
      }
    }
  }, [planId, appliedCoupon, billingCycle, user, token, login, onSuccess, handleClose]);

  if (!isOpen) return null;

  const showPaidCheckout = !isHundredPercent && ((appliedCoupon && !isHundredPercent) || showDirectCheckout);

  return (
    <div className={styles.overlay} onClick={handleClose} role="dialog" aria-modal="true">
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={handleClose}
          aria-label="Close modal"
        >
          ✕
        </button>

        {/* Glow Header */}
        <div className={styles.header}>
          <div className={styles.proBadgeWrapper}>
            <div className={styles.glowPulse} />
            <div className={styles.proCrownIcon}>
              <CrownIcon size={32} />
            </div>
          </div>
          <h2 className={styles.title}>
            {isPro ? "You are on CoreControl Pro!" : "Unlock CoreControl Pro"}
          </h2>
          <p className={styles.subtitle}>
            {daysRemaining > 0 && !isPro ? (
              <span className={styles.cooldownNotice}>
                <ClockIcon size={14} />
                Trial active: <strong>{daysRemaining} day{daysRemaining > 1 ? "s" : ""} remaining</strong>. Upgrade now to preserve full AI access.
              </span>
            ) : isPro ? (
              "Your Pro subscription is fully active. Enjoy unrestricted AI intelligence."
            ) : (
              "Hard paywall active: Upgrade to Pro or redeem a coupon to continue AI meal scanning and meal planning."
            )}
          </p>
        </div>

        {/* Feature Highlights Grid */}
        <div className={styles.featuresList}>
          <div className={styles.featureItem}>
            <div className={styles.featureIcon}>
              <RefreshIcon size={18} />
            </div>
            <div className={styles.featureText}>
              <strong>Unlimited AI Meal Scanning & Plans</strong>
              <p>Instant photo macro estimation, automated meal logging, and daily meal plan recalibration.</p>
            </div>
          </div>

          <div className={styles.featureItem}>
            <div className={styles.featureIcon}>
              <TargetIcon size={18} />
            </div>
            <div className={styles.featureText}>
              <strong>Balanced Meal Macro Targets</strong>
              <p>Optimal macro breakdowns per course (breakfast, lunch, dinner) to build sustainable habits.</p>
            </div>
          </div>

          <div className={styles.featureItem}>
            <div className={styles.featureIcon}>
              <CartIcon size={18} />
            </div>
            <div className={styles.featureText}>
              <strong>Smart Automated Grocery List</strong>
              <p>Itemized weekly ingredients with localized cost estimates.</p>
            </div>
          </div>

          <div className={styles.featureItem}>
            <div className={styles.featureIcon}>
              <MicroscopeIcon size={18} />
            </div>
            <div className={styles.featureText}>
              <strong>Micronutrient & Clean Eating Index</strong>
              <p>Detailed tracking for fiber, sugar, sodium, and clean eating quality scores.</p>
            </div>
          </div>

          <div className={styles.featureItem}>
            <div className={styles.featureIcon}>
              <ShieldIcon size={18} />
            </div>
            <div className={styles.featureText}>
              <strong>Streak Freeze Protection</strong>
              <p>Protect your hard-earned habit streaks when traveling or busy.</p>
            </div>
          </div>
        </div>

        {/* Early Bird Special Access & Coupon Unlock */}
        {!isPro ? (
          <>
            {/* Early Bird Special Access Banner */}
            <div className={styles.earlyBirdBanner}>
              <div className={styles.earlyBirdTag}>EARLY BIRD SPECIAL ACCESS</div>
              <p className={styles.earlyBirdText}>
                Direct payment plans are upcoming. During our early bird launch period, full CoreControl Pro access is <strong>100% free</strong> with access code <strong>TESTFREE</strong>.
              </p>
              <button
                type="button"
                className={styles.quickFillBtn}
                onClick={() => {
                  setCouponCode("TESTFREE");
                  handleApplyCoupon("TESTFREE");
                }}
              >
                Use TESTFREE (100% Free)
              </button>
            </div>

            {/* Dynamic Coupon Input Section */}
            <div className={styles.couponSection}>
              <div className={styles.couponHeader}>
                <CouponIcon size={15} />
                <span>Enter Early Bird Promo Code</span>
              </div>
              <div className={styles.couponInputRow}>
                <input
                  type="text"
                  className={styles.couponInput}
                  placeholder="e.g. TESTFREE"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  disabled={validatingCoupon || Boolean(appliedCoupon)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleApplyCoupon();
                    }
                  }}
                />
                {appliedCoupon ? (
                  <button
                    type="button"
                    className={styles.applyCouponBtn}
                    onClick={handleRemoveCoupon}
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.applyCouponBtn}
                    onClick={() => handleApplyCoupon()}
                    disabled={validatingCoupon || !couponCode.trim()}
                  >
                    {validatingCoupon ? "Checking..." : "Apply"}
                  </button>
                )}
              </div>

              {appliedCoupon && (
                <div className={styles.couponAppliedBanner}>
                  <div className={styles.couponBannerContent}>
                    <CheckIcon size={14} />
                    <span>
                      {appliedCoupon.code}: {appliedCoupon.discount_percentage}% OFF
                      {appliedCoupon.discount_percentage === 100 ? " • 100% Free Pro Access" : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.removeCouponBtn}
                    onClick={handleRemoveCoupon}
                  >
                    Change
                  </button>
                </div>
              )}

              {couponError && (
                <div className={styles.couponError}>
                  <AlertIcon size={14} />
                  <span>{couponError}</span>
                </div>
              )}
            </div>

            {error && (
              <div className={styles.errorMessage}>
                <AlertIcon size={15} />
                <span>{error}</span>
              </div>
            )}

            {successNotice && (
              <div className={styles.couponAppliedBanner} style={{ marginBottom: "0.75rem", justifyContent: "center" }}>
                <CheckIcon size={16} />
                <span>{successNotice}</span>
              </div>
            )}

            {/* Action CTA: Transform to 100% Free Unlock when coupon is 100% */}
            {isHundredPercent ? (
              <button
                type="button"
                className={styles.freeAccessBtn}
                onClick={handleRedeemFreeAccess}
                disabled={loading}
              >
                {loading ? "Activating Pro Access..." : "Claim 100% Free Access Instantly"}
              </button>
            ) : (
              <div className={styles.couponPromptBox}>
                <p className={styles.couponPromptText}>
                  Enter code <strong>TESTFREE</strong> above to activate your complimentary Pro membership.
                </p>
                <button
                  type="button"
                  className={styles.autoApplyBtn}
                  onClick={() => {
                    setCouponCode("TESTFREE");
                    handleApplyCoupon("TESTFREE");
                  }}
                >
                  Activate with TESTFREE
                </button>
              </div>
            )}

            <p className={styles.guaranteeNote}>
              <LockIcon size={13} />
              Early bird access • Instant Pro activation & unlimited AI features
            </p>
          </>
        ) : (
          <div className={styles.alreadyProBox}>
            <p className={styles.proActiveMessage}>
              <CheckIcon size={18} />
              Your Pro membership is active with unlimited scanning and meal rotations.
            </p>
            <button
              type="button"
              className={styles.switchFreeBtn}
              onClick={onClose}
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
