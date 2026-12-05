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

const RECENT_PURCHASE_TTL_MS = 60_000;
const MAX_RECENT_PURCHASE_TOKENS = 200;

let expoIapCache = null;
let expoIapLoadFailed = false;
let isConnected = false;
let connectPromise = null;
const inFlightPurchaseTokens = new Map();
const recentlyProcessedTokens = new Map();

function pruneRecentlyProcessedTokens(now = Date.now()) {
  for (const [token, ts] of recentlyProcessedTokens.entries()) {
    if (now - ts >= RECENT_PURCHASE_TTL_MS) {
      recentlyProcessedTokens.delete(token);
    }
  }
  while (recentlyProcessedTokens.size > MAX_RECENT_PURCHASE_TOKENS) {
    const oldestKey = recentlyProcessedTokens.keys().next().value;
    if (oldestKey === undefined) break;
    recentlyProcessedTokens.delete(oldestKey);
  }
}

function recordRecentlyProcessedToken(token, now = Date.now()) {
  if (!token) return;
  pruneRecentlyProcessedTokens(now);
  recentlyProcessedTokens.set(token, now);
}

export function __resetPlayBillingStateForTests() {
  expoIapCache = null;
  expoIapLoadFailed = false;
  isConnected = false;
  connectPromise = null;
  inFlightPurchaseTokens.clear();
  recentlyProcessedTokens.clear();
}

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

export function isAlreadyOwnedBillingError(err) {
  if (!err || typeof err !== 'object') {
    return false;
  }
  if (err.alreadyOwned === true || err.responseCode === 7) {
    return true;
  }
  const iap = getIapModule();
  const alreadyOwnedCode = iap?.ErrorCode?.AlreadyOwned || 'already-owned';
  const code = typeof err.code === 'string' ? err.code : '';
  if (
    code === alreadyOwnedCode ||
    code === 'already-owned' ||
    code === 'E_ALREADY_OWNED' ||
    code === 'AlreadyOwned'
  ) {
    return true;
  }
  const msg = typeof err.message === 'string' ? err.message : '';
  return /already\s*own/i.test(msg);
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
  oldPurchaseToken = null,
  oldProductId = null,
  replacementMode = 'with-time-proration',
  subscriptionProductReplacementParams = null,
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
    const products = await fetchPlaySubscriptions([productId]);
    const fetchedProduct = products?.[productId] || null;
    if (!fetchedProduct || fetchedProduct.productStatusAndroid === 'not-found') {
      const skuErr = new Error(
        'This subscription plan is currently unavailable on Google Play.'
      );
      skuErr.code = 'sku-not-found';
      throw skuErr;
    }
    if (fetchedProduct.productStatusAndroid === 'no-offers-available') {
      const offerErr = new Error(
        'No eligible Google Play subscription offers are available for this account.'
      );
      offerErr.code = 'sku-offer-mismatch';
      throw offerErr;
    }
    resolvedOfferToken = fetchedProduct.offerToken || null;
  }

  if (!resolvedOfferToken) {
    const missingOfferErr = new Error(
      'Unable to resolve a Google Play subscription offer token for checkout.'
    );
    missingOfferErr.code = 'sku-offer-mismatch';
    throw missingOfferErr;
  }

  const googleRequest = {
    skus: [productId],
    subscriptionOffers: [
      {
        sku: productId,
        offerToken: resolvedOfferToken,
      },
    ],
  };

  const trimmedOldToken =
    typeof oldPurchaseToken === 'string' && oldPurchaseToken.trim().length > 0
      ? oldPurchaseToken.trim()
      : null;
  if (trimmedOldToken) {
    googleRequest.purchaseToken = trimmedOldToken;
  }

  if (
    subscriptionProductReplacementParams &&
    typeof subscriptionProductReplacementParams === 'object' &&
    typeof subscriptionProductReplacementParams.oldProductId === 'string' &&
    subscriptionProductReplacementParams.oldProductId.trim().length > 0
  ) {
    googleRequest.subscriptionProductReplacementParams = {
      oldProductId: subscriptionProductReplacementParams.oldProductId.trim(),
      replacementMode:
        subscriptionProductReplacementParams.replacementMode || replacementMode,
    };
  } else if (
    trimmedOldToken &&
    typeof oldProductId === 'string' &&
    oldProductId.trim().length > 0 &&
    oldProductId.trim() !== productId
  ) {
    googleRequest.subscriptionProductReplacementParams = {
      oldProductId: oldProductId.trim(),
      replacementMode,
    };
  }

  const safeAccountId = sanitizeObfuscatedAccountId(obfuscatedAccountId);
  if (safeAccountId) {
    googleRequest.obfuscatedAccountId = safeAccountId;
  }

  try {
    return await withDisconnectRecovery((iap) =>
      iap.requestPurchase({
        request: {
          google: googleRequest,
        },
        type: 'subs',
      })
    );
  } catch (err) {
    const iap = getIapModule();
    if (isAlreadyOwnedBillingError(err) && err && typeof err === 'object') {
      err.code = iap?.ErrorCode?.AlreadyOwned || 'already-owned';
      err.alreadyOwned = true;
    }
    throw err;
  }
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
        const token =
          typeof purchase.purchaseToken === 'string'
            ? purchase.purchaseToken.trim()
            : String(purchase.purchaseToken).trim();
        if (!token) {
          return;
        }
        pruneRecentlyProcessedTokens();
        if (inFlightPurchaseTokens.has(token) || recentlyProcessedTokens.has(token)) {
          return;
        }

        if (typeof verifyPurchase === 'function') {
          const task = (async () => {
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
              recordRecentlyProcessedToken(token);
              await purchasedCallback?.(normalized, verified);
            } catch (verifyErr) {
              onError?.({
                cancelled: false,
                verificationError: true,
                purchaseToken: token,
                code: verifyErr?.code || 'purchase-verification-failed',
                message:
                  verifyErr?.message ||
                  'Unable to verify Google Play purchase. Please try Restore Google Play Purchases.',
                rawError: verifyErr,
              });
            } finally {
              if (inFlightPurchaseTokens.get(token) === task) {
                inFlightPurchaseTokens.delete(token);
              }
            }
          })();
          inFlightPurchaseTokens.set(token, task);
        } else {
          recordRecentlyProcessedToken(token);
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

      if (isAlreadyOwnedBillingError(err)) {
        const alreadyOwnedCode = iap.ErrorCode?.AlreadyOwned || 'already-owned';
        onError?.({
          cancelled: false,
          alreadyOwned: true,
          code: alreadyOwnedCode,
          message: getFriendlyPlayError(
            iap,
            err,
            'You already own this subscription. Restoring your Google Play purchase now.'
          ),
          rawError: err,
        });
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

export function subscribeToBillingIssues(handlerOrOptions) {
  const onBillingIssue =
    typeof handlerOrOptions === 'function'
      ? handlerOrOptions
      : handlerOrOptions?.onBillingIssue;

  if (!isGooglePlayBillingAvailable() || typeof onBillingIssue !== 'function') {
    return () => {};
  }
  const iap = getIapModule();
  if (!iap || typeof iap.subscriptionBillingIssueListener !== 'function') {
    return () => {};
  }

  void ensurePlayConnection().catch(() => {});

  let issueSub = null;
  try {
    issueSub = iap.subscriptionBillingIssueListener((purchase) => {
      const normalized = normalizePlayPurchase(purchase);
      const issuePayload = {
        ...normalized,
        isSuspendedAndroid: true,
        isSuspended: true,
      };
      try {
        onBillingIssue(issuePayload);
      } catch (callbackErr) {
        if (typeof __DEV__ !== 'undefined' && __DEV__) {
          console.warn('[GooglePlayBilling] Billing issue callback error:', callbackErr);
        }
      }
    });
  } catch (err) {
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.warn('[GooglePlayBilling] Failed to attach billing issue listener:', err);
    }
    return () => {};
  }

  return () => {
    try {
      issueSub?.remove?.();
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

export async function restorePlayPurchases(verifyFn, options = {}) {
  const verifier =
    verifyFn === undefined || verifyFn === null
      ? verifyGooglePlayPurchase
      : verifyFn;

  if (typeof verifier !== 'function') {
    throw new Error('restorePlayPurchases requires a verification callback.');
  }
  if (!isGooglePlayBillingAvailable()) {
    return {
      restored: false,
      count: 0,
      result: null,
      failures: [],
      isSuspended: false,
      suspendedPurchases: [],
    };
  }

  const available = await withDisconnectRecovery((iap) =>
    iap.getAvailablePurchases({
      includeSuspendedAndroid: true,
    })
  );

  if (!Array.isArray(available) || available.length === 0) {
    return {
      restored: false,
      count: 0,
      result: null,
      failures: [],
      isSuspended: false,
      suspendedPurchases: [],
    };
  }

  const onlyUnacknowledged = Boolean(options?.onlyUnacknowledged);
  const seenTokens = new Set();
  const eligiblePurchases = [];
  const suspendedPurchases = [];

  for (const purchase of available) {
    if (!purchase) continue;
    if (!GOOGLE_PLAY_SKU_LIST.includes(purchase.productId)) continue;
    if (purchase.isSuspendedAndroid === true) {
      suspendedPurchases.push(normalizePlayPurchase(purchase));
      continue;
    }
    if (purchase.purchaseState !== 'purchased') continue;
    if (onlyUnacknowledged && purchase.isAcknowledgedAndroid === true) continue;
    const token =
      typeof purchase.purchaseToken === 'string' ? purchase.purchaseToken.trim() : '';
    if (!token || seenTokens.has(token)) continue;
    seenTokens.add(token);
    eligiblePurchases.push(purchase);
  }

  if (eligiblePurchases.length === 0) {
    return {
      restored: false,
      count: 0,
      result: null,
      failures: [],
      isSuspended: suspendedPurchases.length > 0,
      suspendedPurchases,
    };
  }

  let primaryResult = null;
  let restoredCount = 0;
  const failures = [];

  for (const raw of eligiblePurchases) {
    const token =
      typeof raw.purchaseToken === 'string' ? raw.purchaseToken.trim() : '';
    try {
      const pendingTask = token ? inFlightPurchaseTokens.get(token) : null;
      if (pendingTask) {
        await pendingTask.catch(() => {});
      }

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
      if (token) {
        recordRecentlyProcessedToken(token);
      }
      primaryResult = verifyResult;
      restoredCount += 1;
    } catch (err) {
      failures.push({
        productId: raw.productId || null,
        purchaseToken: token || null,
        error: err,
      });
    }
  }

  if (restoredCount > 0) {
    return {
      restored: true,
      count: restoredCount,
      result: primaryResult,
      failures,
      isSuspended: suspendedPurchases.length > 0,
      suspendedPurchases,
    };
  }

  if (failures.length > 0) {
    throw failures[0].error;
  }

  return {
    restored: false,
    count: 0,
    result: null,
    failures: [],
    isSuspended: suspendedPurchases.length > 0,
    suspendedPurchases,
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
