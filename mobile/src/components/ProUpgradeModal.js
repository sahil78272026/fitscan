import React, { useState } from 'react';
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
} from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  validateCoupon,
  redeemCoupon,
  createPaymentOrder,
  verifyPaymentSignature,
} from '../services/api';
import RazorpayCheckoutModal from './RazorpayCheckoutModal';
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
  annual: 999,
  monthly: 149,
};

export default function ProUpgradeModal({
  visible,
  onClose,
  currentTier = 'free',
  daysRemaining = 0,
  onSuccess,
}) {
  const [billingCycle, setBillingCycle] = useState('annual'); // 'annual' | 'monthly'
  const [couponCode, setCouponCode] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponError, setCouponError] = useState(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Razorpay Checkout Modal State
  const [checkoutVisible, setCheckoutVisible] = useState(false);
  const [activeOrderData, setActiveOrderData] = useState(null);

  if (!visible) return null;

  const isPro = (currentTier || 'free').toLowerCase() === 'pro';

  // Base price for selected plan
  const basePrice = PLAN_PRICES[billingCycle] || 999;

  // Compute final payable amount after coupon
  let finalAmount = basePrice;
  let discountAmount = 0;
  if (appliedCoupon && (appliedCoupon.valid || appliedCoupon.is_valid)) {
    if (appliedCoupon.discount_percentage === 100) {
      finalAmount = 0;
      discountAmount = basePrice;
    } else if (appliedCoupon.discount_percentage > 0) {
      discountAmount = Math.round((basePrice * appliedCoupon.discount_percentage) / 100);
      finalAmount = Math.max(0, basePrice - discountAmount);
    }
  }

  const is100PercentDiscount = appliedCoupon?.discount_percentage === 100 || finalAmount === 0;

  // Validate coupon handler
  const handleApplyCoupon = async (overrideCode = null) => {
    const raw = typeof overrideCode === 'string' ? overrideCode : couponCode;
    const trimmed = raw.trim().toUpperCase();
    if (!trimmed) {
      setCouponError('Please enter a coupon code.');
      return;
    }

    setCouponLoading(true);
    setCouponError(null);
    if (typeof overrideCode === 'string') {
      setCouponCode(trimmed);
    }

    try {
      const res = await validateCoupon(trimmed, billingCycle);
      if (res && (res.valid || res.is_valid)) {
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
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponCode('');
    setCouponError(null);
  };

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

  // Primary Action CTA
  const handlePrimaryAction = async () => {
    setError(null);

    // 100% Coupon Instant Unlock Branch (Bypasses Razorpay completely!)
    if (is100PercentDiscount && appliedCoupon?.code) {
      setLoading(true);
      try {
        const redeemRes = await redeemCoupon(appliedCoupon.code, billingCycle);
        await syncLocalProTier();

        Alert.alert(
          'Pro Access Unlocked',
          'Congratulations! Your 100% promo code has been redeemed. CoreControl Pro is now active.',
          [{ text: 'Start Using Pro', onPress: () => {
            if (onSuccess) onSuccess(redeemRes);
            onClose();
          }}]
        );
        return;
      } catch (err) {
        setError(err.message || 'Failed to redeem coupon. Please try again.');
      } finally {
        setLoading(false);
      }
      return;
    }

    // Direct gateway checkout disabled for store compliance
    setError('Please enter a valid promo code to unlock Pro membership.');
  };

  // Razorpay Checkout Success Bridge Handler
  const handleCheckoutSuccess = async (response) => {
    setCheckoutVisible(false);
    setLoading(true);
    setError(null);

    try {
      const verifyRes = await verifyPaymentSignature({
        razorpay_order_id: response.razorpay_order_id,
        razorpay_payment_id: response.razorpay_payment_id,
        razorpay_signature: response.razorpay_signature,
      });

      await syncLocalProTier();

      Alert.alert(
        'Payment Successful',
        'Your CoreControl Pro membership has been activated successfully.',
        [{ text: 'Continue', onPress: () => {
          if (onSuccess) onSuccess(verifyRes);
          onClose();
        }}]
      );
    } catch (err) {
      setError(err.message || 'Payment verification failed. Please contact support.');
    } finally {
      setLoading(false);
    }
  };

  const handleCheckoutFailure = (checkoutError) => {
    setCheckoutVisible(false);
    setError(checkoutError?.description || 'Payment was unsuccessful or cancelled.');
  };

  const handleCheckoutDismiss = () => {
    setCheckoutVisible(false);
  };

  return (
    <>
      <Modal
        visible={visible && !checkoutVisible}
        transparent
        animationType="fade"
        onRequestClose={onClose}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardAvoid}
        >
          <View style={styles.overlay}>
            <View style={styles.modalCard}>
              {/* Close button */}
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={onClose}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="button"
                accessibilityLabel="Close paywall modal"
              >
                <CloseIcon size={16} color={colors.textSecondary} />
              </TouchableOpacity>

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
                  <Text style={styles.title}>
                    {isPro ? 'CoreControl Pro Active' : 'Unlock CoreControl Pro'}
                  </Text>
                  <Text style={styles.subtitle}>
                    {daysRemaining > 0 && !isPro ? (
                      `Free trial active: ${daysRemaining} day${daysRemaining > 1 ? 's' : ''} remaining. Upgrade anytime for permanent Pro access.`
                    ) : isPro ? (
                      'Your membership gives you full AI intelligence and unlimited operations.'
                    ) : (
                      '7-day free trial expired. Enter your Early Bird promo code to unlock instant access.'
                    )}
                  </Text>
                </View>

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

                {/* Early Bird Access & Promo Code Section */}
                {!isPro && (
                  <View style={styles.earlyBirdSection}>
                    <View style={styles.earlyBirdBanner}>
                      <View style={styles.earlyBirdHeader}>
                        <View style={styles.earlyBirdBadge}>
                          <SparkleIcon size={12} color={colors.primary} />
                          <Text style={styles.earlyBirdBadgeText}>EARLY BIRD SPECIAL ACCESS</Text>
                        </View>
                      </View>
                      <Text style={styles.earlyBirdTitle}>Complimentary Launch Access</Text>
                      <Text style={styles.earlyBirdDesc}>
                        Direct payment plans are upcoming soon. During our early bird launch period, full CoreControl Pro access is 100% free with access code TESTFREE.
                      </Text>
                      <TouchableOpacity
                        style={styles.quickFillBtn}
                        onPress={() => {
                          setCouponCode('TESTFREE');
                          handleApplyCoupon('TESTFREE');
                        }}
                        disabled={couponLoading}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel="Activate TESTFREE 100% Free"
                      >
                        <SparkleIcon size={14} color={colors.primary} />
                        <Text style={styles.quickFillBtnText}>Activate TESTFREE (100% Free)</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Promo Code Input Section */}
                    <View style={styles.couponSection}>
                      <View style={styles.couponHeader}>
                        <TagIcon size={14} color={colors.primary} />
                        <Text style={styles.couponLabel}>Enter Early Bird Promo Code</Text>
                      </View>

                      {appliedCoupon ? (
                        <View style={styles.appliedCouponRow}>
                          <View style={styles.appliedPill}>
                            <CheckIcon size={14} color="#4ADE80" />
                            <Text style={styles.appliedPillText}>
                              {appliedCoupon.code} (
                              {appliedCoupon.discount_percentage === 100
                                ? '100% OFF • Free Pro Access'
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
                            placeholder="e.g. TESTFREE"
                            placeholderTextColor="#6B5E4E"
                            value={couponCode}
                            onChangeText={(text) => {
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
                              (!couponCode.trim() || couponLoading) && styles.applyCouponBtnDisabled,
                            ]}
                            onPress={handleApplyCoupon}
                            disabled={!couponCode.trim() || couponLoading}
                            activeOpacity={0.8}
                          >
                            {couponLoading ? (
                              <ActivityIndicator size="small" color="#221803" />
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
                  </View>
                )}

                {/* Action Section */}
                <View style={styles.actionSection}>
                  {!isPro ? (
                    is100PercentDiscount ? (
                      <TouchableOpacity
                        style={[
                          styles.upgradeBtn,
                          styles.freeClaimBtn,
                          loading && styles.upgradeBtnDisabled,
                        ]}
                        onPress={handlePrimaryAction}
                        disabled={loading}
                        activeOpacity={0.85}
                      >
                        {loading ? (
                          <ActivityIndicator color="#221803" size="small" />
                        ) : (
                          <Text style={styles.upgradeBtnText}>
                            Claim 100% Free Access Instantly
                          </Text>
                        )}
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.couponOnlyNoticeBox}>
                        <Text style={styles.couponOnlyNoticeText}>
                          Enter code TESTFREE or your early bird promo code above to activate Pro membership.
                        </Text>
                      </View>
                    )
                  ) : (
                    <View style={styles.proActiveBox}>
                      <CheckIcon size={20} color="#4ADE80" />
                      <Text style={styles.proActiveText}>Pro Membership Active</Text>
                    </View>
                  )}
                </View>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* In-App Razorpay Checkout WebView Modal */}
      <RazorpayCheckoutModal
        visible={checkoutVisible}
        orderData={activeOrderData}
        onSuccess={handleCheckoutSuccess}
        onFailure={handleCheckoutFailure}
        onDismiss={handleCheckoutDismiss}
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
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '90%',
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
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  scrollContent: {
    paddingBottom: 20,
  },
  header: {
    alignItems: 'center',
    marginTop: 6,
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
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    textAlign: 'center',
    marginBottom: 6,
    letterSpacing: 0.3,
  },
  subtitle: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 8,
  },
  errorBanner: {
    backgroundColor: colors.dangerSubtle || '#FCEBE8',
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(217, 93, 78, 0.35)',
  },
  errorText: {
    color: colors.dangerText || '#C04537',
    fontSize: 12,
    textAlign: 'center',
  },
  featuresList: {
    gap: 12,
    marginBottom: 18,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  featureIconBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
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
    fontSize: 11,
    color: colors.textSecondary || '#667766',
    lineHeight: 15,
  },
  earlyBirdSection: {
    gap: 12,
    marginBottom: 18,
  },
  earlyBirdBanner: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  earlyBirdHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  earlyBirdBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  earlyBirdBadgeText: {
    color: colors.primary || '#2E6B34',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  earlyBirdTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 4,
  },
  earlyBirdDesc: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    lineHeight: 17,
  },
  quickFillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surface || '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.primary || '#2E6B34',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginTop: 12,
  },
  quickFillBtnText: {
    color: colors.primary || '#2E6B34',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  couponSection: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    gap: 8,
  },
  couponHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  couponLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary || '#667766',
  },
  couponInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  couponInput: {
    flex: 1,
    height: 44,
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
    height: 44,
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
    fontSize: 11,
    fontWeight: '600',
  },
  couponErrorText: {
    color: colors.dangerText || '#C04537',
    fontSize: 11,
  },
  actionSection: {
    gap: 8,
  },
  upgradeBtn: {
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    shadowColor: colors.primary || '#2E6B34',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 4,
  },
  freeClaimBtn: {
    backgroundColor: colors.primary || '#2E6B34',
    shadowColor: colors.primary || '#2E6B34',
    elevation: 4,
  },
  couponOnlyNoticeBox: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  couponOnlyNoticeText: {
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
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.2,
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
