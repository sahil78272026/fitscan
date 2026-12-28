const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api";
export const ENABLE_API_LOGGING = process.env.NODE_ENV !== "production";
const REQUEST_TIMEOUT_MS = 15000;
export const SCAN_REQUEST_TIMEOUT_MS = 45000;

const PUBLIC_UNAUTH_PATHS = new Set([
  "/privacy",
  "/delete-account",
  "/login",
  "/welcome",
]);

export function createNetworkError(originalError) {
  const error = new Error("Unable to connect to server. Please check your internet connection.");
  error.name = "NetworkError";
  error.netErr = true;
  error.originalError = originalError;
  return error;
}

export function isNetworkError(err) {
  if (!err) return false;
  if (err.name === "AbortError" || err.netErr) return true;
  const msg = err.message || "";
  return (
    err instanceof TypeError ||
    msg.includes("Failed to fetch") ||
    msg.includes("Network request failed") ||
    msg.includes("network error") ||
    msg.includes("aborted")
  );
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  if (options.signal) {
    options.signal.addEventListener("abort", () => controller.abort());
  }

  try {
    if (ENABLE_API_LOGGING) {
      console.log(`[API Request] ${options.method || "GET"} ${url}`);
    }
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    if (ENABLE_API_LOGGING) {
      console.log(`[API Response] ${res.status} ${url}`);
    }
    return res;
  } catch (err) {
    if (ENABLE_API_LOGGING) {
      console.error(`[API Error] ${options.method || "GET"} ${url}:`, err);
    }
    if (isNetworkError(err)) {
      throw createNetworkError(err);
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

function getToken() {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("fitscan_token");
}

export function resolveIdempotencyKey(keyOrOptions) {
  const raw =
    typeof keyOrOptions === "string"
      ? keyOrOptions
      : keyOrOptions && typeof keyOrOptions === "object"
        ? keyOrOptions.idempotencyKey ?? keyOrOptions.idempotency_key
        : null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 128) : null;
}

const trialExpiredListeners = new Set();
const authExpiredListeners = new Set();

export function setOnTrialExpiredHandler(fn) {
  if (fn === null) {
    trialExpiredListeners.clear();
    return () => {};
  }
  if (typeof fn !== "function") {
    return () => {};
  }
  trialExpiredListeners.add(fn);
  return () => {
    trialExpiredListeners.delete(fn);
  };
}

export function setOnAuthExpiredHandler(fn) {
  if (fn === null) {
    authExpiredListeners.clear();
    return () => {};
  }
  if (typeof fn !== "function") {
    return () => {};
  }
  authExpiredListeners.add(fn);
  return () => {
    authExpiredListeners.delete(fn);
  };
}

async function handleNonOkResponse(res, { requireAuth = true, endpoint = "" } = {}) {
  // Handle 401 — clear token and redirect to login (guarded on public/compliance routes)
  if (res.status === 401) {
    if (typeof window !== "undefined") {
      localStorage.removeItem("fitscan_token");
      localStorage.removeItem("fitscan_user");
      for (const listener of authExpiredListeners) {
        try {
          listener();
        } catch {
          // Ignore auth listener errors
        }
      }
      const pathname = window.location?.pathname || "";
      if (!PUBLIC_UNAUTH_PATHS.has(pathname)) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = "/login";
      }
    }
    const authErr = new Error("Session expired. Please log in again.");
    authErr.status = 401;
    throw authErr;
  }

  const errorData = await res.json().catch(() => ({ detail: "Something went wrong" }));
  const message =
    typeof errorData.detail === "string"
      ? errorData.detail
      : errorData.detail?.message || `HTTP ${res.status}`;
  const err = new Error(message);
  err.status = res.status;
  err.data = errorData;
  err.code =
    (typeof errorData.detail === "object" && errorData.detail?.code) ||
    errorData.code ||
    null;

  if (
    requireAuth &&
    endpoint !== "/subscription/status" &&
    (res.status === 402 || err.code === "TRIAL_EXPIRED")
  ) {
    for (const listener of trialExpiredListeners) {
      try {
        listener({
          status: res.status,
          code: err.code || "TRIAL_EXPIRED",
          endpoint,
          error: err,
          detail: errorData?.detail,
        });
      } catch {
        // Ignore handler errors
      }
    }
  }

  throw err;
}

const _GET_CACHE_TTL_MS = {
  "/settings": 30000,
  "/subscription/status": 30000,
  "/stats/adherence": 30000,
  "/weight/history": 30000,
  "/daily-summary": 15000,
  "/meals/suggestions": 15000,
};
const _getCache = new Map();
const _inFlightGets = new Map();

function _getEndpointTtl(endpoint) {
  const path = String(endpoint || "").split("?")[0];
  return _GET_CACHE_TTL_MS[path] || 0;
}

function _clearApiGetCache() {
  _getCache.clear();
  _inFlightGets.clear();
}

async function request(endpoint, options = {}, requireAuth = true) {
  const {
    timeoutMs: customTimeoutMs,
    idempotencyKey,
    headers: customHeaders,
    noCache,
    ...fetchOptions
  } = options;

  const method = String(fetchOptions.method || "GET").toUpperCase();
  const isCacheableGet = method === "GET" && !noCache && _getEndpointTtl(endpoint) > 0;
  const token = requireAuth ? getToken() : null;
  const cacheKey = isCacheableGet ? `${token || "anon"}::${endpoint}` : null;

  if (isCacheableGet && cacheKey) {
    const cached = _getCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    const inFlight = _inFlightGets.get(cacheKey);
    if (inFlight) {
      return inFlight;
    }
  }

  const execute = async () => {
    const url = `${API_BASE}${endpoint}`;
    const headers = {
      "Content-Type": "application/json",
      ...customHeaders,
    };

    const resolvedIdempotencyKey = resolveIdempotencyKey(idempotencyKey);
    if (resolvedIdempotencyKey && !headers["Idempotency-Key"] && !headers["idempotency-key"]) {
      headers["Idempotency-Key"] = resolvedIdempotencyKey;
    }

    if (requireAuth && token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const timeoutMs = customTimeoutMs || REQUEST_TIMEOUT_MS;
    const res = await fetchWithTimeout(url, { ...fetchOptions, headers }, timeoutMs);

    if (!res.ok) {
      if (res.status === 401) _clearApiGetCache();
      await handleNonOkResponse(res, { requireAuth, endpoint });
    }

    const data = res.status === 204 ? null : await res.json();

    if (method !== "GET") {
      _clearApiGetCache();
    } else if (isCacheableGet && cacheKey) {
      _getCache.set(cacheKey, {
        data,
        expiresAt: Date.now() + _getEndpointTtl(endpoint),
      });
    }

    return data;
  };

  if (isCacheableGet && cacheKey) {
    const promise = execute().finally(() => {
      _inFlightGets.delete(cacheKey);
    });
    _inFlightGets.set(cacheKey, promise);
    return promise;
  }

  return execute();
}

async function requestForm(endpoint, formData, timeoutMs = REQUEST_TIMEOUT_MS) {
  const url = `${API_BASE}${endpoint}`;
  const headers = {};
  const token = getToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers,
      body: formData,
    },
    timeoutMs
  );

  if (!res.ok) {
    await handleNonOkResponse(res, { requireAuth: true, endpoint });
  }

  _clearApiGetCache();
  return res.json();
}

// --- Auth ---

export async function sendOtp(phone) {
  return request(
    "/auth/send-otp",
    {
      method: "POST",
      body: JSON.stringify({ phone }),
    },
    false
  );
}

export async function verifyOtp(phone, otp, name = null) {
  return request(
    "/auth/verify-otp",
    {
      method: "POST",
      body: JSON.stringify({ phone, otp, name }),
    },
    false
  );
}

export async function verifyFirebaseToken(
  idToken,
  email = null,
  name = null,
  avatarUrl = null,
  phone = null
) {
  return request(
    "/auth/firebase-verify",
    {
      method: "POST",
      body: JSON.stringify({
        firebase_token: idToken,
        email,
        name,
        avatar_url: avatarUrl,
        phone,
      }),
    },
    false
  );
}

export async function loginWithEmail(email, name = null, avatarUrl = null) {
  return request(
    "/auth/email-login",
    {
      method: "POST",
      body: JSON.stringify({
        email,
        name,
        avatar_url: avatarUrl,
      }),
    },
    false
  );
}

export async function getMe() {
  return request("/auth/me");
}

export async function deleteAccount(reauthToken = null) {
  const headers = {};
  if (reauthToken) {
    headers["X-Reauth-Token"] = reauthToken;
  }
  return request("/auth/me", {
    method: "DELETE",
    headers,
  });
}

export async function resetUserData(scope = "all_logs", confirmation = "RESET", reauthToken = null) {
  const headers = {};
  if (reauthToken) {
    headers["X-Reauth-Token"] = reauthToken;
  }
  return request("/settings/reset-data", {
    method: "POST",
    headers,
    body: JSON.stringify({ scope, confirmation }),
  });
}

export async function requestPublicDataDeletion(identifier, reason = null) {
  return request(
    "/auth/request-data-deletion",
    {
      method: "POST",
      body: JSON.stringify({ identifier, reason }),
    },
    false
  );
}

// --- Meals ---

export async function getDailySummary(date = null) {
  const query = date ? `?date=${date}` : "";
  return request(`/daily-summary${query}`);
}

export async function logMeal(rawInput, mealType, mealDate = null, imageUrl = null) {
  const body = { raw_input: rawInput, meal_type: mealType };
  if (mealDate) body.meal_date = mealDate;
  if (imageUrl) body.image_url = imageUrl;
  return request("/meals", {
    method: "POST",
    body: JSON.stringify(body),
    timeoutMs: SCAN_REQUEST_TIMEOUT_MS,
  });
}

export async function scanMealImage(
  imageFile,
  rawInput = "",
  mealType = "lunch",
  mealDate = null,
  imageUrl = null
) {
  const formData = new FormData();
  formData.append("image", imageFile);
  if (rawInput) formData.append("raw_input", rawInput);
  if (mealType) formData.append("meal_type", mealType);
  if (mealDate) formData.append("meal_date", mealDate);
  if (imageUrl) formData.append("image_url", imageUrl);

  return requestForm("/meals/scan-image", formData, SCAN_REQUEST_TIMEOUT_MS);
}

export async function getMealRecommendations() {
  return request("/meals/recommendations");
}

export async function deleteMeal(mealId) {
  return request(`/meals/${mealId}`, { method: "DELETE" });
}

export async function updateMeal(mealId, payload) {
  return request(`/meals/${mealId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function updateFoodItemPortion(mealId, itemId, quantity) {
  return request(`/meals/${mealId}/items/${itemId}`, {
    method: "PATCH",
    body: JSON.stringify({ quantity }),
  });
}

// --- Settings ---

export async function getSettings() {
  return request("/settings");
}

export async function updateUserGoals(goalData) {
  return request("/settings/goals", {
    method: "PUT",
    body: JSON.stringify(goalData),
  });
}

export async function updateCalorieGoal(calorieGoal) {
  return request("/settings/calorie-goal", {
    method: "PUT",
    body: JSON.stringify({ calorie_goal: calorieGoal }),
  });
}

export async function getSuggestedMealPlans() {
  return request("/settings/meal-plans/suggest", {
    method: "POST",
  });
}

export async function getLoggedMealSuggestions() {
  return request("/meals/suggestions");
}

export async function selectMealPlan(mealPlan) {
  return request("/settings/meal-plan/select", {
    method: "PUT",
    body: JSON.stringify({ meal_plan: mealPlan }),
  });
}

/**
 * Swap two meal slots or persist a full-plan drag-and-drop reorder.
 * - Discrete swap: pass string meal types or numeric indices -> sends source_meal_type & target_meal_type.
 * - Full-plan reorder: pass null/null with mealPlan -> omits source_meal_type & target_meal_type so backend takes save_meal_plan_reorder.
 */
export async function swapMealPlan(sourceOrType, targetOrType, mealPlan = null) {
  let sourceMealType = typeof sourceOrType === "string" && sourceOrType.trim() ? sourceOrType.trim() : null;
  let targetMealType = typeof targetOrType === "string" && targetOrType.trim() ? targetOrType.trim() : null;
  let plan = mealPlan;

  if (
    (!sourceMealType || !targetMealType) &&
    typeof sourceOrType === "number" &&
    typeof targetOrType === "number"
  ) {
    if (plan && Array.isArray(plan.meals)) {
      sourceMealType = plan.meals[sourceOrType]?.meal_type || null;
      targetMealType = plan.meals[targetOrType]?.meal_type || null;
    } else {
      try {
        const settings = await getSettings();
        const loadedPlan =
          typeof settings?.selected_meal_plan === "string"
            ? JSON.parse(settings.selected_meal_plan)
            : settings?.selected_meal_plan;
        if (loadedPlan && Array.isArray(loadedPlan.meals)) {
          sourceMealType = loadedPlan.meals[sourceOrType]?.meal_type || null;
          targetMealType = loadedPlan.meals[targetOrType]?.meal_type || null;
          if (!plan) plan = loadedPlan;
        }
      } catch {
        // Fall through
      }
    }
  }

  const body = {};
  if (sourceMealType && targetMealType) {
    body.source_meal_type = sourceMealType;
    body.target_meal_type = targetMealType;
  }
  if (plan) {
    body.meal_plan = plan;
  }

  return request("/settings/meal-plan/swap", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function updateSubscriptionTier(tier) {
  return request("/settings/subscription", {
    method: "PUT",
    body: JSON.stringify({ tier }),
  });
}

// --- Calendar & Stats ---

export async function getCalendarMonth(year, month) {
  return request(`/calendar/month?year=${year}&month=${month}`);
}

export async function getAdherenceStats() {
  return request("/stats/adherence");
}

// --- Weight Tracking ---

export async function logWeight(weightKg, loggedDate = null) {
  const body = { weight_kg: parseFloat(weightKg) };
  if (loggedDate) body.logged_date = loggedDate;
  return request("/weight", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function getWeightHistory(days = 30) {
  return request(`/weight/history?days=${days}`);
}

export async function deleteWeightLog(logId) {
  return request(`/weight/${logId}`, { method: "DELETE" });
}

// --- Morning Briefing ---

export async function getMorningBriefing(clientHour = null) {
  const hourParam =
    clientHour !== null ? `?client_hour=${clientHour}` : `?client_hour=${new Date().getHours()}`;
  return request(`/daily-summary/morning-briefing${hourParam}`);
}

export async function updateMorningBriefingPreferences(preferences) {
  return request("/settings/morning-briefing", {
    method: "PUT",
    body: JSON.stringify(preferences),
  });
}

// --- Subscription & Paywall ---

export async function getSubscriptionStatus() {
  return request("/subscription/status");
}

// --- Dynamic Coupons ---

export async function validateCoupon(code, planType = "annual") {
  return request("/coupons/validate", {
    method: "POST",
    body: JSON.stringify({ code, plan_type: planType }),
  });
}

export async function redeemCoupon(code, planType = "annual", idempotencyKey = null) {
  const key = resolveIdempotencyKey(idempotencyKey);
  return request("/coupons/redeem", {
    method: "POST",
    body: JSON.stringify({ code, plan_type: planType }),
    ...(key ? { idempotencyKey: key } : {}),
  });
}

export async function listCoupons() {
  return request("/coupons");
}

export async function createCoupon(payload) {
  return request("/coupons/create", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function cancelCoupon(couponId) {
  return request(`/coupons/${couponId}/cancel`, {
    method: "POST",
  });
}

// --- Razorpay Payments ---

export async function getPricingPlans() {
  return request("/payments/plans");
}

export async function createPaymentOrder(planId, couponCode = null, idempotencyKey = null) {
  const body = { plan_id: planId };
  if (couponCode) {
    body.coupon_code = couponCode;
  }
  const key = resolveIdempotencyKey(idempotencyKey);
  return request("/payments/razorpay/create-order", {
    method: "POST",
    body: JSON.stringify(body),
    ...(key ? { idempotencyKey: key } : {}),
  });
}

export async function verifyPaymentSignature(payload, idempotencyKey = null) {
  const key = resolveIdempotencyKey(idempotencyKey);
  return request("/payments/razorpay/verify-payment", {
    method: "POST",
    body: JSON.stringify(payload),
    ...(key ? { idempotencyKey: key } : {}),
  });
}

// --- AI Health Coach ---

export async function sendCoachMessage(message, clientHour = null, localDate = null) {
  const hour = clientHour !== null && clientHour !== undefined ? clientHour : new Date().getHours();
  const dateStr = localDate || new Date().toISOString().split("T")[0];
  return request("/coach/chat", {
    method: "POST",
    body: JSON.stringify({
      message,
      client_hour: hour,
      local_date: dateStr,
    }),
    timeoutMs: 30000,
  });
}

export async function getCoachHistory() {
  return request("/coach/history");
}

export async function clearCoachHistory() {
  return request("/coach/history", {
    method: "DELETE",
  });
}

export async function confirmCoachAction(actionId, type, payload = {}) {
  return request("/coach/confirm-action", {
    method: "POST",
    body: JSON.stringify({
      action_id: actionId,
      type,
      payload,
    }),
  });
}
