"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useSubscription } from "@/hooks/useSubscription";
import { ScreenHeader, Card, Button, Badge } from "@/components/ui";
import {
  AlertTriangleIcon,
  ChevronRightIcon,
  CloseIcon,
  PlateUtensilsIcon,
  SwapIcon,
} from "@/components/ui/Icons";
import MealDetailModal from "@/components/MealDetailModal";
import MealPlanSelector from "@/components/MealPlanSelector";
import ConfirmPlanChangeModal from "@/components/ConfirmPlanChangeModal";
import { MotionLoadingOverlay } from "@/components/MotionLoader";
import {
  useMealsMotionScene,
  MotionMasterPlanCard,
  MotionPlannedMealItem,
} from "@/components/MotionMealsElements";
import { getPlannedMealStatus } from "@/lib/plannedMealStatus";
import {
  getDailySummary,
  getLoggedMealSuggestions,
  getSettings,
  logMeal,
  selectMealPlan,
  swapMealPlan,
} from "@/lib/api";
import { estimateMealCost } from "@/lib/mealCostEstimator";
import styles from "./page.module.css";

function formatLocalDateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function subscribeNoop() {
  return () => {};
}

function getClientTodayKey() {
  return formatLocalDateKey(new Date());
}

function parseSelectedPlan(rawSelectedPlan) {
  if (!rawSelectedPlan) return null;
  if (typeof rawSelectedPlan === "object") {
    return Object.keys(rawSelectedPlan).length > 0 ? rawSelectedPlan : null;
  }
  if (typeof rawSelectedPlan === "string") {
    try {
      const parsed = JSON.parse(rawSelectedPlan);
      return parsed && typeof parsed === "object" && Object.keys(parsed).length > 0
        ? parsed
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

export default function MealPlanPage() {
  const router = useRouter();
  const { isAuthenticated, loading: authLoading } = useAuth();
  const { showToast } = useToast();
  const {
    hasAccess,
    isPro,
    refreshSubscription,
    requireAccess,
    openUpgradeModal,
    handleApiError,
  } = useSubscription();

  const todayStr = useSyncExternalStore(subscribeNoop, getClientTodayKey, () => "");

  const [userSettings, setUserSettings] = useState(null);
  const [todayMeals, setTodayMeals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [loggingMealType, setLoggingMealType] = useState(null);
  const [activeMeal, setActiveMeal] = useState(null);
  const [swapSourceIndex, setSwapSourceIndex] = useState(null);
  const [isSwapping, setIsSwapping] = useState(false);
  const [loggedSuggestionsData, setLoggedSuggestionsData] = useState(null);
  const [loggingSuggestionName, setLoggingSuggestionName] = useState(null);
  const [slotFilter, setSlotFilter] = useState(() => {
    const h = new Date().getHours();
    if (h < 11) return "breakfast";
    if (h < 16) return "lunch";
    if (h < 19) return "snack";
    return "dinner";
  });

  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [planSelectorOpen, setPlanSelectorOpen] = useState(false);
  const motionFrame = useMealsMotionScene(1.35);

  const swapDialogRef = useRef(null);
  const swapTitleId = useId();
  const pointerDownOutsideSwapRef = useRef(false);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/welcome");
    }
  }, [authLoading, isAuthenticated, router]);

  const loadData = useCallback(async () => {
    const dateKey = todayStr || formatLocalDateKey(new Date());
    try {
      setLoading(true);
      setLoadError(null);
      const [settings, summary, suggestionsRes] = await Promise.all([
        getSettings(),
        getDailySummary(dateKey).catch(() => null),
        getLoggedMealSuggestions().catch(() => null),
      ]);
      setUserSettings(settings);
      setTodayMeals(Array.isArray(summary?.meals) ? summary.meals : []);
      if (suggestionsRes) {
        setLoggedSuggestionsData(suggestionsRes);
      }
    } catch (err) {
      handleApiError(err);
      setLoadError(
        err?.message ||
          "Unable to connect to server. Please check your internet connection."
      );
    } finally {
      setLoading(false);
    }
  }, [todayStr, handleApiError]);

  useEffect(() => {
    if (!isAuthenticated || !todayStr) return undefined;
    let ignore = false;
    void refreshSubscription();

    async function loadInitial() {
      try {
        const [settings, summary, suggestionsRes] = await Promise.all([
          getSettings(),
          getDailySummary(todayStr).catch(() => null),
          getLoggedMealSuggestions().catch(() => null),
        ]);
        if (!ignore) {
          setUserSettings(settings);
          setTodayMeals(Array.isArray(summary?.meals) ? summary.meals : []);
          if (suggestionsRes) {
            setLoggedSuggestionsData(suggestionsRes);
          }
          setLoadError(null);
        }
      } catch (err) {
        if (!ignore) {
          handleApiError(err);
          setLoadError(
            err?.message ||
              "Unable to connect to server. Please check your internet connection."
          );
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    void loadInitial();
    return () => {
      ignore = true;
    };
  }, [isAuthenticated, todayStr, refreshSubscription, handleApiError]);

  // Native <dialog> lifecycle for Swap Slot modal
  useEffect(() => {
    const dialog = swapDialogRef.current;
    if (!dialog) return;
    if (swapSourceIndex !== null) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore in non-DOM test environments
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [swapSourceIndex]);

  const selectedPlan = useMemo(
    () => parseSelectedPlan(userSettings?.selected_meal_plan),
    [userSettings]
  );

  const loggedMealsSet = useMemo(() => {
    const set = new Set();
    todayMeals.forEach((m) => {
      const typeTrimmed = (m.meal_type || "").toLowerCase().trim();
      if (typeTrimmed) set.add(typeTrimmed);
      const rawTrimmed = (m.raw_input || "").toLowerCase().trim();
      if (rawTrimmed) set.add(rawTrimmed);
    });
    return set;
  }, [todayMeals]);

  const isMealLoggedToday = useCallback(
    (meal) => {
      if (!meal) return false;
      const typeKey = (meal.meal_type || "").toLowerCase().trim();
      const dishKey = (meal.dish_name || "").toLowerCase().trim();
      if (typeKey && loggedMealsSet.has(typeKey)) return true;
      for (const logged of loggedMealsSet) {
        if (logged && dishKey && (dishKey.includes(logged) || logged.includes(dishKey))) {
          return true;
        }
      }
      return false;
    },
    [loggedMealsSet]
  );

  const triggerConfettiReward = async () => {
    try {
      const confetti = (await import("canvas-confetti")).default;
      confetti({
        particleCount: 70,
        spread: 60,
        origin: { y: 0.65 },
        zIndex: 9999,
      });
    } catch {
      // Non-critical visual flourish
    }
  };

  const handleLogMeal = async (meal) => {
    if (!requireAccess("Upgrade to CoreControl Pro to log meals to your diary.")) {
      return false;
    }
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      showToast({
        type: "warning",
        title: "Goal Required",
        message: "Please set your fitness and calorie goal before logging meals.",
      });
      router.push("/profile");
      return false;
    }

    const mealTypeLower = (meal.meal_type || "lunch").toLowerCase();
    const dateKey = todayStr || formatLocalDateKey(new Date());

    try {
      setLoggingMealType(mealTypeLower);
      await logMeal(meal.dish_name, mealTypeLower, dateKey);

      const updatedSummary = await getDailySummary(dateKey).catch(() => null);
      if (updatedSummary && Array.isArray(updatedSummary.meals)) {
        setTodayMeals(updatedSummary.meals);
      }

      triggerConfettiReward();
      showToast({
        type: "success",
        title: "Meal Logged",
        message: `${meal.dish_name} logged to today's diary.`,
        badge: meal.meal_type || "Meal",
        calories: meal.calories,
        macros: {
          protein: meal.protein,
          carbs: meal.carbs,
          fat: meal.fat,
        },
      });

      if (activeMeal) {
        setActiveMeal(null);
      }
      return true;
    } catch (err) {
      if (handleApiError(err, "Your 7-day free trial has ended. Upgrade to log meals.")) {
        return false;
      }
      showToast(err?.message || "Unable to log meal to diary.", "error");
      return false;
    } finally {
      setLoggingMealType(null);
    }
  };

  const handleSwapMeals = async (sourceIdx, targetIdx) => {
    if (!requireAccess("Upgrade to CoreControl Pro to customize and swap meal slots.")) {
      setSwapSourceIndex(null);
      return;
    }
    if (isSwapping || sourceIdx === targetIdx || !selectedPlan?.meals) {
      setSwapSourceIndex(null);
      return;
    }
    if (sourceIdx < 0 || sourceIdx >= selectedPlan.meals.length) return;
    if (targetIdx < 0 || targetIdx >= selectedPlan.meals.length) return;

    const currentMeals = [...selectedPlan.meals];
    const sourceMeal = currentMeals[sourceIdx];
    const targetMeal = currentMeals[targetIdx];
    if (!sourceMeal || !targetMeal) return;

    const updatedMeals = [...currentMeals];
    updatedMeals[sourceIdx] = {
      ...targetMeal,
      meal_type: sourceMeal.meal_type,
    };
    updatedMeals[targetIdx] = {
      ...sourceMeal,
      meal_type: targetMeal.meal_type,
    };

    const updatedPlan = {
      ...selectedPlan,
      meals: updatedMeals,
    };

    const prevSettings = userSettings;
    setUserSettings((prev) => ({
      ...prev,
      selected_meal_plan: updatedPlan,
    }));
    setSwapSourceIndex(null);
    setIsSwapping(true);

    try {
      let res = null;
      try {
        res = await swapMealPlan(
          sourceMeal.meal_type || sourceIdx,
          targetMeal.meal_type || targetIdx,
          updatedPlan
        );
      } catch (swapErr) {
        if (swapErr?.status === 402 || swapErr?.code === "TRIAL_EXPIRED") {
          throw swapErr;
        }
        res = await selectMealPlan(updatedPlan);
      }

      if (res && res.selected_meal_plan) {
        setUserSettings(res);
      }

      showToast({
        type: "success",
        title: "Meals Swapped",
        message: `Swapped ${sourceMeal.dish_name} (${sourceMeal.meal_type}) with ${targetMeal.dish_name} (${targetMeal.meal_type}).`,
      });
    } catch (err) {
      setUserSettings(prevSettings);
      if (handleApiError(err, "Your 7-day free trial has ended. Upgrade to swap meal slots.")) {
        return;
      }
      showToast(err?.message || "Failed to persist swapped meal plan.", "error");
    } finally {
      setIsSwapping(false);
    }
  };

  const handleOpenPlanSelector = () => {
    if (!requireAccess("Upgrade to CoreControl Pro to customize or switch meal plans.")) {
      return;
    }
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      showToast({
        type: "info",
        title: "Profile Metrics Needed",
        message: "Set your height, weight, and goals in Profile before generating meal plans.",
      });
      router.push("/profile");
      return;
    }
    if (selectedPlan && userSettings?.can_change_plan === false && !isPro) {
      const hours = userSettings.hours_until_next_plan_change || 1;
      showToast({
        type: "info",
        title: "Daily Meal Plan Limit",
        message: `Meal plans can be updated once every 24 hours. Next update available in ${hours} hour(s).`,
      });
      return;
    }
    if (selectedPlan) {
      setConfirmModalOpen(true);
    } else {
      setPlanSelectorOpen(true);
    }
  };

  const handleConfirmPlanChange = () => {
    setConfirmModalOpen(false);
    setPlanSelectorOpen(true);
  };

  const handleSelectNewMealPlan = async (chosenPlan) => {
    try {
      const updated = await selectMealPlan(chosenPlan);
      setUserSettings(updated);
      setPlanSelectorOpen(false);
      showToast({
        type: "success",
        title: "Meal Plan Activated",
        message: chosenPlan?.title || "Active meal plan updated.",
      });
    } catch (err) {
      if (handleApiError(err, "Your 7-day free trial has ended. Upgrade to activate a meal plan.")) {
        setPlanSelectorOpen(false);
        return;
      }
      showToast(err?.message || "Failed to activate meal plan.", "error");
      throw err;
    }
  };

  const handleDownloadMealPlan = () => {
    if (!requireAccess("Get the CoreControl app on Google Play to export meal plans as PDF.")) {
      return;
    }
    if (!selectedPlan) {
      showToast("No active meal plan found to export.", "warning");
      return;
    }
    const prevTitle = document.title;
    const safeTitle = String(selectedPlan.title || "Meal_Plan")
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "Meal_Plan";
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    document.title = `CoreControl_${safeTitle}_${dateStr}`;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 300);
  };

  const isOutsideDialog = (e, dialog) => {
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const pdfAction = (
    <button
      type="button"
      className={styles.headerPdfBtn}
      onClick={handleDownloadMealPlan}
      disabled={!selectedPlan}
      aria-label="Export Meal Plan as PDF"
    >
      PDF
    </button>
  );

  if (authLoading || !isAuthenticated || loading) {
    return (
      <main className={styles.main}>
        <ScreenHeader
          title="Meal Plan Details"
          subtitle="Daily schedule & recipes"
          maxWidth="720px"
        />
        <div className={styles.loader}>
          <div className={styles.loaderSpinner} />
          <span>Loading Meal Plan...</span>
        </div>
      </main>
    );
  }

  const planCalories =
    selectedPlan?.daily_calories || userSettings?.calorie_goal || 2000;
  const planProtein =
    selectedPlan?.protein_g || userSettings?.protein_goal || 150;
  const planCarbs = selectedPlan?.carbs_g || userSettings?.carbs_goal || 200;
  const planFat = selectedPlan?.fat_g || userSettings?.fat_goal || 65;

  const mealsList = Array.isArray(selectedPlan?.meals) ? selectedPlan.meals : [];
  const totalLoggedCount = Number(loggedSuggestionsData?.total_logged_meals || 0);
  const allSuggestions = Array.isArray(loggedSuggestionsData?.suggestions)
    ? loggedSuggestionsData.suggestions
    : [];
  const filteredSuggestions =
    slotFilter === "all"
      ? allSuggestions
      : allSuggestions.filter(
          (item) => (item.meal_type || "lunch").toLowerCase() === slotFilter
        );
  const unlockPct = Math.min(100, Math.round((totalLoggedCount / 3) * 100));

  return (
    <main className={styles.main}>
      <ScreenHeader
        title="Meals"
        subtitle="Smart picks from your own food"
        maxWidth="720px"
      />

      <div className={styles.container}>
        {!hasAccess ? (
          <div className={styles.upgradeBanner}>
            <div className={styles.upgradeBannerText}>
              <p className={styles.upgradeBannerTitle}>CoreControl Pro Required</p>
              <p className={styles.upgradeBannerSub}>
                Subscribe in the CoreControl app to customize meal slots, log planned meals, and export PDF plans.
              </p>
            </div>
            <button
              type="button"
              className={styles.upgradeBannerBtn}
              onClick={() =>
                openUpgradeModal(
                  "Download the CoreControl app on Google Play to customize meal slots, log meals, or upgrade."
                )
              }
            >
              Get App
            </button>
          </div>
        ) : null}

        {loadError ? (
          <Card variant="default" padding="lg" className={styles.stateCard}>
            <div className={`${styles.stateIconWrap} ${styles.stateIconError}`}>
              <AlertTriangleIcon size={24} color="var(--color-danger-text)" />
            </div>
            <h2 className={styles.stateTitle}>Failed to Load Meals</h2>
            <p className={styles.stateSubtext}>{loadError}</p>
            <div className={styles.stateActions}>
              <Button
                variant="primary"
                size="md"
                title="Tap to Retry"
                onClick={loadData}
                fullWidth
              />
            </div>
          </Card>
        ) : (
          <>
          <div className={styles.suggestionsWrap}>
            {totalLoggedCount >= 3 && allSuggestions.length > 0 ? (
              <>
                <div className={styles.suggestionsHeader}>
                  <h2 className={styles.suggestionsTitle}>Suggested from Your Meals</h2>
                  <p className={styles.suggestionsSub}>
                    {loggedSuggestionsData.remaining_calories} kcal left ·{" "}
                    {Math.round(loggedSuggestionsData.remaining_protein || 0)}g protein left
                  </p>
                </div>

                <div className={styles.slotFilterRow} role="tablist" aria-label="Filter by meal slot">
                  {["all", "breakfast", "lunch", "snack", "dinner"].map((slot) => {
                    const active = slotFilter === slot;
                    const label =
                      slot === "all"
                        ? "All"
                        : slot.charAt(0).toUpperCase() + slot.slice(1);
                    return (
                      <button
                        key={slot}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={`${styles.slotFilterChip} ${active ? styles.slotFilterChipActive : ""}`}
                        onClick={() => setSlotFilter(slot)}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                {filteredSuggestions.length > 0 ? (
                  <div className={styles.suggestionsList}>
                    {filteredSuggestions.map((item, idx) => {
                      const isLoggingThis = loggingSuggestionName === item.name;
                      return (
                        <Card key={`${item.name}-${idx}`} variant="default" padding="md" className={styles.suggestionCard}>
                          <div className={styles.suggestionRow}>
                            <div className={styles.suggestionInfo}>
                              <span className={styles.suggestionReason}>{item.reason}</span>
                              <h3 className={styles.suggestionName}>{item.name}</h3>
                              <p className={styles.suggestionMacros}>
                                {item.calories} kcal · P: {Math.round(item.protein || 0)}g · C:{" "}
                                {Math.round(item.carbs || 0)}g · F: {Math.round(item.fat || 0)}g
                              </p>
                            </div>
                            <button
                              type="button"
                              className={styles.suggestionLogBtn}
                              disabled={isLoggingThis}
                              onClick={async () => {
                                if (!requireAccess("Upgrade to CoreControl Pro to log meals.")) return;
                                try {
                                  setLoggingSuggestionName(item.name);
                                  await logMeal(item.name, item.meal_type || "lunch", todayStr);
                                  showToast({
                                    type: "success",
                                    title: "Meal Logged",
                                    message: `${item.name} added to today's diary.`,
                                    badge: item.meal_type || "lunch",
                                  });
                                  await loadData();
                                } catch (err) {
                                  if (!handleApiError(err)) {
                                    showToast(err?.message || "Could not log meal.", "error");
                                  }
                                } finally {
                                  setLoggingSuggestionName(null);
                                }
                              }}
                            >
                              {isLoggingThis ? "..." : "+ Log"}
                            </button>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                ) : (
                  <Card variant="default" padding="md" className={styles.stateCard}>
                    <p className={styles.stateSubtext}>
                      No logged {slotFilter} meals yet. Try another slot or log one from Today.
                    </p>
                  </Card>
                )}

                <Link href="/" className={styles.profileLinkBtn}>
                  Log Another Meal
                </Link>
              </>
            ) : (
              <Card variant="default" padding="lg" className={styles.stateCard}>
                <div className={styles.stateIconWrap}>
                  <PlateUtensilsIcon size={24} color="var(--color-primary)" />
                </div>
                <h2 className={styles.stateTitle}>Build Suggestions from Your Meals</h2>
                <p className={styles.stateSubtext}>
                  Log 3 meals and we&apos;ll suggest your go-to dishes matched to your remaining
                  calories &amp; protein.
                </p>
                <div className={styles.unlockProgressWrap}>
                  <div className={styles.unlockProgressTrack}>
                    <div
                      className={styles.unlockProgressFill}
                      style={{ width: `${unlockPct}%` }}
                    />
                  </div>
                  <span className={styles.unlockProgressLabel}>
                    {Math.min(totalLoggedCount, 3)}/3 meals logged
                  </span>
                </div>
                <div className={styles.stateActions}>
                  <Link href="/" className={styles.profileLinkBtn}>
                    Log Your First Meal
                  </Link>
                </div>
              </Card>
            )}
          </div>

          {null}
          {selectedPlan && false ? (
          <>
            {/* Master Meal Plan Overview Card */}
            <MotionMasterPlanCard
              title={selectedPlan.title || selectedPlan.plan_name || "Personalized AI Meal Plan"}
              goalType={userSettings?.goal_type || "fat_loss"}
              dietType={userSettings?.diet_type || "veg"}
              estimatedCost={selectedPlan.estimated_cost}
              hoursUntilNextChange={
                userSettings?.can_change_plan === false && !isPro
                  ? userSettings.hours_until_next_plan_change || 1
                  : null
              }
              calories={planCalories}
              protein={planProtein}
              carbs={planCarbs}
              fat={planFat}
              frame={motionFrame}
            />

            {/* Daily Schedule Section Header */}
            <div className={styles.sectionHeaderRow}>
              <div>
                <h2 className={styles.sectionTitle}>Daily Schedule</h2>
                <p className={styles.sectionSub}>
                  Tap any meal for recipe &amp; ingredients
                </p>
              </div>
              <Badge
                variant="neutral"
                label={`${mealsList.length} Meals`}
                size="sm"
              />
            </div>

            {/* Daily Schedule Meal Cards */}
            {mealsList.length > 0 ? (
              <div className={styles.mealsList}>
                {mealsList.map((m, idx) => {
                  const typeLower = (m.meal_type || "lunch").toLowerCase();
                  const costInfo = estimateMealCost(m, selectedPlan, userSettings);
                  const mealStatusInfo = getPlannedMealStatus(m, todayMeals);
                  const isLoggingThis = loggingMealType === typeLower;

                  return (
                    <MotionPlannedMealItem
                      key={`${m.meal_type || "meal"}-${idx}`}
                      index={idx}
                      mealType={m.meal_type || "Meal"}
                      dishName={m.dish_name}
                      calories={m.calories}
                      protein={m.protein}
                      carbs={m.carbs}
                      fat={m.fat}
                      costFormatted={costInfo?.formatted}
                      logged={mealStatusInfo.status !== "unlogged"}
                      mealStatus={mealStatusInfo.status}
                      substitutionSummary={mealStatusInfo.summaryLabel}
                      loading={isLoggingThis}
                      swapDisabled={isSwapping || mealsList.length <= 1}
                      frame={motionFrame}
                      onPressCard={() => setActiveMeal(m)}
                      onPressSwap={() => {
                        if (
                          !requireAccess(
                            "Upgrade to CoreControl Pro to customize and swap meal slots."
                          )
                        ) {
                          return;
                        }
                        setSwapSourceIndex(idx);
                      }}
                      onPressLog={() => handleLogMeal(m)}
                    />
                  );
                })}
              </div>
            ) : (
              <Card variant="default" padding="md">
                <p className={styles.stateSubtext}>
                  No meal items listed in this plan.
                </p>
              </Card>
            )}

            {/* Bottom Actions */}
            <div className={styles.bottomActions}>
              <Button
                variant="secondary"
                size="md"
                title="Export Meal Plan (PDF)"
                onClick={handleDownloadMealPlan}
                fullWidth
              />
            </div>
          </>
          ) : null}
          </>
        )}
      </div>

      {/* Shared Meal Detail Modal */}
      <MealDetailModal
        visible={Boolean(activeMeal)}
        meal={activeMeal}
        selectedPlan={selectedPlan}
        userSettings={userSettings}
        isAlreadyLogged={isMealLoggedToday(activeMeal)}
        isLogging={
          loggingMealType === (activeMeal?.meal_type || "").toLowerCase()
        }
        isToday={true}
        onLogMeal={handleLogMeal}
        onClose={() => setActiveMeal(null)}
      />

      {/* Confirm Plan Change Modal */}
      <ConfirmPlanChangeModal
        isOpen={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        onConfirm={handleConfirmPlanChange}
        currentPlan={selectedPlan}
      />

      <MotionLoadingOverlay visible={loading && !selectedPlan} />

      {/* AI Meal Plan Selector Modal */}
      {planSelectorOpen ? (
        <MealPlanSelector
          isOpen={planSelectorOpen}
          userGoals={userSettings}
          onSelectPlan={handleSelectNewMealPlan}
          onClose={() => setPlanSelectorOpen(false)}
        />
      ) : null}

      {/* Warm Botanical Linen Swap Slot <dialog> */}
      <dialog
        ref={swapDialogRef}
        className={styles.swapDialog}
        aria-labelledby={swapTitleId}
        onCancel={(e) => {
          if (isSwapping) {
            e.preventDefault();
            return;
          }
          setSwapSourceIndex(null);
        }}
        onPointerDown={(e) => {
          const dialog = swapDialogRef.current;
          pointerDownOutsideSwapRef.current = Boolean(
            dialog && isOutsideDialog(e, dialog)
          );
        }}
        onPointerUp={(e) => {
          const dialog = swapDialogRef.current;
          if (
            !isSwapping &&
            pointerDownOutsideSwapRef.current &&
            dialog &&
            isOutsideDialog(e, dialog)
          ) {
            setSwapSourceIndex(null);
          }
          pointerDownOutsideSwapRef.current = false;
        }}
      >
        {swapSourceIndex !== null && selectedPlan ? (
          <div className={styles.swapModalCard}>
            <div className={styles.swapModalHeader}>
              <div className={styles.swapModalTitleWrap}>
                <div className={styles.swapModalTitleRow}>
                  <SwapIcon size={16} color="var(--color-primary)" />
                  <h2 id={swapTitleId} className={styles.swapModalTitle}>
                    Swap Meal Slot
                  </h2>
                </div>
                <p className={styles.swapModalSub}>
                  Move {mealsList[swapSourceIndex]?.dish_name} to:
                </p>
              </div>
              <button
                type="button"
                className={styles.swapModalCloseBtn}
                onClick={() => setSwapSourceIndex(null)}
                disabled={isSwapping}
                aria-label="Close swap modal"
                autoFocus
              >
                <CloseIcon size={15} color="var(--color-text-secondary)" />
              </button>
            </div>

            <div className={styles.swapSlotsList}>
              {mealsList.map((targetMeal, targetIdx) => {
                const isCurrent = targetIdx === swapSourceIndex;
                const slotNum = `0${targetIdx + 1}`.slice(-2);

                return (
                  <button
                    key={`${targetMeal.meal_type || "slot"}-${targetIdx}`}
                    type="button"
                    className={`${styles.swapSlotItem} ${
                      isCurrent ? styles.swapSlotItemCurrent : ""
                    }`}
                    disabled={isCurrent || isSwapping}
                    onClick={() => handleSwapMeals(swapSourceIndex, targetIdx)}
                    aria-label={`Swap with ${targetMeal.meal_type}: ${targetMeal.dish_name}`}
                  >
                    <div className={styles.swapSlotLeft}>
                      <span className={styles.swapSlotBadge}>{slotNum}</span>
                      <div className={styles.swapSlotInfo}>
                        <div className={styles.swapSlotTypeRow}>
                          <span className={styles.swapSlotType}>
                            {targetMeal.meal_type}
                          </span>
                          {isCurrent ? (
                            <span className={styles.currentSlotBadge}>
                              Current Slot
                            </span>
                          ) : null}
                        </div>
                        <div className={styles.swapSlotDish}>
                          {targetMeal.dish_name}
                        </div>
                      </div>
                    </div>

                    <div className={styles.swapSlotRight}>
                      <span className={styles.swapSlotCals}>
                        {targetMeal.calories} kcal
                      </span>
                      {!isCurrent ? (
                        <span className={styles.swapActionHint}>
                          <span>Swap</span>
                          <SwapIcon size={11} color="var(--color-primary)" />
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </dialog>
    </main>
  );
}
