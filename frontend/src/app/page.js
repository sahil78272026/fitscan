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
import { Button, Badge } from "@/components/ui";
import {
  DumbbellIcon,
  FlameIcon,
  AlertTriangleIcon,
  PlateUtensilsIcon,
  CloseIcon,
  CheckCircleIcon,
  MoonIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "@/components/ui/Icons";
import DynamicGreetingHeader from "@/components/DynamicGreetingHeader";
import ContextualMilestoneCard from "@/components/ContextualMilestoneCard";
import MorningBriefingCard from "@/components/MorningBriefingCard";
import MissedMealBanner from "@/components/MissedMealBanner";
import RecentMealsChips from "@/components/RecentMealsChips";
import MealCard from "@/components/MealCard";
import MealDetailModal from "@/components/MealDetailModal";
import OnboardingWizard from "@/components/OnboardingWizard";
import MealPlanSelector from "@/components/MealPlanSelector";
import MotionProBadge from "@/components/MotionProBadge";
import { computeHealthPoints } from "@/components/HealthPointsCard";
import { MotionLoadingOverlay } from "@/components/MotionLoader";
import {
  useHomeMotionScene,
  MotionStreakBanner,
  MotionCalorieHeroCard,
  MotionQuickLogCard,
  MotionFloatingLogButton,
} from "@/components/MotionHomeElements";
import RecedeExit, { EXIT_DURATION } from "@/motion/RecedeExit";
import { getPlannedMealStatus } from "@/lib/plannedMealStatus";
import { applyUpdatedMealToSummary } from "@/lib/formatPortion";
import { estimateMealCost } from "@/lib/mealCostEstimator";
import {
  getDailySummary,
  getSettings,
  getAdherenceStats,
  getWeightHistory,
  getMorningBriefing,
  logMeal,
  scanMealImage,
  deleteMeal,
  updateMeal,
  updateFoodItemPortion,
  updateUserGoals,
  getSuggestedMealPlans,
  selectMealPlan,
} from "@/lib/api";
import { uploadMealImageToFirebase } from "@/lib/firebase";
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
  const [isQuickInputFocused, setIsQuickInputFocused] = useState(false);
  const [quickLogSheetOpen, setQuickLogSheetOpen] = useState(false);
  const [deletingMealIds, setDeletingMealIds] = useState([]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    if (quickLogSheetOpen) {
      document.body.dataset.quickLogOpen = "true";
    } else {
      delete document.body.dataset.quickLogOpen;
    }
    return () => {
      delete document.body.dataset.quickLogOpen;
    };
  }, [quickLogSheetOpen]);
  const motionFrame = useHomeMotionScene(1.4);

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
      showToast("Goals updated!");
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
    setDeletingMealIds((prev) => (prev.includes(mealId) ? prev : [...prev, mealId]));
    try {
      await Promise.all([
        deleteMeal(mealId),
        new Promise((resolve) => setTimeout(resolve, EXIT_DURATION * 1000)),
      ]);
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
    } finally {
      setDeletingMealIds((prev) => prev.filter((id) => id !== mealId));
    }
  };

  const handleUpdateMealType = async (mealId, newMealType) => {
    if (!requireAccess("Upgrade to CoreControl Pro to update meal type.")) {
      return;
    }
    try {
      const updatedMeal = await updateMeal(mealId, { meal_type: newMealType });
      setSummary((prev) => applyUpdatedMealToSummary(prev, updatedMeal));
      showToast(`Moved meal to ${newMealType}.`);
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to update meals."
        )
      ) {
        return;
      }
      showToast(err?.message || "Could not update meal type.", "error");
      throw err;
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
    setQuickLogSheetOpen(true);
    setTimeout(() => quickLogInputRef.current?.focus(), 220);
  };

  const handleScanPhotoNav = () => {
    if (!requireAccess("Upgrade to CoreControl Pro to scan meals with AI.")) {
      return;
    }
    if (!ensureGoalsConfigured()) return;
    cameraInputRef.current?.click();
  };

  const cameraInputRef = useRef(null);
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [pendingPhotoFile, setPendingPhotoFile] = useState(null);
  const [pendingPhotoPreview, setPendingPhotoPreview] = useState("");
  const [pendingPhotoNote, setPendingPhotoNote] = useState("");

  useEffect(() => {
    return () => {
      if (pendingPhotoPreview) {
        URL.revokeObjectURL(pendingPhotoPreview);
      }
    };
  }, [pendingPhotoPreview]);

  const clearPendingPhoto = () => {
    if (pendingPhotoPreview) {
      URL.revokeObjectURL(pendingPhotoPreview);
    }
    setPendingPhotoPreview("");
    setPendingPhotoFile(null);
    setPendingPhotoNote("");
  };

  const handleDirectPhotoSelected = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (pendingPhotoPreview) {
      URL.revokeObjectURL(pendingPhotoPreview);
    }
    setPendingPhotoFile(file);
    setPendingPhotoPreview(URL.createObjectURL(file));
    setPendingPhotoNote(rawInput.trim());
  };

  const handleConfirmPendingPhoto = async () => {
    const file = pendingPhotoFile;
    const note = pendingPhotoNote.trim();
    if (!file) return;
    clearPendingPhoto();
    setScanningPhoto(true);
    try {
      const dateParam = selectedDateStr || todayKey || formatLocalDateKey(new Date());
      const uploadPromise = uploadMealImageToFirebase(
        file,
        user?.id || user?.uid || "user"
      ).catch(() => null);
      const uploadedImageUrl = await Promise.race([
        uploadPromise,
        new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
      ]);
      const created = await scanMealImage(
        file,
        note,
        mealType,
        dateParam,
        uploadedImageUrl
      );
      if (created?.id && !uploadedImageUrl) {
        uploadPromise.then((finalUrl) => {
          if (finalUrl) {
            updateMeal(created.id, { image_url: finalUrl }).catch(() => {});
          }
        });
      }
      setRawInput("");
      await loadData(dateParam);
      showToast(
        created?.meal_name
          ? `${created.meal_name} logged from photo.`
          : "Meal analyzed and logged from photo.",
        "success"
      );
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to scan meals."
        )
      ) {
        return;
      }
      showToast(err?.message || "Failed to analyze meal photo.", "error");
    } finally {
      setScanningPhoto(false);
    }
  };

  const consumedCals = summary?.total_calories || 0;
  const goalCals = summary?.calorie_goal || 2000;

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
            {isPro ? <MotionProBadge compact /> : null}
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

        {/* Compact Streak Banner */}
        <MotionStreakBanner
          streakDays={adherenceStats?.current_streak ?? 0}
          weeklyAdherence={adherenceStats?.weekly_adherence_score ?? 0}
          frame={motionFrame}
          onPress={() => router.push("/streak")}
        />

        {/* Daily Calorie Budget Card */}
        <MotionCalorieHeroCard
          consumedCals={consumedCals}
          goalCals={goalCals}
          protein={summary?.total_protein || 0}
          proteinGoal={summary?.protein_goal || 150}
          carbs={summary?.total_carbs || 0}
          carbsGoal={summary?.carbs_goal || 200}
          fat={summary?.total_fat || 0}
          fatGoal={summary?.fat_goal || 65}
          mealCount={summary?.meal_count || 0}
          healthPoints={computeHealthPoints({
            eatenCals: consumedCals,
            goalCals,
            protein: summary?.total_protein || 0,
            proteinGoal: summary?.protein_goal || 150,
            mealCount: summary?.meal_count || 0,
            waterMl: summary?.water_ml || 0,
            waterGoal: userSettings?.water_goal_ml || 2500,
            steps: summary?.steps || 0,
            stepsGoal: userSettings?.steps_goal || 8000,
          }).total}
          frame={motionFrame}
          onPressRing={() => router.push(activityHref)}
          onPressFooter={() => router.push(activityHref)}
        />

        {/* Today's Planned Meals Horizontal Carousel (disabled: replaced by logged-meal suggestions) */}
        {false && isToday && activePlan?.meals?.length > 0 ? (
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
                const mealStatus = getPlannedMealStatus(m, summaryMeals);
                const logged = mealStatus.status !== "unlogged";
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
                          variant={mealStatus.status === "substituted" ? "warning" : "success"}
                          label={mealStatus.status === "substituted" ? "Substituted" : "Logged to Diary"}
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
              <PlateUtensilsIcon size={36} color="var(--color-primary)" />
              <p className={styles.emptyTitle}>
                {!isToday
                  ? "No meals logged for this date"
                  : (summary?.recent_items?.length || 0) > 0 ||
                      (adherenceStats?.current_streak || 0) > 0 ||
                      (adherenceStats?.total_logged_days || 0) > 0
                    ? "No meals logged yet today"
                    : "Log your first meal"}
              </p>
              {isToday ? (
                <>
                  <p className={styles.emptyText}>
                    {(summary?.recent_items?.length || 0) > 0 ||
                    (adherenceStats?.current_streak || 0) > 0 ||
                    (adherenceStats?.total_logged_days || 0) > 0
                      ? "Snap a photo or log your next meal."
                      : "Log 3 meals to unlock smart picks from your own food."}
                  </p>
                  <div className={styles.emptyActionsRow}>
                    <button
                      type="button"
                      className={styles.emptyPrimaryBtn}
                      onClick={handleScanPhotoNav}
                    >
                      Scan Photo
                    </button>
                    <button
                      type="button"
                      className={styles.emptySecondaryBtn}
                      onClick={() => handleTriggerMealLog()}
                    >
                      Type Meal
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          ) : (
            summary.meals.map((m) => (
              <RecedeExit key={m.id} exiting={deletingMealIds.includes(m.id)}>
                <MealCard
                  meal={m}
                  isToday={isToday}
                  onDelete={handleDeleteMeal}
                  onPreviewImage={setPreviewImage}
                  onUpdateItemPortion={handleUpdateItemPortion}
                  onUpdateMealType={handleUpdateMealType}
                />
              </RecedeExit>
            ))
          )}
        </section>
      </div>

      {/* Floating Quick Log Button */}
      {isToday && !quickLogSheetOpen ? (
        <MotionFloatingLogButton
          frame={motionFrame}
          onPress={() => handleTriggerMealLog()}
        />
      ) : null}

      {/* Phase 2: One-Handed Quick Log + Scan Bottom Sheet */}
      {isToday && quickLogSheetOpen ? (
        <div
          className={styles.quickSheetOverlay}
          role="dialog"
          aria-modal="true"
          aria-label="Quick Log Meal"
          onClick={() => setQuickLogSheetOpen(false)}
        >
          <div
            className={styles.quickSheetContainer}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.quickSheetHandleRow}>
              <span className={styles.quickSheetHandle} aria-hidden="true" />
              <button
                type="button"
                className={styles.quickSheetCloseBtn}
                onClick={() => setQuickLogSheetOpen(false)}
                aria-label="Cancel and close quick log tray"
              >
                <CloseIcon size={16} color="var(--color-text-secondary)" />
              </button>
            </div>
            <MotionQuickLogCard
              mealType={mealType}
              onSelectMealType={setSelectedMealType}
              rawInput={rawInput}
              onChangeRawInput={setRawInput}
              isInputFocused={isQuickInputFocused}
              onFocusInput={() => setIsQuickInputFocused(true)}
              onBlurInput={() => setIsQuickInputFocused(false)}
              submitting={submitting}
              onSubmitMeal={async () => {
                await handleLogMeal();
                setQuickLogSheetOpen(false);
              }}
              onScanPhoto={() => {
                setQuickLogSheetOpen(false);
                handleScanPhotoNav();
              }}
              frame={motionFrame}
              inputRef={quickLogInputRef}
              recentChips={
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
                      setQuickLogSheetOpen(false);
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
              }
            />
            <button
              type="button"
              className={styles.quickSheetCancelBtn}
              onClick={() => setQuickLogSheetOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleDirectPhotoSelected}
        aria-label="Capture or select meal photo"
      />

      {pendingPhotoFile ? (
        <div
          className={styles.quickSheetOverlay}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm meal photo and add optional note"
          onClick={clearPendingPhoto}
        >
          <div
            className={styles.photoConfirmSheet}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className={styles.photoConfirmTitle}>Add note (optional)</h3>
            {pendingPhotoPreview ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={pendingPhotoPreview}
                alt="Captured meal preview"
                className={styles.photoConfirmThumb}
              />
            ) : null}
            <textarea
              className={styles.photoConfirmInput}
              placeholder="e.g. 2 ghee rotis, less oil, half bowl dal"
              value={pendingPhotoNote}
              onChange={(e) => setPendingPhotoNote(e.target.value)}
              rows={2}
              maxLength={200}
            />
            <button
              type="button"
              className={styles.photoConfirmPrimaryBtn}
              onClick={handleConfirmPendingPhoto}
            >
              Analyze &amp; Log
            </button>
            <div className={styles.photoConfirmSecondaryRow}>
              <button
                type="button"
                className={styles.photoConfirmSecondaryBtn}
                onClick={() => {
                  clearPendingPhoto();
                  cameraInputRef.current?.click();
                }}
              >
                Retake
              </button>
              <button
                type="button"
                className={styles.photoConfirmSecondaryBtn}
                onClick={clearPendingPhoto}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <MotionLoadingOverlay visible={(loading && !summary) || scanningPhoto} />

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
