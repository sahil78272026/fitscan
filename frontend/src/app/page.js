"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useSubscription } from "@/hooks/useSubscription";
import { Card, Button, Badge } from "@/components/ui";
import {
  DumbbellIcon,
  FlameIcon,
  AlertTriangleIcon,
  ZapIcon,
  SearchIcon,
  PlateUtensilsIcon,
  CloseIcon,
  CheckCircleIcon,
  MoonIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "@/components/ui/Icons";
import CalorieRing, { getCalorieTargetStatus } from "@/components/CalorieRing";
import DynamicGreetingHeader from "@/components/DynamicGreetingHeader";
import ContextualMilestoneCard from "@/components/ContextualMilestoneCard";
import MorningBriefingCard from "@/components/MorningBriefingCard";
import MissedMealBanner from "@/components/MissedMealBanner";
import RecentMealsChips from "@/components/RecentMealsChips";
import MealCard from "@/components/MealCard";
import MealDetailModal from "@/components/MealDetailModal";
import OnboardingWizard from "@/components/OnboardingWizard";
import MealPlanSelector from "@/components/MealPlanSelector";
import { applyUpdatedMealToSummary } from "@/lib/formatPortion";
import { estimateMealCost } from "@/lib/mealCostEstimator";
import {
  getDailySummary,
  getSettings,
  getAdherenceStats,
  getWeightHistory,
  getMorningBriefing,
  logMeal,
  deleteMeal,
  updateFoodItemPortion,
  updateUserGoals,
  getSuggestedMealPlans,
  selectMealPlan,
} from "@/lib/api";
import styles from "./page.module.css";

function formatLocalDateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseValidDateParam(param) {
  if (!param || typeof param !== "string") return null;
  const trimmed = param.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [y, m, d] = trimmed.split("-").map(Number);
  const parsed = new Date(y, m - 1, d, 12, 0, 0);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== y ||
    parsed.getMonth() !== m - 1 ||
    parsed.getDate() !== d
  ) {
    return null;
  }
  return formatLocalDateKey(parsed);
}

function subscribeNoop() {
  return () => {};
}

function getClientTodayKey() {
  return formatLocalDateKey(new Date());
}

function getClientHourSnapshot() {
  return new Date().getHours();
}

function getInitialMealTypeFromHour(hour) {
  if (hour < 11) return "breakfast";
  if (hour < 16) return "lunch";
  if (hour < 19) return "snack";
  return "dinner";
}

function AndroidPlayIcon({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--color-primary)"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="6" y="2" width="12" height="20" rx="2.5" />
      <line x1="10" y1="18" x2="14" y2="18" />
      <polygon points="10 8 15 11 10 14 10 8" fill="var(--color-primary)" stroke="none" />
    </svg>
  );
}

function HomePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const { showToast } = useToast();
  const { hasAccess, isPro, subResolved, refreshSubscription, requireAccess, handleApiError } =
    useSubscription();

  const todayKey = useSyncExternalStore(subscribeNoop, getClientTodayKey, () => "");
  const clientHour = useSyncExternalStore(subscribeNoop, getClientHourSnapshot, () => 12);

  const rawDateParam = searchParams.get("date");
  const validatedDateParam = useMemo(
    () => parseValidDateParam(rawDateParam),
    [rawDateParam]
  );
  const selectedDateStr = validatedDateParam || todayKey;
  const isToday = !selectedDateStr || selectedDateStr === todayKey;

  const [summary, setSummary] = useState(null);
  const [loadedDate, setLoadedDate] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [userSettings, setUserSettings] = useState(null);
  const [adherenceStats, setAdherenceStats] = useState(null);
  const [weightData, setWeightData] = useState(null);
  const [morningBriefing, setMorningBriefing] = useState(null);
  const [briefingDismissed, setBriefingDismissed] = useState(false);

  const [rawInput, setRawInput] = useState("");
  const [selectedMealType, setSelectedMealType] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [loggingPlannedMeal, setLoggingPlannedMeal] = useState(null);
  const [selectedPlannedMealModal, setSelectedPlannedMealModal] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [planSelectorOpen, setPlanSelectorOpen] = useState(false);
  const [suggestedPlans, setSuggestedPlans] = useState(null);
  const [isScrolled, setIsScrolled] = useState(false);

  const quickLogInputRef = useRef(null);
  const previewDialogRef = useRef(null);
  const pressedOutsidePreviewRef = useRef(false);
  const hasCheckedOnboardingRef = useRef(false);
  const initialLoadedRef = useRef(false);
  const lastLoadedDateRef = useRef(null);
  const loadSeqRef = useRef(0);
  const lastUserIdRef = useRef(user?.id);

  const mealType = selectedMealType || getInitialMealTypeFromHour(clientHour);

  // Redirect unauthenticated users to /welcome
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/welcome");
    }
  }, [authLoading, isAuthenticated, router]);

  // Track window scroll for sticky header streak pill reveal
  useEffect(() => {
    const onScroll = () => {
      setIsScrolled(window.scrollY > 36);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Native <dialog> sync for meal photo lightbox
  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;
    if (previewImage) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [previewImage]);

  const loadData = useCallback(
    async (targetDateOverride) => {
      if (!isAuthenticated) return;
      const dateStr =
        parseValidDateParam(targetDateOverride) ||
        selectedDateStr ||
        formatLocalDateKey(new Date());
      const currentTodayKey = formatLocalDateKey(new Date());
      const targetIsToday = dateStr === currentTodayKey;
      const seq = ++loadSeqRef.current;

      try {
        setLoadError(null);
        const sumData = await getDailySummary(dateStr);
        if (seq !== loadSeqRef.current) return;
        setSummary(sumData);
        setLoadedDate(dateStr);

        const settingsPromise = getSettings()
          .then((settings) => {
            if (seq !== loadSeqRef.current) return settings;
            setUserSettings(settings);
            if (!hasCheckedOnboardingRef.current) {
              hasCheckedOnboardingRef.current = true;
              if (!settings?.height_cm || !settings?.weight_kg) {
                setWizardOpen(true);
              } else if (!settings?.selected_meal_plan) {
                setPlanSelectorOpen(true);
              }
            }
            return settings;
          })
          .catch(() => null);

        const adherencePromise = getAdherenceStats()
          .then((stats) => {
            if (seq !== loadSeqRef.current) return stats;
            setAdherenceStats(stats);
            return stats;
          })
          .catch(() => null);

        await Promise.all([settingsPromise, adherencePromise]);
        if (seq !== loadSeqRef.current) return;
        setLoading(false);

        const secondary = [
          getWeightHistory(30)
            .then((w) => {
              if (seq === loadSeqRef.current) setWeightData(w);
            })
            .catch(() => null),
        ];

        if (targetIsToday && hasAccess) {
          secondary.push(
            (async () => {
              try {
                const dismissed = localStorage.getItem("briefing_dismissed_date");
                const legacyDismissed = localStorage.getItem(
                  "corecontrol_briefing_dismissed_date"
                );
                if (dismissed === dateStr || legacyDismissed === dateStr) {
                  if (seq === loadSeqRef.current) setBriefingDismissed(true);
                  return;
                }
                const briefingRes = await getMorningBriefing();
                if (
                  seq === loadSeqRef.current &&
                  briefingRes &&
                  briefingRes.visible &&
                  briefingRes.briefing
                ) {
                  setMorningBriefing(briefingRes);
                }
              } catch (bErr) {
                if (seq === loadSeqRef.current) handleApiError(bErr);
              }
            })()
          );
        }

        await Promise.all(secondary);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        handleApiError(err);
        setLoadError(
          err?.message ||
            "Unable to connect to server. Please check your internet connection."
        );
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [isAuthenticated, hasAccess, handleApiError, selectedDateStr]
  );

  useEffect(() => {
    if (!isAuthenticated) {
      initialLoadedRef.current = false;
      lastLoadedDateRef.current = null;
      hasCheckedOnboardingRef.current = false;
      lastUserIdRef.current = null;
      return;
    }
    const currentId = user?.id || user?.uid || user?.email || null;
    if (currentId && lastUserIdRef.current !== currentId) {
      initialLoadedRef.current = false;
      lastLoadedDateRef.current = null;
      hasCheckedOnboardingRef.current = false;
      lastUserIdRef.current = currentId;
    }
  }, [isAuthenticated, user?.id, user?.uid, user?.email]);

  useEffect(() => {
    if (!isAuthenticated || !selectedDateStr) return;
    if (initialLoadedRef.current && lastLoadedDateRef.current === selectedDateStr) {
      return;
    }
    initialLoadedRef.current = true;
    lastLoadedDateRef.current = selectedDateStr;
    void loadData(selectedDateStr);
  }, [isAuthenticated, selectedDateStr, loadData]);

  // Active meal plan parsing
  const activePlan = useMemo(() => {
    const raw = userSettings?.selected_meal_plan;
    if (!raw) return null;
    if (typeof raw === "object") {
      return Object.keys(raw).length > 0 ? raw : null;
    }
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && Object.keys(parsed).length > 0
        ? parsed
        : null;
    } catch {
      return null;
    }
  }, [userSettings]);

  const summaryMeals = summary?.meals;

  const isPlannedMealLogged = useCallback(
    (plannedMeal) => {
      if (!summaryMeals?.length || !plannedMeal) return false;
      const pType = (plannedMeal.meal_type || "").toLowerCase().trim();
      const pName = (plannedMeal.dish_name || "").toLowerCase().trim();
      return summaryMeals.some((logged) => {
        const lType = (logged.meal_type || "").toLowerCase().trim();
        const lRaw = (logged.raw_input || "").toLowerCase().trim();
        return (
          (pType && lType === pType) ||
          (pName && lRaw && (lRaw.includes(pName) || pName.includes(lRaw)))
        );
      });
    },
    [summaryMeals]
  );

  const isDinnerLogged = useMemo(() => {
    if (!activePlan?.meals?.length) return false;
    const dinnerMeal = activePlan.meals.find((m) =>
      (m.meal_type || "").toLowerCase().includes("dinner")
    );
    return dinnerMeal ? isPlannedMealLogged(dinnerMeal) : false;
  }, [activePlan, isPlannedMealLogged]);

  const areAllPlannedMealsLogged = useMemo(() => {
    if (!activePlan?.meals?.length) return false;
    return activePlan.meals.every((m) => isPlannedMealLogged(m));
  }, [activePlan, isPlannedMealLogged]);

  const isDayNutritionComplete = isDinnerLogged || areAllPlannedMealsLogged;

  const nextUpIndex = useMemo(() => {
    const meals = activePlan?.meals || [];
    if (!meals.length) return -1;
    if (isDinnerLogged || areAllPlannedMealsLogged) return -1;

    const unloggedSlots = meals
      .map((m, idx) => ({ meal: m, idx, logged: isPlannedMealLogged(m) }))
      .filter((item) => !item.logged);

    if (unloggedSlots.length === 0) return -1;

    let targetType = "dinner";
    if (clientHour < 11) targetType = "breakfast";
    else if (clientHour < 16) targetType = "lunch";
    else if (clientHour < 19) targetType = "snack";

    const getNormalizedType = (m) => {
      const t = (m.meal_type || "").toLowerCase().trim();
      if (t.includes("breakfast")) return "breakfast";
      if (t.includes("lunch")) return "lunch";
      if (t.includes("snack")) return "snack";
      if (t.includes("dinner")) return "dinner";
      return t;
    };

    const currentMatch = unloggedSlots.find(
      (item) => getNormalizedType(item.meal) === targetType
    );
    if (currentMatch) return currentMatch.idx;

    const mealOrder = ["breakfast", "lunch", "snack", "dinner"];
    const currentOrderIdx = mealOrder.indexOf(targetType);
    for (let i = currentOrderIdx + 1; i < mealOrder.length; i++) {
      const aheadMatch = unloggedSlots.find(
        (item) => getNormalizedType(item.meal) === mealOrder[i]
      );
      if (aheadMatch) return aheadMatch.idx;
    }

    return unloggedSlots[0].idx;
  }, [
    activePlan,
    isDinnerLogged,
    areAllPlannedMealsLogged,
    isPlannedMealLogged,
    clientHour,
  ]);

  const triggerConfettiReward = async () => {
    try {
      const confetti = (await import("canvas-confetti")).default;
      confetti({
        particleCount: 80,
        spread: 65,
        origin: { y: 0.65 },
        zIndex: 9999,
      });
    } catch {
      // Non-critical visual flourish
    }
  };

  const handleWizardComplete = async (payload) => {
    try {
      const isAlreadySaved = Boolean(
        payload &&
          (payload.id !== undefined ||
            payload.user_id !== undefined ||
            payload.calorie_goal !== undefined)
      );
      const updatedSettings = isAlreadySaved
        ? payload
        : await updateUserGoals(payload);
      setUserSettings(updatedSettings);
      setWizardOpen(false);

      if (!hasAccess) {
        requireAccess("Upgrade to CoreControl Pro to generate AI meal plans.");
        return;
      }

      setPlanSelectorOpen(true);
      showToast("Metrics updated! Generating meal plans...");
      try {
        const plansData = await getSuggestedMealPlans();
        setSuggestedPlans(plansData);
      } catch {
        // MealPlanSelector will handle fetching/retrying if suggestedPlans is null
      }
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to generate AI meal plans."
        )
      ) {
        setWizardOpen(false);
        return;
      }
      showToast(err?.message || "Failed to save goals", "error");
    }
  };

  const handlePlanSelected = async (planOrSettings) => {
    try {
      const isAlreadySavedSettings = Boolean(
        planOrSettings &&
          (planOrSettings.selected_meal_plan !== undefined ||
            planOrSettings.calorie_goal !== undefined)
      );
      const updated = isAlreadySavedSettings
        ? planOrSettings
        : await selectMealPlan(planOrSettings);
      setUserSettings(updated);
      setPlanSelectorOpen(false);
      showToast({
        type: "success",
        title: "Meal Plan Activated",
        message: `${planOrSettings?.title || "Your custom meal plan"} is now active.`,
      });
      await loadData(selectedDateStr);
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to activate a meal plan."
        )
      ) {
        setPlanSelectorOpen(false);
        return;
      }
      showToast(err?.message || "Failed to activate meal plan", "error");
    }
  };

  const ensureGoalsConfigured = () => {
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      showToast(
        "Please set your fitness and calorie goal before logging meals.",
        "warning"
      );
      setWizardOpen(true);
      return false;
    }
    return true;
  };

  const handleLogMeal = async (e) => {
    e?.preventDefault?.();
    if (!requireAccess("Upgrade to CoreControl Pro to log meals to your diary.")) {
      return;
    }
    if (!ensureGoalsConfigured()) return;
    const trimmed = rawInput.trim();
    if (!trimmed) {
      showToast("Please type a meal description or use photo scan.", "warning");
      return;
    }

    setSubmitting(true);
    try {
      const dateStr = selectedDateStr || formatLocalDateKey(new Date());
      const created = await logMeal(trimmed, mealType, dateStr);
      setRawInput("");
      triggerConfettiReward();
      await loadData(dateStr);
      showToast({
        type: "success",
        title: "Meal Logged",
        message: `${trimmed} logged to diary.`,
        badge: mealType,
        calories: created?.total_calories ?? created?.calories ?? null,
        macros: created
          ? {
              protein: created.total_protein ?? created.protein ?? 0,
              carbs: created.total_carbs ?? created.carbs ?? 0,
              fat: created.total_fat ?? created.fat ?? 0,
            }
          : null,
      });
    } catch (err) {
      if (handleApiError(err, "Your 7-day free trial has ended. Upgrade to log meals.")) {
        return;
      }
      showToast(err?.message || "Failed to log meal", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogPlannedMeal = async (plannedMeal) => {
    if (!requireAccess("Upgrade to CoreControl Pro to log planned meals.")) {
      return false;
    }
    if (!ensureGoalsConfigured()) return false;

    const mealTypeLower = (plannedMeal.meal_type || "lunch").toLowerCase();
    try {
      setLoggingPlannedMeal(mealTypeLower);
      const dateStr = selectedDateStr || formatLocalDateKey(new Date());
      await logMeal(plannedMeal.dish_name, mealTypeLower, dateStr);
      triggerConfettiReward();
      await loadData(dateStr);
      showToast({
        type: "success",
        title: "Planned Meal Logged",
        message: `${plannedMeal.dish_name} added to today's diary.`,
        badge: plannedMeal.meal_type || "Meal",
        calories: plannedMeal.calories,
        macros: {
          protein: plannedMeal.protein,
          carbs: plannedMeal.carbs,
          fat: plannedMeal.fat,
        },
      });
      if (selectedPlannedMealModal) {
        setSelectedPlannedMealModal(null);
      }
      return true;
    } catch (err) {
      if (handleApiError(err, "Your 7-day free trial has ended. Upgrade to log meals.")) {
        return false;
      }
      showToast(err?.message || "Failed to log planned meal.", "error");
      return false;
    } finally {
      setLoggingPlannedMeal(null);
    }
  };

  const handleDeleteMeal = async (mealId) => {
    if (!requireAccess("Upgrade to CoreControl Pro to modify or delete logged meals.")) {
      return;
    }
    try {
      await deleteMeal(mealId);
      await loadData(selectedDateStr);
      showToast("Meal removed from diary.");
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to manage logged meals."
        )
      ) {
        return;
      }
      showToast("Failed to delete meal", "error");
    }
  };

  const handleUpdateItemPortion = async (mealId, itemId, newQuantity) => {
    if (!requireAccess("Upgrade to CoreControl Pro to adjust meal portions.")) {
      return;
    }
    try {
      const updatedMeal = await updateFoodItemPortion(mealId, itemId, newQuantity);
      setSummary((prev) => applyUpdatedMealToSummary(prev, updatedMeal));
      showToast("Portion & macros updated.");
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to adjust meal portions."
        )
      ) {
        return;
      }
      showToast(err?.message || "Could not update meal portion.", "error");
      throw err;
    }
  };

  const handleTriggerMealLog = (targetType, defaultDish) => {
    if (targetType) {
      setSelectedMealType(targetType.toLowerCase());
    }
    if (defaultDish) {
      setRawInput(defaultDish);
    }
    if (quickLogInputRef.current) {
      quickLogInputRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => quickLogInputRef.current?.focus(), 250);
    }
  };

  const handleScanPhotoNav = () => {
    if (!requireAccess("Upgrade to CoreControl Pro to scan meals with AI.")) {
      return;
    }
    if (!ensureGoalsConfigured()) return;
    const dateParam = selectedDateStr || todayKey || formatLocalDateKey(new Date());
    router.push(`/scan?date=${dateParam}`);
  };

  const consumedCals = summary?.total_calories || 0;
  const goalCals = summary?.calorie_goal || 2000;
  const calorieTarget = getCalorieTargetStatus(consumedCals, goalCals);
  const isSurplus = calorieTarget.status === "exceeded";
  const surplusCals = calorieTarget.surplus;
  const calPercent = calorieTarget.percent;

  const dateLabel = useMemo(() => {
    if (!selectedDateStr) return "Today";
    const [y, m, d] = selectedDateStr.split("-").map(Number);
    const localDate = new Date(y, m - 1, d, 12, 0, 0);
    return localDate.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  }, [selectedDateStr]);

  const activityHref = selectedDateStr
    ? `/activity?date=${selectedDateStr}`
    : "/activity";

  const isMealsLoading =
    !loadError &&
    (loading ||
      (Boolean(selectedDateStr) &&
        loadedDate !== null &&
        loadedDate !== selectedDateStr));

  if (authLoading || !isAuthenticated) {
    return (
      <main className={styles.page}>
        <div className={styles.loaderState}>
          <div className={styles.loaderSpinner} />
          <span>Loading CoreControl...</span>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      {/* Sticky Top Header */}
      <header className={`${styles.topHeader} ${isScrolled ? styles.topHeaderShadow : ""}`}>
        <div className={styles.topHeaderInner}>
          <div className={styles.logoRow}>
            <DumbbellIcon size={21} color="var(--color-primary)" />
            <span className={styles.logoText}>CoreControl</span>
            {isPro ? <span className={styles.proHeaderBadge}>PRO</span> : null}
          </div>

          <div
            className={`${styles.headerCenter} ${
              isScrolled ? styles.headerCenterVisible : ""
            }`}
          >
            <Link
              href="/streak"
              className={styles.streakHeaderPill}
              aria-label={`Streak: ${adherenceStats?.current_streak ?? 0} days. Tap to view streak and achievements.`}
            >
              <FlameIcon size={13} color="var(--color-primary)" />
              <span className={styles.streakHeaderText}>
                {adherenceStats?.current_streak ?? 0}d
              </span>
            </Link>
          </div>

          <Link href={activityHref} className={styles.datePill}>
            {dateLabel}
          </Link>
        </div>
      </header>

      <div className={styles.scrollContainer}>
        {/* Historical Date Drilldown Banner */}
        {!isToday ? (
          <div className={styles.viewingDateBanner} role="region" aria-label="Selected date">
            <span className={styles.viewingDateText}>
              Viewing {dateLabel}
            </span>
            <Link href="/" className={styles.backToTodayLink}>
              <ChevronLeftIcon size={14} color="#FFFFFF" />
              <span>Back to Today</span>
            </Link>
          </div>
        ) : null}

        {/* Connection Error Banner */}
        {loadError ? (
          <div className={styles.errorBannerContainer} role="alert">
            <div className={styles.errorBannerLeft}>
              <AlertTriangleIcon size={20} color="var(--color-danger-text)" />
              <div className={styles.errorTextWrap}>
                <span className={styles.errorBannerTitle}>Connection Error</span>
                <p className={styles.errorBannerSubtitle}>{loadError}</p>
              </div>
            </div>
            <button
              type="button"
              className={styles.retryButton}
              onClick={() => loadData(selectedDateStr)}
            >
              Tap to Retry
            </button>
          </div>
        ) : null}

        {/* Dynamic Personalized Greeting Header */}
        <DynamicGreetingHeader
          user={user}
          userSettings={userSettings}
          summary={summary}
          adherenceStats={adherenceStats}
          streakHref="/streak"
        />

        {/* Contextual Milestones */}
        <ContextualMilestoneCard
          adherenceStats={adherenceStats}
          weightData={weightData}
          summary={summary}
          userSettings={userSettings}
          achievementsHref="/streak"
        />

        {/* Compact Streak Banner */}
        <Link
          href="/streak"
          className={styles.streakBanner}
          aria-label={`Streak banner: ${adherenceStats?.current_streak ?? 0} day streak, ${Math.round(adherenceStats?.weekly_adherence_score ?? 0)}% weekly adherence.`}
        >
          <span className={styles.streakBannerLeft}>
            <FlameIcon size={16} color="var(--color-primary)" />
            <span className={styles.streakBannerText}>
              <strong className={styles.boldText}>
                {adherenceStats?.current_streak ?? 0}
              </strong>{" "}
              day streak
            </span>
          </span>
          <span className={styles.streakDot}>•</span>
          <span className={styles.streakBannerSub}>
            {Math.round(adherenceStats?.weekly_adherence_score ?? 0)}% weekly
          </span>
          <ChevronRightIcon size={16} color="var(--color-primary)" />
        </Link>

        {/* Daily Calorie Budget Card */}
        <section className={styles.card} aria-label="Daily Calorie Budget">
          <div className={styles.nutritionBudgetHeader}>
            <div>
              <h2 className={styles.cardTitle}>Daily Calorie Budget</h2>
              <p className={styles.nutritionBudgetSub}>
                {isSurplus
                  ? `Over budget by ${surplusCals.toLocaleString()} kcal`
                  : `Target: ${goalCals.toLocaleString()} kcal • ${calPercent}% consumed`}
              </p>
            </div>
            <Badge
              variant={calorieTarget.badgeVariant}
              label={calorieTarget.badgeLabel}
              size="sm"
            />
          </div>

          <CalorieRing
            consumed={consumedCals}
            goal={goalCals}
            size={156}
            href={activityHref}
            accessibilityLabel={`Calorie progress: ${consumedCals} of ${goalCals} kcal eaten. Tap to view activity details.`}
          />

          {/* 3-Col Macro Summary */}
          <div className={styles.fitStatsRow}>
            <div className={styles.fitStatItem}>
              <span className={styles.fitStatVal} style={{ color: "var(--color-protein)" }}>
                {summary?.total_protein || 0}g
              </span>
              <span className={styles.fitStatLbl}>
                Protein ({summary?.protein_goal || 150}g)
              </span>
            </div>
            <div className={styles.fitStatDivider} />
            <div className={styles.fitStatItem}>
              <span className={styles.fitStatVal} style={{ color: "var(--color-carbs)" }}>
                {summary?.total_carbs || 0}g
              </span>
              <span className={styles.fitStatLbl}>
                Carbs ({summary?.carbs_goal || 200}g)
              </span>
            </div>
            <div className={styles.fitStatDivider} />
            <div className={styles.fitStatItem}>
              <span
                className={styles.fitStatVal}
                style={{ color: "var(--color-fat-text)" }}
              >
                {summary?.total_fat || 0}g
              </span>
              <span className={styles.fitStatLbl}>
                Fat ({summary?.fat_goal || 65}g)
              </span>
            </div>
          </div>

          {/* 3 Mini 4px Macro Distribution Tracks */}
          <div className={styles.miniMacroTracksContainer}>
            <div className={styles.miniMacroTrackItem}>
              <div className={styles.miniMacroTrackHeader}>
                <span
                  className={styles.miniMacroTrackName}
                  style={{ color: "var(--color-protein)" }}
                >
                  Protein
                </span>
                <span className={styles.miniMacroTrackPct}>
                  {Math.round(
                    ((summary?.total_protein || 0) / (summary?.protein_goal || 150)) * 100
                  )}
                  %
                </span>
              </div>
              <div className={styles.miniMacroTrackBg}>
                <div
                  className={styles.miniMacroTrackFill}
                  style={{
                    width: `${Math.min(
                      ((summary?.total_protein || 0) / (summary?.protein_goal || 150)) *
                        100,
                      100
                    )}%`,
                    backgroundColor: "var(--color-protein)",
                  }}
                />
              </div>
            </div>

            <div className={styles.miniMacroTrackItem}>
              <div className={styles.miniMacroTrackHeader}>
                <span
                  className={styles.miniMacroTrackName}
                  style={{ color: "var(--color-carbs)" }}
                >
                  Carbs
                </span>
                <span className={styles.miniMacroTrackPct}>
                  {Math.round(
                    ((summary?.total_carbs || 0) / (summary?.carbs_goal || 200)) * 100
                  )}
                  %
                </span>
              </div>
              <div className={styles.miniMacroTrackBg}>
                <div
                  className={styles.miniMacroTrackFill}
                  style={{
                    width: `${Math.min(
                      ((summary?.total_carbs || 0) / (summary?.carbs_goal || 200)) * 100,
                      100
                    )}%`,
                    backgroundColor: "var(--color-carbs)",
                  }}
                />
              </div>
            </div>

            <div className={styles.miniMacroTrackItem}>
              <div className={styles.miniMacroTrackHeader}>
                <span
                  className={styles.miniMacroTrackName}
                  style={{ color: "var(--color-fat-text)" }}
                >
                  Fat
                </span>
                <span className={styles.miniMacroTrackPct}>
                  {Math.round(
                    ((summary?.total_fat || 0) / (summary?.fat_goal || 65)) * 100
                  )}
                  %
                </span>
              </div>
              <div className={styles.miniMacroTrackBg}>
                <div
                  className={styles.miniMacroTrackFill}
                  style={{
                    width: `${Math.min(
                      ((summary?.total_fat || 0) / (summary?.fat_goal || 65)) * 100,
                      100
                    )}%`,
                    backgroundColor: "var(--color-fat)",
                  }}
                />
              </div>
            </div>
          </div>

          <Link
            href={activityHref}
            className={styles.nutritionCardFooter}
            aria-label="View full nutrition activity breakdown"
          >
            <span className={styles.fitFooterLeft}>
              <span className={styles.fitStatusDot} />
              <span className={styles.fitFooterHint}>
                {summary?.meal_count || 0} meals logged {isToday ? "today" : `on ${dateLabel}`} • Tap for detailed analytics
              </span>
            </span>
            <ChevronRightIcon size={15} color="var(--color-primary)" />
          </Link>
        </section>

        {/* Today's Planned Meals Horizontal Carousel */}
        {isToday && activePlan?.meals?.length > 0 ? (
          <section className={styles.plannedMealsContainer} aria-label="Today's Planned Meals">
            <div className={styles.plannedHeaderRow}>
              <div className={styles.plannedTitleCol}>
                <div className={styles.plannedTitleWrap}>
                  <h2 className={styles.cardTitle}>Today&apos;s Planned Meals</h2>
                  {isDayNutritionComplete ? (
                    <Badge
                      variant="success"
                      size="sm"
                      label="All Set for Today"
                      icon={<CheckCircleIcon size={12} color="var(--color-success)" />}
                    />
                  ) : null}
                </div>
                <p className={styles.plannedSubTitle}>
                  {isDayNutritionComplete
                    ? areAllPlannedMealsLogged
                      ? "100% of daily scheduled meals logged • Rest & recover"
                      : "Dinner completed • Evening nutrition goal reached"
                    : activePlan.title || "AI Daily Schedule"}
                </p>
              </div>
              <Link href="/meal-plan" className={styles.viewPlanLink}>
                <span>View Plan</span>
                <ChevronRightIcon size={14} color="var(--color-primary)" />
              </Link>
            </div>

            <div className={styles.plannedScrollRow}>
              {isDayNutritionComplete ? (
                <Link
                  href="/meal-plan"
                  className={`${styles.plannedCardBase} ${styles.completedDayCard}`}
                >
                  <div className={styles.plannedCardHeader}>
                    <span className={styles.completedTagRow}>
                      <CheckCircleIcon size={14} color="var(--color-success)" />
                      <span
                        className={styles.plannedTypeTag}
                        style={{ color: "var(--color-success)" }}
                      >
                        {areAllPlannedMealsLogged ? "100% COMPLETE" : "DINNER LOGGED"}
                      </span>
                    </span>
                    <Badge variant="success" size="sm" label="All Set" />
                  </div>

                  <p className={styles.plannedDishName}>
                    {areAllPlannedMealsLogged
                      ? "All Daily Meals Accounted For"
                      : "Evening Nutrition Logged"}
                  </p>

                  <div className={styles.plannedMacroRow}>
                    <span className={styles.plannedMacroText}>
                      {summary?.meal_count ?? activePlan.meals.length} meals logged •{" "}
                      {summary?.total_calories ?? (activePlan.daily_calories || 0)} kcal
                    </span>
                  </div>

                  <div className={styles.plannedActionArea}>
                    <div className={styles.completionRestBadge}>
                      <MoonIcon size={13} color="var(--color-hydration-sky)" />
                      <span className={styles.completionRestText}>
                        Rest &amp; Recover for Tomorrow
                      </span>
                    </div>
                  </div>
                </Link>
              ) : null}

              {activePlan.meals.map((m, idx) => {
                const typeLower = (m.meal_type || "lunch").toLowerCase();
                const logged = isPlannedMealLogged(m);
                const isCurrentSlot = nextUpIndex === idx;
                const isLoggingThis = loggingPlannedMeal === typeLower;
                const costInfo = estimateMealCost(m, activePlan, userSettings);

                return (
                  <div
                    key={`${m.meal_type || "meal"}-${idx}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedPlannedMealModal(m)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedPlannedMealModal(m);
                      }
                    }}
                    className={`${styles.plannedCardBase} ${styles.plannedMealCard} ${
                      isCurrentSlot ? styles.plannedMealCardHighlight : ""
                    }`}
                  >
                    <div className={styles.plannedCardHeader}>
                      <div className={styles.plannedSlotMeta}>
                        <span className={styles.plannedTypeTag}>
                          {(m.meal_type || "MEAL").toUpperCase()}
                        </span>
                        {isCurrentSlot ? (
                          <Badge variant="primary" size="sm" label="Next Up" />
                        ) : null}
                      </div>
                      <span className={styles.plannedCals}>{m.calories} kcal</span>
                    </div>

                    <p className={styles.plannedDishName}>{m.dish_name}</p>

                    <div className={styles.plannedMacroRow}>
                      <span className={styles.plannedMacroText}>
                        P:{" "}
                        <strong style={{ color: "var(--color-protein)" }}>
                          {m.protein}g
                        </strong>{" "}
                        • C: {m.carbs}g
                      </span>
                      <Badge variant="warning" size="sm" label={costInfo.formatted} />
                    </div>

                    <div
                      className={styles.plannedActionArea}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {logged ? (
                        <Badge
                          variant="success"
                          label="Logged to Diary"
                          size="md"
                          className={styles.loggedFullBadge}
                        />
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          fullWidth
                          title="Log to Today"
                          loading={isLoggingThis}
                          onClick={() => handleLogPlannedMeal(m)}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Morning Welcome Feedback & Improvements Card */}
        {isToday && morningBriefing && !briefingDismissed ? (
          <MorningBriefingCard
            briefingData={morningBriefing}
            onDismiss={() => {
              setBriefingDismissed(true);
              const dateStr = todayKey || formatLocalDateKey(new Date());
              try {
                localStorage.setItem("briefing_dismissed_date", dateStr);
                localStorage.setItem("corecontrol_briefing_dismissed_date", dateStr);
              } catch {
                // Ignore
              }
            }}
            onLogBreakfast={() => handleTriggerMealLog("breakfast")}
          />
        ) : null}

        {/* Missed Meal Alert Banner */}
        {isToday ? (
          <MissedMealBanner
            user={user}
            userSettings={userSettings}
            summary={summary}
            isToday={isToday}
            onLogMeal={handleTriggerMealLog}
          />
        ) : null}

        {/* Quick Log Meal Card */}
        {isToday ? (
          <Card variant="default" padding="lg" className={styles.quickLogCard}>
          <form onSubmit={handleLogMeal}>
            <div className={styles.quickLogHeaderRow}>
              <div className={styles.quickLogHeaderLeft}>
                <div className={styles.quickLogTitleRow}>
                  <ZapIcon size={18} color="var(--color-primary)" />
                  <h2 className={styles.quickLogTitle}>Quick Log Meal</h2>
                </div>
                <p className={styles.quickLogSubTitle}>
                  Type food or snap a photo for instant macro breakdown
                </p>
              </div>
              <Badge variant="primary" label={mealType.toUpperCase()} size="sm" />
            </div>

            <div className={styles.quickLogInputWrapper}>
              <SearchIcon size={16} color="var(--color-text-secondary)" />
              <input
                ref={quickLogInputRef}
                id="meal-input"
                type="text"
                className={styles.quickLogTextInput}
                placeholder="e.g. 2 eggs, 1 toast with butter"
                value={rawInput}
                onChange={(e) => setRawInput(e.target.value)}
                disabled={submitting}
                maxLength={500}
              />
              {rawInput.length > 0 ? (
                <button
                  type="button"
                  className={styles.quickLogClearBtn}
                  onClick={() => setRawInput("")}
                  aria-label="Clear meal description"
                >
                  <CloseIcon size={12} color="var(--color-text-secondary)" />
                </button>
              ) : null}
            </div>

            <div className={styles.quickLogTypeRow}>
              {["breakfast", "lunch", "snack", "dinner"].map((t) => {
                const isSelected = mealType === t;
                const label = t.charAt(0).toUpperCase() + t.slice(1);
                return (
                  <button
                    key={t}
                    type="button"
                    className={`${styles.quickLogTypePill} ${
                      isSelected ? styles.quickLogTypePillActive : ""
                    }`}
                    onClick={() => setSelectedMealType(t)}
                    aria-pressed={isSelected}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <RecentMealsChips
              recentItems={summary?.recent_items}
              currentMealType={mealType}
              onSelectSuggestion={(itemName) => {
                setRawInput((prev) => {
                  const trimmed = prev.trim();
                  if (!trimmed) return itemName;
                  return `${trimmed}, ${itemName}`;
                });
              }}
              onQuickLog={async (item) => {
                if (
                  !requireAccess("Upgrade to CoreControl Pro to quick-log meals.")
                ) {
                  return;
                }
                if (!ensureGoalsConfigured()) return;
                const itemMealType = (item.meal_type || mealType).toLowerCase();
                try {
                  setSubmitting(true);
                  const dateStr = selectedDateStr || formatLocalDateKey(new Date());
                  const created = await logMeal(item.name, itemMealType, dateStr);
                  triggerConfettiReward();
                  await loadData(dateStr);
                  showToast({
                    type: "success",
                    title: "Meal Logged",
                    message: `${item.name} added to today's diary.`,
                    badge: itemMealType,
                    calories: created?.total_calories ?? item.calories ?? null,
                    macros: created
                      ? {
                          protein: created.total_protein ?? item.protein ?? 0,
                          carbs: created.total_carbs ?? item.carbs ?? 0,
                          fat: created.total_fat ?? item.fat ?? 0,
                        }
                      : null,
                  });
                } catch (err) {
                  if (
                    handleApiError(
                      err,
                      "Your 7-day free trial has ended. Upgrade to log meals."
                    )
                  ) {
                    return;
                  }
                  showToast(err?.message || "Failed to log meal.", "error");
                } finally {
                  setSubmitting(false);
                }
              }}
              disabled={submitting}
            />

            <div className={styles.quickLogActionRow}>
              <Button
                type="submit"
                title="Log Meal"
                loading={submitting}
                variant="primary"
                size="md"
                className={styles.quickLogBtnFlex}
                disabled={submitting}
              />
              <Button
                type="button"
                title="Scan Photo"
                onClick={handleScanPhotoNav}
                variant="secondary"
                size="md"
                className={styles.quickLogBtnFlex}
                disabled={submitting}
              />
            </div>
          </form>
        </Card>
        ) : null}

        {/* Logged Meals List */}
        <section className={styles.card} aria-label="Logged Meals">
          <div className={styles.mealsHeader}>
            <h2 className={styles.cardTitle}>Logged Meals</h2>
            <Badge
              label={`${summary?.meal_count || 0} meals`}
              variant="neutral"
              size="sm"
            />
          </div>

          {isMealsLoading ? (
            <div className={styles.mealsSkeleton}>
              {isToday ? "Loading today's meals..." : `Loading meals for ${dateLabel}...`}
            </div>
          ) : !summary?.meals?.length ? (
            <div className={styles.emptyBox}>
              <PlateUtensilsIcon size={36} color="var(--color-text-tertiary)" />
              <p className={styles.emptyText}>No meals logged for this date</p>
            </div>
          ) : (
            summary.meals.map((m) => (
              <MealCard
                key={m.id}
                meal={m}
                isToday={isToday}
                onDelete={handleDeleteMeal}
                onPreviewImage={setPreviewImage}
                onUpdateItemPortion={handleUpdateItemPortion}
              />
            ))
          )}
        </section>

        {/* Android App Download Banner */}
        <a
          href="https://play.google.com/store/apps/details?id=com.fitscan.wellness"
          target="_blank"
          rel="noopener noreferrer"
          className={styles.androidAppCard}
          aria-label="Get CoreControl for Android — Download on Google Play for a more personalized experience"
        >
          <span className={styles.androidIconWrap}>
            <AndroidPlayIcon size={20} />
          </span>
          <span className={styles.androidTextCol}>
            <span className={styles.androidTitle}>Get CoreControl for Android</span>
            <span className={styles.androidSubtitle}>
              Download on Google Play for a more personalized experience
            </span>
          </span>
          <span className={styles.androidActionPill}>
            <span>Get App</span>
            <ChevronRightIcon size={14} color="var(--color-primary)" />
          </span>
        </a>
      </div>

      {/* Meal Image Full Preview <dialog> */}
      <dialog
        ref={previewDialogRef}
        className={styles.imageDialog}
        aria-label="Meal photo preview"
        closedby="any"
        onCancel={(e) => {
          e.preventDefault();
          setPreviewImage(null);
        }}
        onPointerDown={(e) => {
          const dialog = previewDialogRef.current;
          if (!dialog) return;
          const rect = dialog.getBoundingClientRect();
          pressedOutsidePreviewRef.current =
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom;
        }}
        onPointerUp={(e) => {
          const dialog = previewDialogRef.current;
          if (!dialog || !pressedOutsidePreviewRef.current) return;
          const rect = dialog.getBoundingClientRect();
          const releasedOutside =
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom;
          pressedOutsidePreviewRef.current = false;
          if (releasedOutside) {
            setPreviewImage(null);
          }
        }}
      >
        {previewImage ? (
          <div className={styles.imageModalBody}>
            <button
              type="button"
              className={styles.imageModalClose}
              onClick={() => setPreviewImage(null)}
              autoFocus
            >
              <CloseIcon size={14} color="var(--color-text-primary)" />
              <span>Close</span>
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewImage}
              alt="Enlarged meal preview"
              className={styles.imageModalImg}
            />
          </div>
        ) : null}
      </dialog>

      {/* Onboarding Wizard Modal */}
      {wizardOpen && subResolved && hasAccess ? (
        <OnboardingWizard
          isOpen={wizardOpen}
          visible={wizardOpen}
          initialSettings={userSettings}
          onComplete={handleWizardComplete}
          onCancel={() => setWizardOpen(false)}
          onClose={() => setWizardOpen(false)}
        />
      ) : null}

      {/* AI Meal Plan Selector Modal */}
      {planSelectorOpen && subResolved && hasAccess ? (
        <MealPlanSelector
          isOpen={planSelectorOpen}
          visible={planSelectorOpen}
          initialPlans={suggestedPlans}
          onSelectPlan={handlePlanSelected}
          onPlanSelected={handlePlanSelected}
          onClose={() => setPlanSelectorOpen(false)}
          onBackToWizard={() => {
            setPlanSelectorOpen(false);
            setWizardOpen(true);
          }}
        />
      ) : null}

      {/* Shared Meal Detail Modal */}
      <MealDetailModal
        visible={Boolean(selectedPlannedMealModal)}
        meal={selectedPlannedMealModal}
        selectedPlan={activePlan}
        userSettings={userSettings}
        isToday={isToday}
        isAlreadyLogged={isPlannedMealLogged(selectedPlannedMealModal)}
        isLogging={
          loggingPlannedMeal ===
          (selectedPlannedMealModal?.meal_type || "").toLowerCase()
        }
        onLogMeal={handleLogPlannedMeal}
        onClose={() => setSelectedPlannedMealModal(null)}
      />
    </main>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <main className={styles.page}>
          <div className={styles.loaderState}>
            <div className={styles.loaderSpinner} />
            <span>Loading CoreControl...</span>
          </div>
        </main>
      }
    >
      <HomePageContent />
    </Suspense>
  );
}
