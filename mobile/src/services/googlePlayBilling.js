import { Linking, Platform } from 'react-native';
import { verifyGooglePlayPurchase } from './api';

export const GOOGLE_PLAY_PACKAGE_NAME = 'com.fitscan.wellness';

export const PLAY_SUBSCRIPTION_SKUS = {
  monthly: 'pro_monthly',
  annual: 'pro_annual',
};

export const GOOGLE_PLAY_SKUS = PLAY_SUBSCRIPTION_SKUS;

export const GOOGLE_PLAY_SKU_LIST = [
  PLAY_SUBSCRIPTION_SKUS.monthly,
  PLAY_SUBSCRIPTION_SKUS.annual,
];

const RECOVERABLE_DISCONNECT_CODES = new Set([
  'service-disconnected',
  'not-prepared',
  'connection-closed',
  'init-connection',
]);

let expoIapCache = null;
let expoIapLoadFailed = false;
let isConnected = false;
let connectPromise = null;

function getExpoConstants() {
  try {
    const mod = require('expo-constants');
    return mod?.default || mod || null;
  } catch (err) {
    return null;
  }
}

export function isExpoGoEnvironment() {
  try {
    if (globalThis?.expo?.modules?.ExpoGo) {
      return true;
    }
    const constants = getExpoConstants();
    if (!constants) {
      return false;
    }
    if (constants.executionEnvironment === 'storeClient') {
      return true;
    }
    if (constants.appOwnership === 'expo') {
      return true;
    }
    return false;
  } catch (err) {
    return false;
  }
}

function getIapModule() {
  if (Platform.OS !== 'android' || isExpoGoEnvironment()) {
    return null;
  }
  if (expoIapCache) {
    return expoIapCache;
  }
  if (expoIapLoadFailed) {
    return null;
  }
  try {
    const mod = require('expo-iap');
    if (!mod || typeof mod !== 'object') {
      expoIapLoadFailed = true;
      return null;
    }
    expoIapCache = mod;
    return expoIapCache;
  } catch (err) {
    expoIapLoadFailed = true;
    if (__DEV__) {
      console.warn('[GooglePlayBilling] Failed to load expo-iap:', err);
    }
    return null;
  }
}

export function isGooglePlayBillingAvailable() {
  if (Platform.OS !== 'android' || isExpoGoEnvironment()) {
    return false;
  }
  const iap = getIapModule();
  if (!iap) {
    return false;
  }
  try {
    if (typeof iap.isNitroReady === 'function' && !iap.isNitroReady()) {
      return false;
    }
    return (
      typeof iap.initConnection === 'function' &&
      typeof iap.fetchProducts === 'function' &&
      typeof iap.requestPurchase === 'function' &&
      typeof iap.getAvailablePurchases === 'function' &&
      typeof iap.finishTransaction === 'function' &&
      typeof iap.purchaseUpdatedListener === 'function' &&
      typeof iap.purchaseErrorListener === 'function'
    );
  } catch (err) {
    return false;
  }
}

function getDisconnectCodeSet(iap) {
  const codes = new Set(RECOVERABLE_DISCONNECT_CODES);
  if (iap?.ErrorCode) {
    if (iap.ErrorCode.ServiceDisconnected) codes.add(iap.ErrorCode.ServiceDisconnected);
    if (iap.ErrorCode.NotPrepared) codes.add(iap.ErrorCode.NotPrepared);
    if (iap.ErrorCode.ConnectionClosed) codes.add(iap.ErrorCode.ConnectionClosed);
    if (iap.ErrorCode.InitConnection) codes.add(iap.ErrorCode.InitConnection);
  }
  return codes;
}

function isRecoverableDisconnectError(err, iap) {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const code = typeof err.code === 'string' ? err.code : '';
  return getDisconnectCodeSet(iap).has(code);
}

function getFriendlyPlayError(
  iap,
  err,
  fallbackMessage = 'Google Play purchase failed. Please try again.'
) {
  if (!err) return fallbackMessage;
  if (typeof iap?.getUserFriendlyErrorMessage === 'function') {
    try {
      const friendly = iap.getUserFriendlyErrorMessage(err);
      if (
        friendly &&
        typeof friendly === 'string' &&
        friendly !== 'An unexpected error occurred'
      ) {
        return friendly;
      }
    } catch (e) {
      // Fall back to raw message below
    }
  }
  if (typeof err?.message === 'string' && err.message.trim()) {
    return err.message;
  }
  return fallbackMessage;
}

export function getFriendlyBillingError(
  err,
  fallbackMessage = 'Google Play purchase failed. Please try again.'
) {
  return getFriendlyPlayError(getIapModule(), err, fallbackMessage);
}

export async function ensurePlayConnection() {
  if (!isGooglePlayBillingAvailable()) {
    throw new Error('Google Play Billing is not available on this device or build.');
  }
  const iap = getIapModule();
  if (!iap) {
    throw new Error('Google Play Billing module could not be initialized.');
  }
  if (isConnected) {
    return true;
  }
  if (connectPromise) {
    return connectPromise;
  }
  connectPromise = (async () => {
    try {
      const connected = await iap.initConnection();
      isConnected = Boolean(connected);
      if (!isConnected) {
        throw new Error('Unable to connect to Google Play Billing.');
      }
      return true;
    } catch (err) {
      isConnected = false;
      throw err;
    } finally {
      connectPromise = null;
    }
  })();
  return connectPromise;
}

export async function endPlayConnection() {
  isConnected = false;
  connectPromise = null;
  const iap = getIapModule();
  if (!iap || typeof iap.endConnection !== 'function') {
    return false;
  }
  try {
    await iap.endConnection();
    return true;
  } catch (err) {
    if (__DEV__) {
      console.warn('[GooglePlayBilling] Failed to close connection cleanly:', err);
    }
    return false;
  }
}

async function withDisconnectRecovery(operation) {
  await ensurePlayConnection();
  const iap = getIapModule();
  try {
    return await operation(iap);
  } catch (err) {
    if (isRecoverableDisconnectError(err, iap)) {
      isConnected = false;
      await ensurePlayConnection();
      return operation(iap);
    }
    throw err;
  }
}

export function sanitizeObfuscatedAccountId(accountId) {
  if (accountId === null || accountId === undefined) {
    return null;
  }
  const normalized = String(accountId).trim();
  if (!normalized || normalized.length > 64) {
    return null;
  }
  return normalized;
}

function getOfferToken(offer) {
  const token = offer?.offerTokenAndroid || offer?.offerToken || null;
  return typeof token === 'string' && token.trim().length > 0 ? token.trim() : null;
}

function getOfferId(offer) {
  const id = offer?.id || offer?.offerId || null;
  return typeof id === 'string' && id.trim().length > 0 ? id.trim() : null;
}

function getPricingPhaseList(offer) {
  const list =
    offer?.pricingPhasesAndroid?.pricingPhaseList ||
    offer?.pricingPhases?.pricingPhaseList ||
    [];
  return Array.isArray(list) ? list : [];
}

function isZeroMicros(val) {
  if (
    val === null ||
    val === undefined ||
    typeof val === 'boolean' ||
    typeof val === 'object'
  ) {
    return false;
  }
  if (String(val).trim() === '') {
    return false;
  }
  const num = Number(val);
  return Number.isFinite(num) && num === 0;
}

function getPositiveMicros(val) {
  if (
    val === null ||
    val === undefined ||
    typeof val === 'boolean' ||
    typeof val === 'object'
  ) {
    return NaN;
  }
  if (String(val).trim() === '') {
    return NaN;
  }
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : NaN;
}

function isPositiveMicros(val) {
  return Number.isFinite(getPositiveMicros(val));
}

function isFreeTrialOffer(offer) {
  if (!offer) return false;
  if (offer.paymentMode === 'free-trial') {
    return true;
  }
  const phases = getPricingPhaseList(offer);
  return phases.some(
    (phase) => phase && isZeroMicros(phase.priceAmountMicros)
  );
}

function isIntroOrPromoOffer(offer) {
  if (!offer) return false;
  if (
    offer.paymentMode === 'pay-as-you-go' ||
    offer.paymentMode === 'pay-up-front' ||
    offer.type === 'introductory' ||
    offer.type === 'promotional'
  ) {
    return true;
  }
  if (getOfferId(offer)) {
    return true;
  }
  return getPricingPhaseList(offer).length > 1;
}

export function selectPrimarySubscriptionOffer(offers) {
  if (!Array.isArray(offers) || offers.length === 0) {
    return null;
  }
  const withToken = offers.filter((offer) => Boolean(getOfferToken(offer)));
  if (withToken.length === 0) {
    return offers[0] || null;
  }

  // 1. Prefer eligible free-trial offer
  const freeTrialOffer = withToken.find(isFreeTrialOffer);
  if (freeTrialOffer) {
    return freeTrialOffer;
  }

  // 2. Prefer eligible intro / promotional offer
  const introOffer = withToken.find(isIntroOrPromoOffer);
  if (introOffer) {
    return introOffer;
  }

  // 3. Fall back to standard base plan offer (no offer id)
  const baseOffer = withToken.find((offer) => !getOfferId(offer));
  return baseOffer || withToken[0];
}

function formatPeriodFromOffer(offer) {
  if (!offer?.period?.unit || offer.period.unit === 'unknown') {
    return null;
  }
  const count = Number(offer.periodCount) > 0 ? Number(offer.periodCount) : 1;
  const unitMap = {
    day: 'D',
    week: 'W',
    month: 'M',
    year: 'Y',
  };
  const suffix = unitMap[offer.period.unit];
  return suffix ? `P${count}${suffix}` : null;
}

function normalizeSubscriptionProduct(product) {
  if (!product || !product.id) {
    return null;
  }
  const rawOffers = Array.isArray(product.subscriptionOffers)
    ? product.subscriptionOffers
    : Array.isArray(product.subscriptionOfferDetailsAndroid)
      ? product.subscriptionOfferDetailsAndroid
      : [];

  const primaryOffer = selectPrimarySubscriptionOffer(rawOffers);
  const withToken = rawOffers.filter((offer) => Boolean(getOfferToken(offer)));
  const baseOffer =
    withToken.find((offer) => !getOfferId(offer)) ||
    rawOffers.find((offer) => !getOfferId(offer)) ||
    primaryOffer ||
    null;

  const primaryPhases = getPricingPhaseList(primaryOffer);
  const basePhases = getPricingPhaseList(baseOffer);
  const effectivePhases = primaryPhases.length > 0 ? primaryPhases : basePhases;

  // Extract recurring phase so phase-0 "Free" does not clobber recurring price
  // Fall back to basePhases when primaryOffer only holds a single free-trial phase
  const recurringPhase =
    [...primaryPhases]
      .reverse()
      .find((phase) => phase && isPositiveMicros(phase.priceAmountMicros)) ||
    [...basePhases]
      .reverse()
      .find((phase) => phase && isPositiveMicros(phase.priceAmountMicros)) ||
    effectivePhases.find((phase) => phase?.recurrenceMode === 1) ||
    basePhases.find((phase) => phase?.recurrenceMode === 1) ||
    effectivePhases[effectivePhases.length - 1] ||
    null;

  const freeTrialPhase =
    primaryPhases.find(
      (phase) => phase && isZeroMicros(phase.priceAmountMicros)
    ) || null;

  const hasFreeTrial = Boolean(
    freeTrialPhase || primaryOffer?.paymentMode === 'free-trial'
  );
  const freeTrialPeriod =
    freeTrialPhase?.billingPeriod ||
    (primaryOffer?.paymentMode === 'free-trial' ? formatPeriodFromOffer(primaryOffer) : null) ||
    null;

  const introPhase =
    primaryPhases.find(
      (phase) =>
        phase &&
        isPositiveMicros(phase.priceAmountMicros) &&
        phase !== recurringPhase
    ) ||
    (primaryOffer?.paymentMode === 'pay-as-you-go' ||
    primaryOffer?.paymentMode === 'pay-up-front'
      ? primaryPhases[0] || null
      : null);

  const hasIntroOffer = Boolean(
    introPhase ||
      primaryOffer?.paymentMode === 'pay-as-you-go' ||
      primaryOffer?.paymentMode === 'pay-up-front'
  );
  const introDisplayPrice =
    introPhase?.formattedPrice ||
    (hasIntroOffer && primaryOffer?.displayPrice ? primaryOffer.displayPrice : null);

  const recurringMicros = getPositiveMicros(recurringPhase?.priceAmountMicros);

  const displayPrice =
    (Number.isFinite(recurringMicros) && recurringMicros > 0
      ? recurringPhase?.formattedPrice
      : null) ||
    (typeof baseOffer?.price === 'number' && baseOffer.price > 0
      ? baseOffer.displayPrice
      : null) ||
    (typeof product.price === 'number' && product.price > 0
      ? product.displayPrice
      : null) ||
    (typeof primaryOffer?.price === 'number' && primaryOffer.price > 0
      ? primaryOffer.displayPrice
      : null) ||
    (baseOffer !== primaryOffer ? baseOffer?.displayPrice : null) ||
    product.displayPrice ||
    baseOffer?.displayPrice ||
    primaryOffer?.displayPrice ||
    null;

  const currency =
    recurringPhase?.priceCurrencyCode ||
    baseOffer?.currency ||
    primaryOffer?.currency ||
    product.currency ||
    null;

  const price =
    Number.isFinite(recurringMicros) && recurringMicros > 0
      ? recurringMicros / 1_000_000
      : typeof baseOffer?.price === 'number' && baseOffer.price > 0
        ? baseOffer.price
        : typeof product.price === 'number' && product.price > 0
          ? product.price
          : typeof primaryOffer?.price === 'number' && primaryOffer.price > 0
            ? primaryOffer.price
            : typeof product.price === 'number'
              ? product.price
              : typeof primaryOffer?.price === 'number'
                ? primaryOffer.price
                : null;

  return {
    productId: product.id,
    title: product.title || product.nameAndroid || product.id,
    description: product.description || '',
    displayPrice,
    currency,
    price,
    offerToken: getOfferToken(primaryOffer),
    offerId: getOfferId(primaryOffer),
    basePlanId:
      primaryOffer?.basePlanIdAndroid ||
      primaryOffer?.basePlanId ||
      baseOffer?.basePlanIdAndroid ||
      baseOffer?.basePlanId ||
      null,
    billingPeriod:
      (recurringPhase &&
      (isPositiveMicros(recurringPhase.priceAmountMicros) ||
        recurringPhase !== freeTrialPhase)
        ? recurringPhase.billingPeriod
        : null) ||
      formatPeriodFromOffer(baseOffer) ||
      recurringPhase?.billingPeriod ||
      null,
    hasFreeTrial,
    freeTrialPeriod,
    hasIntroOffer,
    introDisplayPrice,
    pricingPhases: effectivePhases,
    productStatusAndroid: product.productStatusAndroid || null,
    offers: rawOffers.map((offer) => {
      const offerPhases = getPricingPhaseList(offer);
      const offerRecurringPhase =
        [...offerPhases]
          .reverse()
          .find((phase) => phase && isPositiveMicros(phase.priceAmountMicros)) ||
        offerPhases[offerPhases.length - 1] ||
        null;
      const offerRecurringMicros = getPositiveMicros(
        offerRecurringPhase?.priceAmountMicros
      );

      return {
        offerId: getOfferId(offer),
        offerToken: getOfferToken(offer),
        basePlanId: offer?.basePlanIdAndroid || offer?.basePlanId || null,
        displayPrice:
          (Number.isFinite(offerRecurringMicros) && offerRecurringMicros > 0
            ? offerRecurringPhase?.formattedPrice
            : null) ||
          offer?.displayPrice ||
          null,
        currency:
          offerRecurringPhase?.priceCurrencyCode || offer?.currency || null,
        price:
          Number.isFinite(offerRecurringMicros) && offerRecurringMicros > 0
            ? offerRecurringMicros / 1_000_000
            : typeof offer?.price === 'number'
              ? offer.price
              : null,
        paymentMode: offer?.paymentMode || null,
        pricingPhases: offerPhases,
      };
    }),
  };
}

export async function fetchPlaySubscriptions(skus = GOOGLE_PLAY_SKU_LIST) {
  if (!isGooglePlayBillingAvailable()) {
    return {};
  }
  const targetSkus =
    Array.isArray(skus) && skus.length > 0 ? skus : GOOGLE_PLAY_SKU_LIST;

  const products = await withDisconnectRecovery((iap) =>
    iap.fetchProducts({
      skus: targetSkus,
      type: 'subs',
    })
  );

  const mapped = {};
  if (Array.isArray(products)) {
    for (const product of products) {
      const normalized = normalizeSubscriptionProduct(product);
      if (normalized) {
        mapped[normalized.productId] = normalized;
      }
    }
  }
  return mapped;
}

export async function purchasePlaySubscription({
  productId,
  offerToken = null,
  obfuscatedAccountId = null,
}) {
  if (!productId || typeof productId !== 'string') {
    throw new Error('A valid Google Play subscription productId is required.');
  }
  if (!isGooglePlayBillingAvailable()) {
    throw new Error('Google Play Billing is not available in this build.');
  }

  let resolvedOfferToken =
    typeof offerToken === 'string' && offerToken.trim().length > 0
      ? offerToken.trim()
      : null;

  if (!resolvedOfferToken) {
    try {
      const products = await fetchPlaySubscriptions([productId]);
      resolvedOfferToken = products?.[productId]?.offerToken || null;
    } catch (err) {
      if (__DEV__) {
        console.warn('[GooglePlayBilling] Could not resolve offerToken before purchase:', err);
      }
    }
  }

  const googleRequest = {
    skus: [productId],
  };

  if (resolvedOfferToken) {
    googleRequest.subscriptionOffers = [
      {
        sku: productId,
        offerToken: resolvedOfferToken,
      },
    ];
  }

  const safeAccountId = sanitizeObfuscatedAccountId(obfuscatedAccountId);
  if (safeAccountId) {
    googleRequest.obfuscatedAccountId = safeAccountId;
  }

  return withDisconnectRecovery((iap) =>
    iap.requestPurchase({
      request: {
        google: googleRequest,
      },
      type: 'subs',
    })
  );
}

export function normalizePlayPurchase(purchase, basePlanId = null) {
  return {
    productId: purchase?.productId || null,
    purchaseToken: purchase?.purchaseToken || null,
    orderId: purchase?.transactionId || purchase?.orderId || null,
    basePlanId: basePlanId || purchase?.currentPlanId || purchase?.basePlanIdAndroid || null,
    purchaseState: purchase?.purchaseState || null,
    isSuspendedAndroid: Boolean(purchase?.isSuspendedAndroid),
    isAcknowledgedAndroid: Boolean(purchase?.isAcknowledgedAndroid),
    rawPurchase: purchase,
  };
}

export function subscribeToPurchaseEvents({
  onPurchase,
  onPurchased,
  onPending,
  onCancelled,
  onError,
  verifyPurchase,
} = {}) {
  if (!isGooglePlayBillingAvailable()) {
    return () => {};
  }
  const iap = getIapModule();
  if (!iap) {
    return () => {};
  }

  const purchasedCallback =
    typeof onPurchased === 'function' ? onPurchased : onPurchase;

  // Ensure connection is warm so deferred native listeners attach promptly.
  void ensurePlayConnection().catch(() => {});

  let purchaseSub = null;
  let errorSub = null;

  try {
    purchaseSub = iap.purchaseUpdatedListener((purchase) => {
      if (!purchase) {
        return;
      }
      const normalized = normalizePlayPurchase(purchase);

      if (purchase.isSuspendedAndroid === true) {
        onPending?.({
          ...normalized,
          isSuspended: true,
        });
        return;
      }

      if (purchase.purchaseState === 'pending') {
        onPending?.({
          ...normalized,
          isSuspended: false,
        });
        return;
      }

      if (purchase.purchaseState === 'purchased' && purchase.purchaseToken) {
        if (typeof verifyPurchase === 'function') {
          void (async () => {
            try {
              const verified = await verifyPurchase(normalized);
              if (
                !verified ||
                verified === false ||
                verified.success === false ||
                verified.verified === false
              ) {
                const verificationErr = new Error(
                  verified?.message || 'Unable to verify Google Play purchase'
                );
                verificationErr.verificationError = true;
                throw verificationErr;
              }
              await finishPlayTransaction(purchase);
              purchasedCallback?.(normalized, verified);
            } catch (verifyErr) {
              onError?.({
                cancelled: false,
                verificationError: true,
                code: verifyErr?.code || 'purchase-verification-failed',
                message:
                  verifyErr?.message ||
                  'Unable to verify Google Play purchase. Please try Restore Google Play Purchases.',
                rawError: verifyErr,
              });
            }
          })();
        } else {
          purchasedCallback?.(normalized);
        }
      }
    });

    errorSub = iap.purchaseErrorListener((err) => {
      if (isRecoverableDisconnectError(err, iap)) {
        isConnected = false;
      }

      const cancelled =
        (typeof iap.isUserCancelledError === 'function' && iap.isUserCancelledError(err)) ||
        err?.code === (iap.ErrorCode?.UserCancelled || 'user-cancelled') ||
        err?.responseCode === 1;

      if (cancelled) {
        const cancelledPayload = {
          cancelled: true,
          code: err?.code || 'user-cancelled',
          message: 'Purchase cancelled.',
          rawError: err,
        };
        if (typeof onCancelled === 'function') {
          onCancelled(cancelledPayload);
        } else {
          onError?.(cancelledPayload);
        }
        return;
      }

      const purchaseInProgressCode =
        iap.ErrorCode?.PurchaseInProgress || 'purchase-in-progress';
      if (err?.code === purchaseInProgressCode) {
        onError?.({
          cancelled: false,
          inProgress: true,
          code: err.code,
          message: getFriendlyPlayError(
            iap,
            err,
            'Another Google Play purchase is already in progress.'
          ),
          rawError: err,
        });
        return;
      }

      const parseErrorCode =
        iap.ErrorCode?.BillingResponseJsonParseError || 'billing-response-json-parse-error';
      if (err?.code === parseErrorCode) {
        onError?.({
          cancelled: false,
          parseError: true,
          code: err.code,
          message:
            'Unable to decode Google Play purchase response. Please try Restore Google Play Purchases.',
          rawError: err,
        });
        return;
      }

      onError?.({
        cancelled: false,
        code: err?.code || 'unknown',
        message: getFriendlyPlayError(iap, err),
        rawError: err,
      });
    });
  } catch (err) {
    try {
      purchaseSub?.remove?.();
    } catch (e) {
      // Ignore cleanup errors
    }
    try {
      errorSub?.remove?.();
    } catch (e) {
      // Ignore cleanup errors
    }
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.warn('[GooglePlayBilling] Failed to attach purchase listeners:', err);
    }
    return () => {};
  }

  return () => {
    try {
      purchaseSub?.remove?.();
    } catch (e) {
      // Ignore cleanup errors
    }
    try {
      errorSub?.remove?.();
    } catch (e) {
      // Ignore cleanup errors
    }
  };
}

export async function finishPlayTransaction(purchase) {
  const raw = purchase?.rawPurchase || purchase;
  if (!raw || !raw.purchaseToken) {
    return { finished: false, skipped: true };
  }
  if (raw.isAcknowledgedAndroid === true) {
    return { finished: true, alreadyAcknowledged: true };
  }
  if (!isGooglePlayBillingAvailable()) {
    return { finished: false, skipped: true };
  }

  try {
    await withDisconnectRecovery((iap) =>
      iap.finishTransaction({
        purchase: raw,
        isConsumable: false,
      })
    );
    return { finished: true };
  } catch (err) {
    if (__DEV__) {
      console.warn('[GooglePlayBilling] Non-fatal finishTransaction error:', err);
    }
    return { finished: false, error: err };
  }
}

export async function restorePlayPurchases(verifyFn) {
  const verifier =
    verifyFn === undefined || verifyFn === null
      ? verifyGooglePlayPurchase
      : verifyFn;

  if (typeof verifier !== 'function') {
    throw new Error('restorePlayPurchases requires a verification callback.');
  }
  if (!isGooglePlayBillingAvailable()) {
    return { restored: false, count: 0, result: null };
  }

  const available = await withDisconnectRecovery((iap) =>
    iap.getAvailablePurchases({
      includeSuspendedAndroid: false,
    })
  );

  if (!Array.isArray(available) || available.length === 0) {
    return { restored: false, count: 0, result: null };
  }

  const seenTokens = new Set();
  const eligiblePurchases = [];

  for (const purchase of available) {
    if (!purchase) continue;
    if (!GOOGLE_PLAY_SKU_LIST.includes(purchase.productId)) continue;
    if (purchase.purchaseState !== 'purchased') continue;
    if (purchase.isSuspendedAndroid === true) continue;
    const token =
      typeof purchase.purchaseToken === 'string' ? purchase.purchaseToken.trim() : '';
    if (!token || seenTokens.has(token)) continue;
    seenTokens.add(token);
    eligiblePurchases.push(purchase);
  }

  if (eligiblePurchases.length === 0) {
    return { restored: false, count: 0, result: null };
  }

  let primaryResult = null;
  let restoredCount = 0;

  for (const raw of eligiblePurchases) {
    const normalized = normalizePlayPurchase(raw);
    const verifyResult = await verifier(normalized);
    if (
      !verifyResult ||
      verifyResult === false ||
      verifyResult.success === false ||
      verifyResult.verified === false
    ) {
      const verificationErr = new Error(
        verifyResult?.message || 'Unable to verify restored Google Play purchase'
      );
      verificationErr.verificationError = true;
      throw verificationErr;
    }
    await finishPlayTransaction(raw);
    primaryResult = verifyResult;
    restoredCount += 1;
  }

  return {
    restored: restoredCount > 0,
    count: restoredCount,
    result: primaryResult,
  };
}

export async function openPlaySubscriptionManagement(
  sku = PLAY_SUBSCRIPTION_SKUS.monthly
) {
  if (Platform.OS === 'android' && isGooglePlayBillingAvailable()) {
    const iap = getIapModule();
    if (iap && typeof iap.deepLinkToSubscriptions === 'function') {
      try {
        await iap.deepLinkToSubscriptions({
          skuAndroid: sku || PLAY_SUBSCRIPTION_SKUS.monthly,
          packageNameAndroid: GOOGLE_PLAY_PACKAGE_NAME,
        });
        return true;
      } catch (err) {
        if (__DEV__) {
          console.warn('[GooglePlayBilling] deepLinkToSubscriptions failed:', err);
        }
      }
    }
  }

  try {
    await Linking.openURL('https://play.google.com/store/account/subscriptions');
    return true;
  } catch (err) {
    return false;
  }
}
