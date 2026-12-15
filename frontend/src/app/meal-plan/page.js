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
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  PlateUtensilsIcon,
  SwapIcon,
} from "@/components/ui/Icons";
import MealDetailModal from "@/components/MealDetailModal";
import MealPlanSelector from "@/components/MealPlanSelector";
import ConfirmPlanChangeModal from "@/components/ConfirmPlanChangeModal";
import {
  getDailySummary,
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

function buildMealSummary(meal) {
  if (!meal) return "";
  if (meal.description && String(meal.description).trim()) {
    return String(meal.description).trim();
  }
  if (Array.isArray(meal.ingredients) && meal.ingredients.length > 0) {
    return meal.ingredients
      .slice(0, 3)
      .map((ing) => String(ing).split("(")[0].trim())
      .filter(Boolean)
      .join(" · ");
  }
  return "";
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

  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [planSelectorOpen, setPlanSelectorOpen] = useState(false);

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
      const [settings, summary] = await Promise.all([
        getSettings(),
        getDailySummary(dateKey).catch(() => null),
      ]);
      setUserSettings(settings);
      setTodayMeals(Array.isArray(summary?.meals) ? summary.meals : []);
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
        const [settings, summary] = await Promise.all([
          getSettings(),
          getDailySummary(todayStr).catch(() => null),
        ]);
        if (!ignore) {
          setUserSettings(settings);
          setTodayMeals(Array.isArray(summary?.meals) ? summary.meals : []);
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
    if (!requireAccess("Get the FitScan app on Google Play to export meal plans as PDF.")) {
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

  const totalMacroCals =
    planProtein * 4 + planCarbs * 4 + planFat * 9 || 1;
  const planProteinPct = Math.round(((planProtein * 4) / totalMacroCals) * 100);
  const planCarbsPct = Math.round(((planCarbs * 4) / totalMacroCals) * 100);
  const planFatPct = Math.max(0, 100 - planProteinPct - planCarbsPct);

  const mealsList = Array.isArray(selectedPlan?.meals) ? selectedPlan.meals : [];

  return (
    <main className={styles.main}>
      <ScreenHeader
        title="Meal Plan Details"
        subtitle="Daily schedule & recipes"
        rightAction={selectedPlan ? pdfAction : null}
        maxWidth="720px"
      />

      <div className={styles.container}>
        {!hasAccess ? (
          <div className={styles.upgradeBanner}>
            <div className={styles.upgradeBannerText}>
              <p className={styles.upgradeBannerTitle}>CoreControl Pro Required</p>
              <p className={styles.upgradeBannerSub}>
                Subscribe in the FitScan app to customize meal slots, log planned meals, and export PDF plans.
              </p>
            </div>
            <button
              type="button"
              className={styles.upgradeBannerBtn}
              onClick={() =>
                openUpgradeModal(
                  "Download the FitScan app on Google Play to customize meal slots, log meals, or upgrade."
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
            <h2 className={styles.stateTitle}>Failed to Load Meal Plan</h2>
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
        ) : !selectedPlan ? (
          <Card variant="default" padding="lg" className={styles.stateCard}>
            <div className={styles.stateIconWrap}>
              <PlateUtensilsIcon size={24} color="var(--color-primary)" />
            </div>
            <h2 className={styles.stateTitle}>No Active Meal Plan Selected</h2>
            <p className={styles.stateSubtext}>
              Set your target metrics in Profile and choose an AI-generated daily meal
              schedule with cost breakdowns.
            </p>
            <div className={styles.stateActions}>
              <Button
                variant="primary"
                size="md"
                title="Browse Plans"
                onClick={handleOpenPlanSelector}
                fullWidth
              />
              <Link href="/profile" className={styles.profileLinkBtn}>
                Go to Profile &amp; Goals
              </Link>
            </div>
          </Card>
        ) : (
          <>
            {/* Master Meal Plan Overview Card */}
            <section className={styles.masterPlanCard} aria-label="Active Meal Plan Overview">
              <div className={styles.masterHeaderBanner}>
                <span className={styles.masterHeaderBadge}>
                  <span className={styles.masterHeaderBadgeText}>DAILY PLAN</span>
                </span>
                <span className={styles.masterStatusPill}>
                  <span className={styles.activeDot} aria-hidden="true" />
                  <span className={styles.masterStatusText}>Active</span>
                </span>
              </div>

              <h2 className={styles.masterPlanTitle}>
                {selectedPlan.title || selectedPlan.plan_name || "Personalized AI Meal Plan"}
              </h2>
              {selectedPlan.tagline ? (
                <p className={styles.masterPlanTagline}>{selectedPlan.tagline}</p>
              ) : null}

              <div className={styles.masterBadgesRow}>
                <Badge
                  variant="neutral"
                  label={(userSettings?.goal_type || "fat_loss")
                    .replace(/_/g, " ")
                    .toUpperCase()}
                  size="sm"
                />
                <Badge
                  variant="neutral"
                  label={(userSettings?.diet_type || "veg")
                    .replace(/_/g, " ")
                    .toUpperCase()}
                  size="sm"
                />
                {selectedPlan.estimated_cost ? (
                  <Badge
                    variant="neutral"
                    label={selectedPlan.estimated_cost}
                    size="sm"
                  />
                ) : null}
                {userSettings?.can_change_plan === false && !isPro ? (
                  <Badge
                    variant="warning"
                    label={`Change in ${userSettings.hours_until_next_plan_change || 1}h`}
                    size="sm"
                  />
                ) : null}
              </div>

              {/* 4px 3-Segment Macro Ratio Track */}
              <div className={styles.masterMacroTrack} aria-hidden="true">
                <div
                  className={styles.masterBarSeg}
                  style={{
                    width: `${planProteinPct}%`,
                    backgroundColor: "var(--color-protein)",
                  }}
                />
                <div
                  className={styles.masterBarSeg}
                  style={{
                    width: `${planCarbsPct}%`,
                    backgroundColor: "var(--color-carbs)",
                  }}
                />
                <div
                  className={styles.masterBarSeg}
                  style={{
                    width: `${planFatPct}%`,
                    backgroundColor: "var(--color-fat)",
                  }}
                />
              </div>

              {/* 4-Column Macro Stats Grid */}
              <div className={styles.masterMacroStatsGrid}>
                <div className={styles.masterStatItem}>
                  <span className={styles.masterStatVal}>{planCalories}</span>
                  <span className={styles.masterStatLabel}>Calories</span>
                </div>
                <div className={styles.masterStatItem}>
                  <span
                    className={styles.masterStatVal}
                    style={{ color: "var(--color-protein)" }}
                  >
                    {planProtein}g
                  </span>
                  <span className={styles.masterStatLabel}>Protein</span>
                </div>
                <div className={styles.masterStatItem}>
                  <span
                    className={styles.masterStatVal}
                    style={{ color: "var(--color-carbs)" }}
                  >
                    {planCarbs}g
                  </span>
                  <span className={styles.masterStatLabel}>Carbs</span>
                </div>
                <div className={styles.masterStatItem}>
                  <span
                    className={styles.masterStatVal}
                    style={{ color: "var(--color-fat-text)" }}
                  >
                    {planFat}g
                  </span>
                  <span className={styles.masterStatLabel}>Fat</span>
                </div>
              </div>

              <div className={styles.masterActionsRow}>
                <Button
                  variant="secondary"
                  size="sm"
                  title="Switch Plan"
                  onClick={handleOpenPlanSelector}
                  className={styles.masterActionBtn}
                />
                <Button
                  variant="outline"
                  size="sm"
                  title="Browse Plans"
                  onClick={handleOpenPlanSelector}
                  className={styles.masterActionBtn}
                />
              </div>
            </section>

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
                  const logged = isMealLoggedToday(m);
                  const isLoggingThis = loggingMealType === typeLower;
                  const foodSummary = buildMealSummary(m);

                  return (
                    <article
                      key={`${m.meal_type || "meal"}-${idx}`}
                      className={styles.conciseMealCard}
                    >
                      {/* Top Meta Row */}
                      <div className={styles.conciseTopRow}>
                        <span className={styles.mealSlotPill}>
                          <span className={styles.mealSlotPillText}>
                            {m.meal_type || "Meal"}
                          </span>
                        </span>

                        <div className={styles.conciseRightPills}>
                          {logged ? (
                            <span className={styles.loggedPill}>
                              <CheckIcon size={12} color="var(--color-success)" />
                              <span>Logged</span>
                            </span>
                          ) : null}
                          <span className={styles.conciseCalText}>
                            {m.calories} kcal
                          </span>
                        </div>
                      </div>

                      {/* Clickable Body Opening Recipe Modal */}
                      <button
                        type="button"
                        className={styles.cardMainButton}
                        onClick={() => setActiveMeal(m)}
                        aria-label={`${m.meal_type}: ${m.dish_name}, ${m.calories} calories. Open full recipe.`}
                      >
                        <div className={styles.conciseTitleRow}>
                          <h3 className={styles.conciseDishTitle}>{m.dish_name}</h3>
                          {costInfo?.formatted ? (
                            <span className={styles.conciseCostBadge}>
                              {costInfo.formatted}
                            </span>
                          ) : null}
                        </div>

                        {foodSummary ? (
                          <p className={styles.conciseSummaryText}>{foodSummary}</p>
                        ) : null}
                      </button>

                      {/* Glanceable Macro Row & Recipe Button */}
                      <div className={styles.glanceableMacroRow}>
                        <div className={styles.glanceableMacroText}>
                          <span className={styles.macroProtein}>{m.protein}g P</span>
                          <span className={styles.macroSep}>·</span>
                          <span className={styles.macroCarbs}>{m.carbs}g C</span>
                          <span className={styles.macroSep}>·</span>
                          <span className={styles.macroFat}>{m.fat}g F</span>
                        </div>

                        <button
                          type="button"
                          className={styles.recipeOpenBtn}
                          onClick={() => setActiveMeal(m)}
                          aria-label={`View recipe for ${m.dish_name}`}
                        >
                          <span>Recipe</span>
                          <ChevronRightIcon size={14} color="var(--color-primary)" />
                        </button>
                      </div>

                      {/* Compact Action Footer: Swap Slot & 1-Tap Log Meal */}
                      <div className={styles.conciseActionRow}>
                        <button
                          type="button"
                          className={styles.swapAffordanceBtn}
                          disabled={isSwapping || mealsList.length <= 1}
                          onClick={() => {
                            if (
                              !requireAccess(
                                "Upgrade to CoreControl Pro to customize and swap meal slots."
                              )
                            ) {
                              return;
                            }
                            setSwapSourceIndex(idx);
                          }}
                          aria-label={`Swap slot for ${m.dish_name}`}
                        >
                          <SwapIcon size={13} color="var(--color-text-secondary)" />
                          <span>Swap Slot</span>
                        </button>

                        {logged ? (
                          <span className={styles.actionLoggedBox}>
                            <CheckIcon size={13} color="var(--color-success)" />
                            <span>Completed</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className={styles.quickMarkEatenBtn}
                            onClick={() => handleLogMeal(m)}
                            disabled={isLoggingThis}
                            aria-label={`Log ${m.dish_name} to today's diary`}
                          >
                            {isLoggingThis ? (
                              <span
                                className={styles.btnMiniSpinner}
                                aria-hidden="true"
                              />
                            ) : (
                              <span>Log Meal</span>
                            )}
                          </button>
                        )}
                      </div>
                    </article>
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
              <Button
                variant="outline"
                size="md"
                title="Switch Meal Plan"
                onClick={handleOpenPlanSelector}
                fullWidth
              />
            </div>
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
