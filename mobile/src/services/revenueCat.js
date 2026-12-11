import { Linking, Platform } from 'react-native';
import Constants from 'expo-constants';

const ENTITLEMENT_ID = 'corecontrol_pro';

let cachedPurchasesModule = undefined;
let configuredKey = null;
let lastLoggedInUserId = null;

export function isExpoGoEnvironment() {
  return (
    Constants?.appOwnership === 'expo' ||
    Constants?.executionEnvironment === 'storeClient'
  );
}

function getPurchasesModule() {
  if (cachedPurchasesModule !== undefined) {
    return cachedPurchasesModule;
  }
  if (Platform.OS === 'web' || isExpoGoEnvironment()) {
    cachedPurchasesModule = null;
    return null;
  }
  try {
    const mod = require('react-native-purchases');
    cachedPurchasesModule = mod?.default || mod || null;
  } catch (_err) {
    cachedPurchasesModule = null;
  }
  return cachedPurchasesModule;
}

export function getRevenueCatApiKey() {
  if (Platform.OS === 'ios') {
    return (process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY || '').trim();
  }
  if (Platform.OS === 'android') {
    return (process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY || '').trim();
  }
  return '';
}

export function isRevenueCatAvailable() {
  return Boolean(getPurchasesModule() && getRevenueCatApiKey());
}

export async function configureRevenueCat(userId) {
  const Purchases = getPurchasesModule();
  const apiKey = getRevenueCatApiKey();
  if (!Purchases || !apiKey) return false;

  const appUserId = userId !== null && userId !== undefined ? String(userId).trim() : null;

  if (configuredKey !== apiKey) {
    Purchases.configure({
      apiKey,
      ...(appUserId ? { appUserID: appUserId } : {}),
    });
    configuredKey = apiKey;
    lastLoggedInUserId = appUserId;
    return true;
  }

  if (appUserId && lastLoggedInUserId !== appUserId && typeof Purchases.logIn === 'function') {
    await Purchases.logIn(appUserId);
    lastLoggedInUserId = appUserId;
  }
  return true;
}

export async function logOutRevenueCat() {
  const Purchases = getPurchasesModule();
  if (!Purchases || !configuredKey) return;
  try {
    if (typeof Purchases.logOut === 'function') {
      await Purchases.logOut();
    }
    lastLoggedInUserId = null;
  } catch (_err) {
    // Ignore anonymous logOut errors
  }
}

export function extractEntitlementSummary(customerInfo) {
  const activeMap = customerInfo?.entitlements?.active || {};
  const ent =
    activeMap[ENTITLEMENT_ID] ||
    Object.values(activeMap)[0] ||
    null;

  return {
    isActive: Boolean(ent),
    productId: ent?.productIdentifier || null,
    willRenew: ent ? ent.willRenew !== false : false,
    originalPurchaseDate: ent?.originalPurchaseDate || customerInfo?.originalPurchaseDate || null,
    latestPurchaseDate: ent?.latestPurchaseDate || null,
    expirationDate: ent?.expirationDate || null,
    managementURL: customerInfo?.managementURL || null,
    isSandbox: Boolean(ent?.isSandbox),
    store: ent?.store || null,
  };
}

export async function getRevenueCatCustomerInfo() {
  const Purchases = getPurchasesModule();
  if (!Purchases || !configuredKey) return null;
  return Purchases.getCustomerInfo();
}

export function addRevenueCatCustomerInfoListener(listener) {
  const Purchases = getPurchasesModule();
  if (!Purchases || typeof Purchases.addCustomerInfoUpdateListener !== 'function') {
    return () => {};
  }
  const sub = Purchases.addCustomerInfoUpdateListener(listener);
  return () => {
    if (typeof sub === 'function') {
      sub();
    } else if (sub && typeof sub.remove === 'function') {
      sub.remove();
    } else if (typeof Purchases.removeCustomerInfoUpdateListener === 'function') {
      Purchases.removeCustomerInfoUpdateListener(listener);
    }
  };
}

export async function fetchRevenueCatPackages() {
  const Purchases = getPurchasesModule();
  if (!Purchases || !configuredKey) {
    return { monthly: null, annual: null };
  }
  const offerings = await Purchases.getOfferings();
  const available = offerings?.current?.availablePackages || [];

  let monthly = null;
  let annual = null;

  for (const pkg of available) {
    const prod = pkg?.product || {};
    const id = String(prod.identifier || '').toLowerCase();
    const pkgType = String(pkg?.packageType || '').toUpperCase();
    const mapped = {
      pkg,
      productId: prod.identifier || null,
      priceString: prod.priceString || null,
      price: typeof prod.price === 'number' ? prod.price : null,
      currencyCode: prod.currencyCode || null,
      title: prod.title || null,
      description: prod.description || null,
    };

    if (pkgType === 'ANNUAL' || id.includes('annual') || id.includes('year')) {
      annual = mapped;
    } else if (pkgType === 'MONTHLY' || id.includes('monthly') || id.includes('month')) {
      monthly = mapped;
    }
  }

  return { monthly, annual };
}

export async function purchaseRevenueCatPackage(pkg) {
  const Purchases = getPurchasesModule();
  if (!Purchases || !configuredKey) {
    throw new Error('In-app purchases are not configured on this build.');
  }
  if (!pkg) {
    throw new Error('Subscription package not loaded from store. Please try again.');
  }
  const { customerInfo } = await Purchases.purchasePackage(pkg);
  return customerInfo;
}

export async function restoreRevenueCatPurchases() {
  const Purchases = getPurchasesModule();
  if (!Purchases || !configuredKey) {
    throw new Error('In-app purchases are not configured on this build.');
  }
  return Purchases.restorePurchases();
}

export async function openRevenueCatManagement(customerInfo = null) {
  const url =
    customerInfo?.managementURL ||
    (Platform.OS === 'ios'
      ? 'https://apps.apple.com/account/subscriptions'
      : 'https://play.google.com/store/account/subscriptions');
  await Linking.openURL(url);
}
