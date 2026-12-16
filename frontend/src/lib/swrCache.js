export const STALE_MS = 15000;

export const CACHE_KEYS = {
  settings: "settings",
  summary: (dateStr) => `summary:${dateStr}`,
  adherence: "adherence",
  weight: (days) => `weight:${days}`,
  briefing: (dateStr) => `briefing:${dateStr}`,
  calendar: (year, month) => `calendar:${year}-${month}`,
  mealPlans: "mealPlans",
  subscription: "subscription",
};

const cacheStore = new Map();
let activeScope = null;

export function setCacheScope(userId) {
  const nextScope = userId !== null && userId !== undefined && userId !== "" ? String(userId) : null;
  if (nextScope !== activeScope) {
    cacheStore.clear();
    activeScope = nextScope;
  }
}

export function getCached(key, now = Date.now()) {
  if (!key) return null;
  const entry = cacheStore.get(key);
  if (!entry) return null;
  return {
    data: entry.data,
    fetchedAt: entry.fetchedAt,
    isFresh: now - entry.fetchedAt < STALE_MS,
  };
}

export function setCached(key, data, now = Date.now()) {
  if (!key) return;
  cacheStore.set(key, {
    data,
    fetchedAt: now,
  });
}

function matchesPrefixOrKey(cacheKey, prefixOrKey) {
  if (cacheKey === prefixOrKey) return true;
  if (prefixOrKey.endsWith(":") || prefixOrKey.endsWith("-")) {
    return cacheKey.startsWith(prefixOrKey);
  }
  return (
    cacheKey.startsWith(`${prefixOrKey}:`) ||
    cacheKey.startsWith(`${prefixOrKey}-`)
  );
}

export function invalidateCache(prefixOrKey) {
  if (!prefixOrKey) {
    cacheStore.clear();
    return;
  }
  const targets = Array.isArray(prefixOrKey) ? prefixOrKey : [prefixOrKey];
  for (const key of Array.from(cacheStore.keys())) {
    if (targets.some((target) => target && matchesPrefixOrKey(key, String(target)))) {
      cacheStore.delete(key);
    }
  }
}

export function clearCache() {
  cacheStore.clear();
  activeScope = null;
}
