import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Platform,
  Alert,
  KeyboardAvoidingView,
  BackHandler,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Circle } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  validateCoupon,
  redeemCoupon,
  getPricingPlans,
  syncRevenueCatEntitlement,
  deleteAccount,
} from '../services/api';
import {
  isExpoGoEnvironment,
  isRevenueCatAvailable,
  configureRevenueCat,
  fetchRevenueCatPackages,
  purchaseRevenueCatPackage,
  restoreRevenueCatPurchases,
  extractEntitlementSummary,
  openRevenueCatManagement,
} from '../services/revenueCat';

const PLAY_SUBSCRIPTION_SKUS = {
  monthly: 'pro_monthly',
  annual: 'pro_annual',
};
import { auth, deleteUser } from '../services/firebase';
import SafeActionModal from './SafeActionModal';
import useSubscription from '../hooks/useSubscription';
import { colors } from '../theme';

// --- Clean Semantic SVG Icons (Zero Raw Emojis) ---

function CrownIcon({ size = 26, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 18h18v2H3v-2zm1.5-9l3.5 4.5 4-8 4 8 3.5-4.5 1.5 7H3l1.5-7z"
        fill={color}
      />
    </Svg>
  );
}

function CheckIcon({ size = 16, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20 6L9 17l-5-5"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SparkleIcon({ size = 16, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
        fill={color}
      />
    </Svg>
  );
}

function TagIcon({ size = 15, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82zM7 7h.01"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CloseIcon({ size = 18, color = colors.textSecondary || '#667766' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 6L6 18M6 6l12 12"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ShieldIcon({ size = 18, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function TargetIcon({ size = 18, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="2" />
      <Circle cx="12" cy="12" r="6" stroke={color} strokeWidth="2" />
      <Circle cx="12" cy="12" r="2" fill={color} />
    </Svg>
  );
}

function RefreshIcon({ size = 18, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const PLAN_PRICES = {
  annual: 1199,
  monthly: 299,
};

function formatCurrencyWhole(amount, currencyCode = 'INR') {
  const rounded = Math.round(Number(amount) || 0);
  if (!currencyCode || currencyCode === 'INR') {
    return `₹${rounded.toLocaleString('en-IN')}`;
  }
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currencyCode,
      maximumFractionDigits: 0,
    }).format(rounded);
  } catch {
    return `${currencyCode} ${rounded}`;
  }
}

export default function ProUpgradeModal({
  visible,
  onClose,
  currentTier = 'free',
  subscriptionStatus = null,
  isSuspended: isSuspendedProp = false,
  daysRemaining = 0,
  hoursRemaining = 0,
  paywallReason = null,
  reason = null,
  hardWall = false,
  user = null,
  onSuccess,
  onSignOut,
  onDeleteAccount,
}) {
  const insets = useSafeAreaInsets();
  const {
    ownsPlayListeners,
    subscribePlayFeedback,
    refreshSubscription,
    isSuspended: contextIsSuspended,
    billingIssue: contextBillingIssue,
  } = useSubscription();

  const [billingCycle, setBillingCycle] = useState('annual'); // 'annual' | 'monthly'
  const [promoExpanded, setPromoExpanded] = useState(false);
  const [couponCode, setCouponCode] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponError, setCouponError] = useState(null);

  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [managing, setManaging] = useState(false);
  const [error, setError] = useState(null);
  const [suspendedBilling, setSuspendedBilling] = useState(false);
  const [playProducts, setPlayProducts] = useState({});
  const [backendPlans, setBackendPlans] = useState({});

  // Account Deletion Compliance Modal State
  const [deleteAccountModalOpen, setDeleteAccountModalOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const primaryActionInFlightRef = useRef(false);
  const restoreInFlightRef = useRef(false);
  const manageInFlightRef = useRef(false);
  const couponApplyInFlightRef = useRef(false);
  const deleteAccountInFlightRef = useRef(false);
  const redeemAttemptKeyRef = useRef(null);
  const playHandlersRef = useRef({});

  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const hardWallRef = useRef(hardWall);
  hardWallRef.current = hardWall;

  const isPro = ['pro', 'premium', 'lifetime'].includes(
    (currentTier || 'free').toLowerCase()
  );
  const normalizedSubStatus = String(subscriptionStatus || '').toLowerCase();
  const isSuspended = Boolean(
    !isPro &&
      (isSuspendedProp ||
        contextIsSuspended ||
        contextBillingIssue ||
        suspendedBilling ||
        normalizedSubStatus === 'on_hold' ||
        normalizedSubStatus === 'account_hold' ||
        normalizedSubStatus === 'suspended')
  );
  const canUsePlayBilling =
    (Platform.OS === 'android' || Platform.OS === 'ios') && isRevenueCatAvailable();
  const effectiveReason = paywallReason || reason || null;
  const effectiveEmail = (user?.email || auth?.currentUser?.email || '').trim();
  const resolvedUserId = user?.id || auth?.currentUser?.uid || null;

  useEffect(() => {
    if (!visible) {
      primaryActionInFlightRef.current = false;
    }
  }, [visible]);

  // Block Android hardware back button while Hard Paywall is active
  useEffect(() => {
    if (!visible || !hardWall || deleteAccountModalOpen) {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => {
      sub?.remove?.();
    };
  }, [visible, hardWall, deleteAccountModalOpen]);

  // Fetch fallback pricing plans from backend whenever modal opens
  useEffect(() => {
    if (!visible || isPro) {
      return undefined;
    }
    let isMounted = true;
    (async () => {
      try {
        const res = await getPricingPlans();
        if (!isMounted) return;
        if (!Array.isArray(res?.plans)) return;
        const mapped = {};
        for (const p of res.plans) {
          if (p?.id === 'pro_annual' || p?.id === 'annual') {
            mapped.annual = p;
          } else if (p?.id === 'pro_monthly' || p?.id === 'monthly') {
            mapped.monthly = p;
          }
        }
        setBackendPlans(mapped);
      } catch (_err) {
        // Fallback static PLAN_PRICES remain active
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [visible, isPro]);

  // Setup RevenueCat offerings and react to app-root feedback events
  useEffect(() => {
    if (!visible || isPro || !canUsePlayBilling) {
      return undefined;
    }

    let effectActive = true;
    let unsubscribe = null;

    const setupBilling = async () => {
      try {
        await configureRevenueCat(resolvedUserId);
      } catch (err) {
        if (effectActive && __DEV__) {
          console.warn('[ProUpgradeModal] RevenueCat configure failed:', err);
        }
      }
      if (!effectActive) return;

      if (ownsPlayListeners && typeof subscribePlayFeedback === 'function') {
        unsubscribe = subscribePlayFeedback((event) => {
          if (!event || typeof event !== 'object') return;
          if (event.type === 'purchased') {
            void playHandlersRef.current.onPurchased?.(event.purchase, event.verifyRes);
          } else if (event.type === 'pending') {
            playHandlersRef.current.onPending?.(event.purchase);
          } else if (event.type === 'billing-issue') {
            playHandlersRef.current.onPending?.({
              ...(event.purchase || {}),
              isSuspended: true,
            });
          } else if (event.type === 'cancelled') {
            playHandlersRef.current.onCancelled?.(event.payload);
          } else if (event.type === 'error') {
            playHandlersRef.current.onError?.(event.error);
          }
        });
      }

      try {
        const packages = await fetchRevenueCatPackages();
        if (!effectActive) return;
        const mapped = {};
        if (packages?.annual) {
          mapped[PLAY_SUBSCRIPTION_SKUS.annual] = {
            pkg: packages.annual.pkg,
            displayPrice: packages.annual.priceString,
            price: packages.annual.price,
            currencyCode: packages.annual.currencyCode,
          };
        }
        if (packages?.monthly) {
          mapped[PLAY_SUBSCRIPTION_SKUS.monthly] = {
            pkg: packages.monthly.pkg,
            displayPrice: packages.monthly.priceString,
            price: packages.monthly.price,
            currencyCode: packages.monthly.currencyCode,
          };
        }
        setPlayProducts(mapped);
      } catch (err) {
        if (effectActive && __DEV__) {
          console.warn('[ProUpgradeModal] RevenueCat offerings fetch failed:', err);
        }
      }
    };

    setupBilling();

    return () => {
      effectActive = false;
      if (typeof unsubscribe === 'function') {
        const unsub = unsubscribe;
        unsubscribe = null;
        unsub();
      }
    };
  }, [visible, isPro, canUsePlayBilling, ownsPlayListeners, subscribePlayFeedback, resolvedUserId]);

  // Sync user profile to AsyncStorage upon upgrade
  const syncLocalProTier = async () => {
    try {
      const raw = await AsyncStorage.getItem('fitscan_user');
      if (raw) {
        const parsed = JSON.parse(raw);
        parsed.subscription_tier = 'pro';
        parsed.is_subscription_active = true;
        await AsyncStorage.setItem('fitscan_user', JSON.stringify(parsed));
      }
    } catch (storageErr) {
      if (__DEV__) {
        console.warn('Failed to update local user storage:', storageErr);
      }
    }
  };

  const playUnavailableCopy = isExpoGoEnvironment()
    ? 'Google Play Billing is not supported in Expo Go. Install from the Google Play Store or development build to subscribe or restore purchases.'
    : 'Subscriptions are processed through Google Play. Install from the Google Play Store or development build to subscribe or restore purchases.';

  // Validate coupon handler
  const handleApplyCoupon = async (overrideCode = null) => {
    if (couponApplyInFlightRef.current) return;
    const raw = typeof overrideCode === 'string' ? overrideCode : couponCode;
    const trimmed = raw.trim().toUpperCase();
    if (!trimmed) {
      setCouponError('Please enter a coupon code.');
      return;
    }

    couponApplyInFlightRef.current = true;
    setCouponLoading(true);
    setCouponError(null);
    if (typeof overrideCode === 'string') {
      setCouponCode(trimmed);
    }

    try {
      const res = await validateCoupon(trimmed, billingCycle);
      if (res && (res.valid || res.is_valid)) {
        const pct = Number(res.discount_percentage ?? 0);
        if (pct > 0 && pct < 100) {
          redeemAttemptKeyRef.current = null;
          setAppliedCoupon(null);
          setCouponError(
            'Partial discount coupons are not supported on Google Play subscriptions. Enter a 100% promo code, redeem a Google Play promo code in Play Store, or subscribe directly.'
          );
          return;
        }
        setAppliedCoupon(res);
        setCouponError(null);
      } else {
        setAppliedCoupon(null);
        setCouponError(res?.message || 'Invalid or expired coupon code.');
      }
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err.message || 'Unable to validate coupon code.');
    } finally {
      couponApplyInFlightRef.current = false;
      if (isMountedRef.current) {
        setCouponLoading(false);
      }
    }
  };

  const handleRemoveCoupon = () => {
    redeemAttemptKeyRef.current = null;
    setAppliedCoupon(null);
    setCouponCode('');
    setCouponError(null);
  };

  const handleRestorePurchases = async ({ fromAlreadyOwned = false } = {}) => {
    if (restoreInFlightRef.current || restoring || loading) return;
    if (!canUsePlayBilling) {
      setError(playUnavailableCopy);
      return;
    }
    restoreInFlightRef.current = true;
    setError(null);
    setRestoring(true);
    try {
      await configureRevenueCat(resolvedUserId);
      const customerInfo = await restoreRevenueCatPurchases();
      const summary = extractEntitlementSummary(customerInfo);
      if (summary.isActive) {
        const syncRes = await syncRevenueCatEntitlement({
          product_id: summary.productId,
          is_active: true,
          will_renew: summary.willRenew,
          expiration_date: summary.expirationDate,
        });
        if (!syncRes?.is_subscription_active) {
          if (!isMountedRef.current) return;
          setError(
            'Found an active store subscription, but the server could not verify it yet. Please try again shortly.'
          );
          return;
        }
        await syncLocalProTier();
        if (onSuccessRef.current) {
          await onSuccessRef.current(syncRes);
        }
        if (!isMountedRef.current) return;
        setSuspendedBilling(false);
        Alert.alert(
          'Subscription Active',
          'Your CoreControl Pro subscription is verified and active on this account.',
          [
            {
              text: 'Continue',
              onPress: () => {
                if (!hardWallRef.current && onCloseRef.current) {
                  onCloseRef.current();
                }
              },
            },
          ],
          { cancelable: false }
        );
      } else {
        if (!isMountedRef.current) return;
        setError(
          fromAlreadyOwned
            ? 'Store indicates an existing subscription, but no active purchase could be restored for this account.'
            : 'No active subscription was found on this store account.'
        );
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(
        err?.message || 'Failed to restore purchases. Please try again.'
      );
    } finally {
      restoreInFlightRef.current = false;
      if (isMountedRef.current) {
        setRestoring(false);
      }
    }
  };

  playHandlersRef.current = {
    onPurchased: async (_normalized, verifyRes) => {
      primaryActionInFlightRef.current = false;
      await syncLocalProTier();
      if (onSuccessRef.current) {
        await onSuccessRef.current(verifyRes);
      }
      if (!isMountedRef.current) return;
      setSuspendedBilling(false);
      setLoading(false);
      Alert.alert(
        'Subscription Activated',
        'Your CoreControl Pro subscription is now active.',
        [
          {
            text: 'Continue',
            onPress: () => {
              if (!hardWallRef.current && onCloseRef.current) {
                onCloseRef.current();
              }
            },
          },
        ],
        { cancelable: false }
      );
    },
    onPending: (pending) => {
      primaryActionInFlightRef.current = false;
      if (!isMountedRef.current) return;
      setLoading(false);
      if (pending?.isSuspended) {
        setSuspendedBilling(true);
        setError(
          'Your Google Play subscription is on hold due to a payment issue. Please update your payment method via Manage Subscription.'
        );
      } else {
        setError(
          'Your Google Play purchase is pending confirmation. Tap Restore Google Play Purchases once complete.'
        );
      }
    },
    onCancelled: () => {
      primaryActionInFlightRef.current = false;
      if (!isMountedRef.current) return;
      setLoading(false);
      setError('Purchase cancelled. No charge was made.');
    },
    onError: (err) => {
      primaryActionInFlightRef.current = false;
      if (!isMountedRef.current) return;
      setLoading(false);
      const friendly = err?.message || 'Purchase failed. Please try again.';
      if (friendly) {
        setError(friendly);
      }
    },
  };

  if (!visible) return null;

  const annualProduct = playProducts[PLAY_SUBSCRIPTION_SKUS.annual] || null;
  const monthlyProduct = playProducts[PLAY_SUBSCRIPTION_SKUS.monthly] || null;

  const annualAmount = annualProduct?.price ?? PLAN_PRICES.annual;
  const monthlyAmount = monthlyProduct?.price ?? PLAN_PRICES.monthly;
  const currencyCode =
    annualProduct?.currencyCode || monthlyProduct?.currencyCode || 'INR';

  // Base price for selected plan
  const basePrice = billingCycle === 'annual' ? annualAmount : monthlyAmount;

  const annualPriceLabel =
    annualProduct?.displayPrice || `${formatCurrencyWhole(PLAN_PRICES.annual)} / year`;
  const monthlyPriceLabel =
    monthlyProduct?.displayPrice || `${formatCurrencyWhole(PLAN_PRICES.monthly)} / month`;

  const monthlyPerDay = Math.max(1, Math.round(monthlyAmount / 30));
  const annualPerMonth = Math.max(1, Math.round(annualAmount / 12));
  const annualAtMonthlyCost = Math.round(monthlyAmount * 12);
  const annualSavingsAmount = Math.max(0, annualAtMonthlyCost - annualAmount);
  const annualDiscountPct =
    annualAtMonthlyCost > 0
      ? Math.round((annualSavingsAmount / annualAtMonthlyCost) * 100)
      : 0;

  // Compute final payable amount after coupon
  let finalAmount = basePrice;
  if (appliedCoupon && (appliedCoupon.valid || appliedCoupon.is_valid)) {
    if (appliedCoupon.discount_percentage === 100) {
      finalAmount = 0;
    } else if (appliedCoupon.discount_percentage > 0) {
      const discountAmount = Math.round(
        (basePrice * appliedCoupon.discount_percentage) / 100
      );
      finalAmount = Math.max(0, basePrice - discountAmount);
    }
  }

  const is100PercentDiscount =
    appliedCoupon?.discount_percentage === 100 || finalAmount === 0;

  // Primary Action CTA
  const handlePrimaryAction = async () => {
    if (primaryActionInFlightRef.current) return;
    primaryActionInFlightRef.current = true;
    setError(null);

    // 100% Coupon Instant Unlock Branch
    if (is100PercentDiscount && appliedCoupon?.code) {
      setLoading(true);
      const attemptScope = `${appliedCoupon.code}:${billingCycle}`;
      if (
        !redeemAttemptKeyRef.current ||
        redeemAttemptKeyRef.current.scope !== attemptScope
      ) {
        redeemAttemptKeyRef.current = {
          scope: attemptScope,
          key: createIdempotencyKey('cpn_redeem'),
        };
      }

      try {
        const redeemRes = await redeemCoupon(
          appliedCoupon.code,
          billingCycle,
          redeemAttemptKeyRef.current.key
        );
        redeemAttemptKeyRef.current = null;
        await syncLocalProTier();
        if (onSuccessRef.current) {
          await onSuccessRef.current(redeemRes);
        }

        if (isMountedRef.current) {
          Alert.alert(
            'Pro Access Unlocked',
            'Your promo code has been redeemed. CoreControl Pro is now active.',
            [
              {
                text: 'Start Using Pro',
                onPress: () => {
                  if (!hardWallRef.current && onCloseRef.current) {
                    onCloseRef.current();
                  }
                },
              },
            ],
            { cancelable: false }
          );
        }
        return;
      } catch (err) {
        const msg = err?.message || '';
        if (/already redeemed/i.test(msg) || err?.status === 400) {
          try {
            const fresh =
              typeof refreshSubscription === 'function'
                ? await refreshSubscription({ force: true })
                : null;
            const freshTier = String(fresh?.subscription_tier || '').toLowerCase();
            if (
              fresh &&
              (fresh.has_active_subscription ||
                fresh.can_access_premium ||
                ['pro', 'premium', 'lifetime'].includes(freshTier))
            ) {
              redeemAttemptKeyRef.current = null;
              await syncLocalProTier();
              if (onSuccessRef.current) {
                await onSuccessRef.current(fresh);
              }
              if (isMountedRef.current) {
                Alert.alert(
                  'Pro Access Unlocked',
                  'Your promo code has been redeemed. CoreControl Pro is now active.',
                  [
                    {
                      text: 'Start Using Pro',
                      onPress: () => {
                        if (!hardWallRef.current && onCloseRef.current) {
                          onCloseRef.current();
                        }
                      },
                    },
                  ],
                  { cancelable: false }
                );
              }
              return;
            }
          } catch (_refreshErr) {
            // Fall through to showing error message
          }
        }
        if (isMountedRef.current) {
          setError(err.message || 'Failed to redeem coupon. Please try again.');
        }
      } finally {
        primaryActionInFlightRef.current = false;
        if (isMountedRef.current) {
          setLoading(false);
        }
      }
      return;
    }

    // Defense-in-depth guard: never silently bill 100% if a partial coupon is present
    if (
      appliedCoupon &&
      Number(appliedCoupon.discount_percentage) > 0 &&
      Number(appliedCoupon.discount_percentage) < 100
    ) {
      primaryActionInFlightRef.current = false;
      setError(
        'Partial discount coupons are not supported on Google Play subscriptions. Remove the coupon or enter a 100% promo code.'
      );
      return;
    }

    // RevenueCat Subscription Branch
    if (canUsePlayBilling) {
      const sku = PLAY_SUBSCRIPTION_SKUS[billingCycle];
      const selectedProduct = playProducts[sku] || null;
      if (!selectedProduct?.pkg) {
        primaryActionInFlightRef.current = false;
        setError('Subscription package is still loading from the store. Please try again in a moment.');
        return;
      }
      setLoading(true);
      try {
        await configureRevenueCat(resolvedUserId);
        const customerInfo = await purchaseRevenueCatPackage(selectedProduct.pkg);
        const summary = extractEntitlementSummary(customerInfo);
        if (summary.isActive) {
          const syncRes = await syncRevenueCatEntitlement({
            product_id: summary.productId || sku,
            is_active: true,
            will_renew: summary.willRenew,
            expiration_date: summary.expirationDate,
          });
          await playHandlersRef.current.onPurchased?.(summary, syncRes);
        } else {
          primaryActionInFlightRef.current = false;
          if (isMountedRef.current) setLoading(false);
        }
      } catch (err) {
        primaryActionInFlightRef.current = false;
        if (isMountedRef.current) {
          setLoading(false);
        }
        if (err?.userCancelled) {
          return;
        }
        if (isMountedRef.current) {
          setError(err?.message || 'Subscription purchase failed. Please try again.');
        }
      }
      return;
    }

    primaryActionInFlightRef.current = false;
    // Fallback when Play Billing is unavailable (e.g., Expo Go or non-Android)
    setError(playUnavailableCopy);
  };

  const handleManageSubscription = async () => {
    if (manageInFlightRef.current || managing) return;
    manageInFlightRef.current = true;
    setManaging(true);
    try {
      await openRevenueCatManagement();
    } catch (err) {
      if (isMountedRef.current) {
        setError('Unable to open Google Play subscription settings.');
      }
    } finally {
      manageInFlightRef.current = false;
      if (isMountedRef.current) {
        setManaging(false);
      }
    }
  };

  const handleConfirmDeleteAccount = async ({ confirmation, email }) => {
    if (deleteAccountInFlightRef.current) return;
    deleteAccountInFlightRef.current = true;
    try {
      if (confirmation !== 'DELETE') {
        throw new Error('Confirmation string must be "DELETE" in capital letters.');
      }
      const expectedEmail = effectiveEmail.toLowerCase();
      if (expectedEmail && (email || '').trim().toLowerCase() !== expectedEmail) {
        throw new Error('Entered email does not match your account email.');
      }

      setDeletingAccount(true);
      if (typeof onDeleteAccount === 'function') {
        await onDeleteAccount({ confirmation, email });
      } else {
        let freshToken = null;
        if (auth && auth.currentUser) {
          try {
            freshToken = await auth.currentUser.getIdToken(true);
          } catch (tokErr) {
            if (__DEV__) {
              console.warn('Could not refresh ID token:', tokErr);
            }
          }
        }
        await deleteAccount(freshToken);
        if (auth && auth.currentUser) {
          try {
            await deleteUser(auth.currentUser);
          } catch (fbErr) {
            if (__DEV__) {
              console.warn('Firebase user deletion warning:', fbErr);
            }
          }
        }
        Alert.alert(
          'Account Deleted',
          'Your account and personal data have been permanently removed.'
        );
        if (typeof onSignOut === 'function') {
          await onSignOut();
        }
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

  const trialSubtitle = isPro
    ? 'Your membership gives you full AI intelligence and unlimited operations.'
    : hardWall
      ? effectiveReason ||
        'Your 7-day free trial has ended. Subscribe via Google Play to continue using CoreControl.'
      : daysRemaining > 0
        ? `Free trial active: ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} remaining. Subscribe anytime for uninterrupted Pro access.`
        : hoursRemaining > 0
          ? `Free trial active: ${hoursRemaining} hour${hoursRemaining === 1 ? '' : 's'} remaining. Subscribe anytime for uninterrupted Pro access.`
          : effectiveReason ||
            'Your 7-day free trial has ended. Subscribe via Google Play to continue using CoreControl.';

  const renderOfferBadge = (product) => {
    if (!product) return null;
    if (product.hasFreeTrial) {
      const label = product.freeTrialPeriod
        ? `Free Trial (${product.freeTrialPeriod})`
        : 'Free Trial Included';
      return (
        <View style={styles.offerBadge}>
          <Text style={styles.offerBadgeText}>{label}</Text>
        </View>
      );
    }
    if (product.hasIntroOffer && product.introDisplayPrice) {
      return (
        <View style={styles.offerBadge}>
          <Text style={styles.offerBadgeText}>
            Intro Offer: {product.introDisplayPrice}
          </Text>
        </View>
      );
    }
    return null;
  };

  return (
    <>
      <Modal
        visible={Boolean(visible) && !deleteAccountModalOpen}
        transparent={!hardWall}
        animationType="fade"
        onRequestClose={() => {
          if (!hardWall && onClose) {
            onClose();
          }
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardAvoid}
        >
          <View style={[styles.overlay, hardWall && styles.overlayHardWall]}>
            <View
              style={[
                styles.modalCard,
                hardWall && [
                  styles.modalCardHardWall,
                  {
                    paddingTop: Math.max(insets?.top || 0, 20),
                    paddingBottom: Math.max(insets?.bottom || 0, 20),
                  },
                ],
              ]}
            >
              {/* Close button hidden in hardWall mode */}
              {!hardWall && (
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={onClose}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  accessibilityRole="button"
                  accessibilityLabel="Close paywall modal"
                >
                  <CloseIcon size={16} color={colors.textSecondary} />
                </TouchableOpacity>
              )}

              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
              >
                {/* Crown Header */}
                <View style={styles.header}>
                  <View style={styles.crownCircle}>
                    <CrownIcon size={28} color={colors.primary} />
                  </View>
                  {hardWall && !isPro && (
                    <View style={styles.trialEndedPill}>
                      <Text style={styles.trialEndedPillText}>
                        7-DAY FREE TRIAL ENDED
                      </Text>
                    </View>
                  )}
                  <Text style={styles.title}>
                    {isPro
                      ? 'CoreControl Pro Active'
                      : hardWall
                        ? 'Continue with CoreControl Pro'
                        : 'Unlock CoreControl Pro'}
                  </Text>
                  <Text style={styles.subtitle}>{trialSubtitle}</Text>
                </View>

                {/* Suspended / Billing Issue Banner */}
                {isSuspended && (
                  <View style={styles.suspendedBanner}>
                    <Text style={styles.suspendedBannerTitle}>
                      Subscription On Hold - Payment Issue
                    </Text>
                    <Text style={styles.suspendedBannerText}>
                      Your Google Play subscription is on hold due to a payment issue. Update your payment method in Google Play to restore Pro access.
                    </Text>
                  </View>
                )}

                {/* Error Message */}
                {error && (
                  <View style={styles.errorBanner}>
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}

                {/* Feature Highlights Grid */}
                <View style={styles.featuresList}>
                  <View style={styles.featureItem}>
                    <View style={styles.featureIconBox}>
                      <RefreshIcon size={18} color={colors.primary} />
                    </View>
                    <View style={styles.featureTextWrapper}>
                      <Text style={styles.featureTitle}>Unlimited Meal Plan Rotations</Text>
                      <Text style={styles.featureDesc}>
                        Generate personalized recipes and shift goals on demand without waiting.
                      </Text>
                    </View>
                  </View>

                  <View style={styles.featureItem}>
                    <View style={styles.featureIconBox}>
                      <TargetIcon size={18} color={colors.primary} />
                    </View>
                    <View style={styles.featureTextWrapper}>
                      <Text style={styles.featureTitle}>Deep Macro & Calorie Precision</Text>
                      <Text style={styles.featureDesc}>
                        Sub-dish macro breakdowns calibrated for sustainable fitness progress.
                      </Text>
                    </View>
                  </View>

                  <View style={styles.featureItem}>
                    <View style={styles.featureIconBox}>
                      <SparkleIcon size={18} color={colors.primary} />
                    </View>
                    <View style={styles.featureTextWrapper}>
                      <Text style={styles.featureTitle}>Instant AI Photo Nutritionist</Text>
                      <Text style={styles.featureDesc}>
                        High-accuracy visual scanning for complex plates, mixed dishes, and ingredients.
                      </Text>
                    </View>
                  </View>

                  <View style={styles.featureItem}>
                    <View style={styles.featureIconBox}>
                      <ShieldIcon size={18} color={colors.primary} />
                    </View>
                    <View style={styles.featureTextWrapper}>
                      <Text style={styles.featureTitle}>Streak Protection & Full History</Text>
                      <Text style={styles.featureDesc}>
                        Permanent calendar logs, PDF meal plan exports, and automated grocery lists.
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Subscription Plan Selector Cards */}
                {!isPro && (
                  <View style={styles.plansSection}>
                    <Text style={styles.plansSectionLabel}>Choose Your Plan</Text>

                    <TouchableOpacity
                      style={[
                        styles.planCard,
                        billingCycle === 'annual' && styles.planCardSelected,
                      ]}
                      onPress={() => setBillingCycle('annual')}
                      activeOpacity={0.85}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: billingCycle === 'annual' }}
                      accessibilityLabel={`Annual plan ${annualPriceLabel}`}
                    >
                      <View style={styles.planCardTopRow}>
                        <View style={styles.planTitleRow}>
                          <Text style={styles.planName}>Annual Pro</Text>
                          <View style={styles.bestValueBadge}>
                            <Text style={styles.bestValueBadgeText}>
                              {annualDiscountPct > 0 ? `SAVE ${annualDiscountPct}%` : 'BEST VALUE'}
                            </Text>
                          </View>
                        </View>
                        <View
                          style={[
                            styles.radioOuter,
                            billingCycle === 'annual' && styles.radioOuterSelected,
                          ]}
                        >
                          {billingCycle === 'annual' && (
                            <View style={styles.radioInner} />
                          )}
                        </View>
                      </View>
                      <View style={styles.planPriceRow}>
                        <Text style={styles.planPrice}>{annualPriceLabel}</Text>
                        {annualSavingsAmount > 0 && (
                          <Text style={styles.planComparePrice}>
                            {formatCurrencyWhole(annualAtMonthlyCost, currencyCode)}/yr
                          </Text>
                        )}
                      </View>
                      <Text style={styles.planSubtext}>
                        Only {formatCurrencyWhole(annualPerMonth, currencyCode)}/month
                        {annualSavingsAmount > 0
                          ? ` · Save ${formatCurrencyWhole(annualSavingsAmount, currencyCode)} vs monthly`
                          : ''}
                        . Billed annually via Google Play.
                      </Text>
                      <Text style={styles.habitPositioningText}>
                        Building a habit goes a long way.
                      </Text>
                      {renderOfferBadge(annualProduct)}
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.planCard,
                        billingCycle === 'monthly' && styles.planCardSelected,
                      ]}
                      onPress={() => setBillingCycle('monthly')}
                      activeOpacity={0.85}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: billingCycle === 'monthly' }}
                      accessibilityLabel={`Monthly plan ${monthlyPriceLabel}`}
                    >
                      <View style={styles.planCardTopRow}>
                        <View style={styles.planTitleRow}>
                          <Text style={styles.planName}>Monthly Pro</Text>
                        </View>
                        <View
                          style={[
                            styles.radioOuter,
                            billingCycle === 'monthly' && styles.radioOuterSelected,
                          ]}
                        >
                          {billingCycle === 'monthly' && (
                            <View style={styles.radioInner} />
                          )}
                        </View>
                      </View>
                      <Text style={styles.planPrice}>{monthlyPriceLabel}</Text>
                      <Text style={styles.planSubtext}>
                        Only ~{formatCurrencyWhole(monthlyPerDay, currencyCode)}/day · Flexible monthly billing via Google Play.
                      </Text>
                      {renderOfferBadge(monthlyProduct)}
                    </TouchableOpacity>

                    {/* Optional Collapsed Promo Code Disclosure */}
                    <View style={styles.promoWrapper}>
                      <TouchableOpacity
                        style={styles.promoToggleBtn}
                        onPress={() => setPromoExpanded((prev) => !prev)}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel="Toggle promo code entry"
                      >
                        <TagIcon size={14} color={colors.primary} />
                        <Text style={styles.promoToggleText}>
                          {promoExpanded ? 'Hide promo code' : 'Have a promo code?'}
                        </Text>
                      </TouchableOpacity>

                      {promoExpanded && (
                        <View style={styles.couponSection}>
                          {appliedCoupon ? (
                            <View style={styles.appliedCouponRow}>
                              <View style={styles.appliedPill}>
                                <CheckIcon size={14} color={colors.primary} />
                                <Text style={styles.appliedPillText}>
                                  {appliedCoupon.code} (
                                  {appliedCoupon.discount_percentage === 100
                                    ? '100% OFF - Pro Access'
                                    : `${appliedCoupon.discount_percentage}% OFF`}
                                  )
                                </Text>
                              </View>
                              <TouchableOpacity
                                style={styles.removeCouponBtn}
                                onPress={handleRemoveCoupon}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              >
                                <Text style={styles.removeCouponText}>Remove</Text>
                              </TouchableOpacity>
                            </View>
                          ) : (
                            <View style={styles.couponInputRow}>
                              <TextInput
                                style={styles.couponInput}
                                placeholder="Enter promo code"
                                placeholderTextColor={colors.textSecondary}
                                value={couponCode}
                                onChangeText={(text) => {
                                  redeemAttemptKeyRef.current = null;
                                  setCouponCode(text.toUpperCase());
                                  setCouponError(null);
                                }}
                                autoCapitalize="characters"
                                autoCorrect={false}
                                editable={!couponLoading}
                              />
                              <TouchableOpacity
                                style={[
                                  styles.applyCouponBtn,
                                  (!couponCode.trim() || couponLoading) &&
                                    styles.applyCouponBtnDisabled,
                                ]}
                                onPress={() => handleApplyCoupon()}
                                disabled={!couponCode.trim() || couponLoading}
                                activeOpacity={0.8}
                              >
                                {couponLoading ? (
                                  <ActivityIndicator
                                    size="small"
                                    color={colors.textOnPrimary}
                                  />
                                ) : (
                                  <Text style={styles.applyCouponBtnText}>Apply</Text>
                                )}
                              </TouchableOpacity>
                            </View>
                          )}

                          {couponError && (
                            <Text style={styles.couponErrorText}>{couponError}</Text>
                          )}
                        </View>
                      )}
                    </View>
                  </View>
                )}

                {/* Primary & Recovery Action Section */}
                <View style={styles.actionSection}>
                  {!isPro ? (
                    <>
                      {is100PercentDiscount ? (
                        <TouchableOpacity
                          style={[
                            styles.upgradeBtn,
                            styles.freeClaimBtn,
                            loading && styles.upgradeBtnDisabled,
                          ]}
                          onPress={handlePrimaryAction}
                          disabled={loading}
                          activeOpacity={0.85}
                          accessibilityRole="button"
                          accessibilityLabel="Activate Promo Access"
                        >
                          {loading ? (
                            <ActivityIndicator color={colors.textOnPrimary} size="small" />
                          ) : (
                            <Text style={styles.upgradeBtnText}>
                              Activate Promo Access
                            </Text>
                          )}
                        </TouchableOpacity>
                      ) : canUsePlayBilling ? (
                        <TouchableOpacity
                          style={[
                            styles.upgradeBtn,
                            (loading || restoring) && styles.upgradeBtnDisabled,
                          ]}
                          onPress={handlePrimaryAction}
                          disabled={loading || restoring}
                          activeOpacity={0.85}
                          accessibilityRole="button"
                          accessibilityLabel="Subscribe via Google Play"
                        >
                          {loading ? (
                            <ActivityIndicator color={colors.textOnPrimary} size="small" />
                          ) : (
                            <Text style={styles.upgradeBtnText}>
                              Subscribe via Google Play
                            </Text>
                          )}
                        </TouchableOpacity>
                      ) : (
                        <View style={styles.playUnavailableBox}>
                          <Text style={styles.playUnavailableTitle}>
                            Google Play Billing Required
                          </Text>
                          <Text style={styles.playUnavailableText}>
                            {playUnavailableCopy}
                          </Text>
                        </View>
                      )}

                      {/* Recovery & Subscription Management Actions */}
                      <View style={styles.secondaryActionsBlock}>
                        <TouchableOpacity
                          style={styles.secondaryActionBtn}
                          onPress={() => handleRestorePurchases()}
                          disabled={loading || restoring}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityLabel="Restore Google Play Purchases"
                        >
                          {restoring ? (
                            <ActivityIndicator color={colors.primary} size="small" />
                          ) : (
                            <Text style={styles.secondaryActionBtnText}>
                              Restore Google Play Purchases
                            </Text>
                          )}
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[
                            styles.secondaryActionBtn,
                            isSuspended && styles.manageProminentBtn,
                          ]}
                          onPress={handleManageSubscription}
                          disabled={managing}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityLabel="Manage Subscription"
                        >
                          {managing ? (
                            <ActivityIndicator
                              color={isSuspended ? colors.textOnPrimary : colors.primary}
                              size="small"
                            />
                          ) : (
                            <Text
                              style={[
                                styles.secondaryActionBtnText,
                                isSuspended && styles.manageProminentBtnText,
                              ]}
                            >
                              Manage Subscription
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    </>
                  ) : (
                    <>
                      <View style={styles.proActiveBox}>
                        <CheckIcon size={20} color={colors.primary} />
                        <Text style={styles.proActiveText}>Pro Membership Active</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.secondaryActionBtn}
                        onPress={handleManageSubscription}
                        disabled={managing}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel="Manage Subscription"
                      >
                        {managing ? (
                          <ActivityIndicator color={colors.primary} size="small" />
                        ) : (
                          <Text style={styles.secondaryActionBtnText}>
                            Manage Subscription
                          </Text>
                        )}
                      </TouchableOpacity>
                    </>
                  )}

                  {/* Account Compliance Actions (Sign Out & Delete Account) */}
                  {(hardWall || typeof onSignOut === 'function' || typeof onDeleteAccount === 'function') && (
                    <View style={styles.accountComplianceSection}>
                      {typeof onSignOut === 'function' && (
                        <TouchableOpacity
                          style={styles.signOutBtn}
                          onPress={onSignOut}
                          disabled={loading || restoring || deletingAccount}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityLabel="Sign Out / Switch Account"
                        >
                          <Text style={styles.signOutBtnText}>
                            Sign Out / Switch Account
                          </Text>
                        </TouchableOpacity>
                      )}

                      {(hardWall || typeof onDeleteAccount === 'function' || typeof onSignOut === 'function') && (
                        <TouchableOpacity
                          style={styles.deleteAccountBtn}
                          onPress={() => setDeleteAccountModalOpen(true)}
                          disabled={loading || restoring || deletingAccount}
                          activeOpacity={0.75}
                          accessibilityRole="button"
                          accessibilityLabel="Delete Account"
                        >
                          <Text style={styles.deleteAccountBtnText}>
                            Delete Account
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Account Deletion Two-Factor Confirmation Modal */}
      <SafeActionModal
        visible={deleteAccountModalOpen}
        onClose={() => setDeleteAccountModalOpen(false)}
        onConfirm={handleConfirmDeleteAccount}
        title="Delete CoreControl Account"
        description="This permanently erases your account, profile, meal logs, weight history, and subscription records."
        itemizedWarnings={[
          'All logged meals, photos, and nutrition history',
          'All weight logs, streak records, and AI meal plans',
          'Your CoreControl account authentication identity',
          ...(isPro
            ? ['Active Google Play / App Store subscriptions are NOT canceled automatically — cancel in Store Settings to avoid future charges']
            : []),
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

const styles = StyleSheet.create({
  keyboardAvoid: {
    flex: 1,
    justifyContent: 'center',
  },
  overlay: {
    flex: 1,
    backgroundColor: colors.surfaceOverlay || 'rgba(24, 38, 25, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  overlayHardWall: {
    padding: 0,
    backgroundColor: colors.background || '#FAF7F2',
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '92%',
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    position: 'relative',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.15,
        shadowRadius: 16,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  modalCardHardWall: {
    flex: 1,
    width: '100%',
    maxWidth: '100%',
    maxHeight: '100%',
    borderRadius: 0,
    borderWidth: 0,
    backgroundColor: colors.background || '#FAF7F2',
    ...Platform.select({
      ios: {
        shadowOpacity: 0,
      },
      android: {
        elevation: 0,
      },
    }),
  },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 10,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  scrollContent: {
    paddingBottom: 24,
  },
  header: {
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 16,
  },
  crownCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primaryLight || '#EDF4E8',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: colors.primary || '#2E6B34',
  },
  trialEndedPill: {
    backgroundColor: colors.dangerSubtle || '#FCEBE8',
    borderWidth: 1,
    borderColor: colors.danger || '#D95D4E',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 8,
  },
  trialEndedPillText: {
    color: colors.dangerText || '#C04537',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    textAlign: 'center',
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  subtitle: {
    fontSize: 13,
    color: colors.textSecondary || '#667766',
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 8,
  },
  errorBanner: {
    backgroundColor: colors.dangerSubtle || '#FCEBE8',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(217, 93, 78, 0.35)',
  },
  errorText: {
    color: colors.dangerText || '#C04537',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  suspendedBanner: {
    backgroundColor: colors.warningSubtle || '#FCF6E8',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.warningBorder || 'rgba(223, 160, 53, 0.45)',
  },
  suspendedBannerTitle: {
    color: colors.dangerText || '#C04537',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 4,
  },
  suspendedBannerText: {
    color: colors.textPrimary || '#1A241A',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  featuresList: {
    gap: 12,
    marginBottom: 18,
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  featureIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.primaryLight || '#EDF4E8',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 1,
  },
  featureTextWrapper: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 2,
  },
  featureDesc: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    lineHeight: 17,
  },
  plansSection: {
    gap: 10,
    marginBottom: 18,
  },
  plansSectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 2,
  },
  planCard: {
    minHeight: 76,
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    borderColor: colors.border || '#E8E2D8',
  },
  planCardSelected: {
    borderColor: colors.primary || '#2E6B34',
    backgroundColor: colors.primaryLight || '#EDF4E8',
  },
  planCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  planTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  planName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
  },
  bestValueBadge: {
    backgroundColor: colors.primary || '#2E6B34',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  bestValueBadgeText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.borderHover || '#D2C9BB',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface || '#FFFFFF',
  },
  radioOuterSelected: {
    borderColor: colors.primary || '#2E6B34',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary || '#2E6B34',
  },
  planPriceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginBottom: 2,
  },
  planPrice: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.primary || '#2E6B34',
    marginBottom: 2,
  },
  planComparePrice: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted || '#8B9A8B',
    textDecorationLine: 'line-through',
  },
  planSubtext: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    lineHeight: 17,
  },
  habitPositioningText: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary || '#2E6B34',
  },
  offerBadge: {
    alignSelf: 'flex-start',
    marginTop: 8,
    backgroundColor: colors.surface || '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  offerBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary || '#2E6B34',
  },
  promoWrapper: {
    marginTop: 4,
  },
  promoToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 48,
    paddingVertical: 8,
  },
  promoToggleText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary || '#2E6B34',
  },
  couponSection: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    gap: 8,
  },
  couponInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  couponInput: {
    flex: 1,
    minHeight: 48,
    backgroundColor: colors.surface || '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    borderRadius: 8,
    paddingHorizontal: 12,
    color: colors.textPrimary || '#1A241A',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  applyCouponBtn: {
    backgroundColor: colors.primary || '#2E6B34',
    paddingHorizontal: 16,
    minHeight: 48,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  applyCouponBtnDisabled: {
    opacity: 0.4,
  },
  applyCouponBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
  },
  appliedCouponRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  appliedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  appliedPillText: {
    color: colors.primary || '#2E6B34',
    fontSize: 12,
    fontWeight: '700',
  },
  removeCouponBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  removeCouponText: {
    color: colors.dangerText || '#C04537',
    fontSize: 12,
    fontWeight: '600',
  },
  couponErrorText: {
    color: colors.dangerText || '#C04537',
    fontSize: 12,
  },
  actionSection: {
    gap: 10,
  },
  upgradeBtn: {
    minHeight: 52,
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary || '#2E6B34',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 4,
  },
  freeClaimBtn: {
    backgroundColor: colors.primary || '#2E6B34',
  },
  playUnavailableBox: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playUnavailableTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 4,
    textAlign: 'center',
  },
  playUnavailableText: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    textAlign: 'center',
    lineHeight: 18,
    fontWeight: '500',
  },
  upgradeBtnDisabled: {
    opacity: 0.6,
  },
  upgradeBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  secondaryActionsBlock: {
    gap: 8,
    marginTop: 4,
  },
  secondaryActionBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    backgroundColor: colors.surface || '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  secondaryActionBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary || '#2E6B34',
  },
  manageProminentBtn: {
    backgroundColor: colors.primary || '#2E6B34',
    borderColor: colors.primary || '#2E6B34',
  },
  manageProminentBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
  },
  accountComplianceSection: {
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border || '#E8E2D8',
    gap: 8,
  },
  signOutBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  signOutBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary || '#1A241A',
  },
  deleteAccountBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(217, 93, 78, 0.35)',
    backgroundColor: colors.dangerSubtle || '#FCEBE8',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  deleteAccountBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.dangerText || '#C04537',
  },
  proActiveBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  proActiveText: {
    color: colors.primary || '#2E6B34',
    fontSize: 14,
    fontWeight: '700',
  },
});
