"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Card } from "@/components/ui";
import {
  SunriseIcon,
  SunIcon,
  MoonIcon,
  CoffeeIcon,
  UtensilsIcon,
  TagIcon,
  CheckIcon,
  CloseIcon,
  LightbulbIcon,
  SwapIcon,
  ShareIcon,
} from "@/components/ui/Icons";
import { estimateMealCost, parseDailyBudget } from "@/lib/mealCostEstimator";
import { logMeal } from "@/lib/api";
import { useSubscription } from "@/hooks/useSubscription";
import { useToast } from "@/context/ToastContext";
import styles from "./MealDetailModal.module.css";

function getMealTypeIcon(type, size = 14) {
  const t = (type || "").toLowerCase();
  if (t.includes("breakfast")) return <SunriseIcon size={size} color="var(--color-primary)" />;
  if (t.includes("lunch")) return <SunIcon size={size} color="var(--color-primary)" />;
  if (t.includes("snack")) return <CoffeeIcon size={size} color="var(--color-primary)" />;
  if (t.includes("dinner")) return <MoonIcon size={size} color="var(--color-hydration-sky)" />;
  return <UtensilsIcon size={size} color="var(--color-primary)" />;
}

function MealDetailContent({
  meal,
  selectedPlan,
  userSettings,
  dailyBudget,
  goalCalories,
  isAlreadyLogged,
  isLogged,
  isLogging,
  isToday,
  onClose,
  onMealLogged,
  onLogMeal,
}) {
  const { requireAccess, handleApiError } = useSubscription();
  const { showToast } = useToast();
  const [checkedIngredients, setCheckedIngredients] = useState({});
  const [isLoggingLocal, setIsLoggingLocal] = useState(false);
  const [hasLoggedLocal, setHasLoggedLocal] = useState(
    Boolean(isAlreadyLogged || isLogged)
  );

  const effectiveSettings = useMemo(() => {
    const base = userSettings ? { ...userSettings } : {};
    if (dailyBudget && !base.budget_tier) {
      base.budget_tier = dailyBudget;
    }
    if (goalCalories && !base.calorie_goal) {
      base.calorie_goal = goalCalories;
    }
    return base;
  }, [userSettings, dailyBudget, goalCalories]);

  const costInfo = useMemo(
    () => estimateMealCost(meal, selectedPlan, effectiveSettings),
    [meal, selectedPlan, effectiveSettings]
  );

  const budgetContext = useMemo(
    () =>
      parseDailyBudget(
        selectedPlan?.estimated_cost,
        effectiveSettings?.budget_tier,
        effectiveSettings?.currency
      ),
    [selectedPlan, effectiveSettings]
  );

  const ingredients = useMemo(
    () => (Array.isArray(meal?.ingredients) ? meal.ingredients : []),
    [meal]
  );

  const prepSteps = useMemo(() => {
    if (!meal) return [];
    if (Array.isArray(meal.instructions) && meal.instructions.length > 0) {
      return meal.instructions;
    }
    if (meal.recipe_summary) {
      return meal.recipe_summary.split(/\.\s+/).filter((s) => s.trim().length > 0);
    }
    if (meal.description) {
      return meal.description.split(/\.\s+/).filter((s) => s.trim().length > 0);
    }
    return [
      `Prepare ${meal.dish_name || "meal"} with listed measured ingredients.`,
      "Cook lightly using at most 1 teaspoon oil/ghee.",
      "Serve warm and enjoy your macro-balanced meal.",
    ];
  }, [meal]);

  const recipeVariations = useMemo(() => {
    if (!meal) return [];
    const list = [];
    const dish = (meal.dish_name || "").toLowerCase();
    const ings = ingredients.join(" ").toLowerCase();

    if (dish.includes("paneer") || ings.includes("paneer")) {
      list.push({
        title: "Tofu Lean Swap",
        desc: "Swap paneer with 100g firm tofu for the same protein with 40% less saturated fat.",
      });
    }
    if (dish.includes("egg") || ings.includes("egg")) {
      list.push({
        title: "Vegetarian Moong Swap",
        desc: "Swap eggs with 100g sprouted moong or paneer bhurji for equal protein density.",
      });
    }
    if (dish.includes("chicken") || ings.includes("chicken")) {
      list.push({
        title: "Plant Protein Alternative",
        desc: "Swap chicken breast with 45g soya chunks boiled in light spices (+23g protein).",
      });
    }
    if (dish.includes("rice") || ings.includes("rice")) {
      list.push({
        title: "Calorie Deficit Cut",
        desc: "Swap white or brown rice with 1 cup cauliflower rice to reduce ~140 kcal of carbs.",
      });
    }
    if (dish.includes("roti") || ings.includes("roti") || dish.includes("toast")) {
      list.push({
        title: "High-Fiber Swap",
        desc: "Use 100% whole grain multi-millet roti or 100% rye sourdough for sustained energy.",
      });
    }
    list.push({
      title: "Macro Booster Tip",
      desc: "Add 1 scoop unflavored whey or 100g Greek yogurt to boost protein by +15-20g.",
    });

    return list.slice(0, 3);
  }, [meal, ingredients]);

  const mealTypeStr = meal.meal_type || "Lunch";
  const isLoggedToday = hasLoggedLocal || isAlreadyLogged || isLogged;
  const isCurrentlyLogging = isLogging || isLoggingLocal;

  const pCal = (meal.protein || 0) * 4;
  const cCal = (meal.carbs || 0) * 4;
  const fCal = (meal.fat || 0) * 9;
  const totalMacroCal = pCal + cCal + fCal || meal.calories || 1;
  const pPercent = Math.round((pCal / totalMacroCal) * 100);
  const cPercent = Math.round((cCal / totalMacroCal) * 100);
  const fPercent = Math.max(0, 100 - pPercent - cPercent);

  const checkedCount = Object.values(checkedIngredients).filter(Boolean).length;
  const allIngredientsChecked =
    ingredients.length > 0 && checkedCount === ingredients.length;

  const toggleIngredient = (idx) => {
    setCheckedIngredients((prev) => ({
      ...prev,
      [idx]: !prev[idx],
    }));
  };

  const handleToggleAllIngredients = () => {
    if (allIngredientsChecked) {
      setCheckedIngredients({});
    } else {
      const allTrue = {};
      ingredients.forEach((_, idx) => {
        allTrue[idx] = true;
      });
      setCheckedIngredients(allTrue);
    }
  };

  const handleLogMealAction = async () => {
    if (isLoggedToday || isCurrentlyLogging || !isToday) return;

    if (!onLogMeal && !requireAccess("Upgrade to CoreControl Pro to log meals to your diary.")) {
      return;
    }

    try {
      setIsLoggingLocal(true);
      if (onLogMeal) {
        const loggedOk = await onLogMeal(meal);
        if (loggedOk === false) {
          return;
        }
      } else {
        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
          2,
          "0"
        )}-${String(now.getDate()).padStart(2, "0")}`;
        const rawInput = meal.dish_name;
        const type = (meal.meal_type || "lunch").toLowerCase();
        const loggedRes = await logMeal(rawInput, type, todayStr);
        if (loggedRes === false || loggedRes?.error) {
          return;
        }
        showToast({
          type: "success",
          title: "Meal Logged",
          message: `${meal.dish_name} added to today's diary.`,
          badge: mealTypeStr,
          calories: meal.calories,
          macros: {
            protein: meal.protein,
            carbs: meal.carbs,
            fat: meal.fat,
          },
        });
      }
      setHasLoggedLocal(true);
      onMealLogged?.(meal);
    } catch (err) {
      if (handleApiError(err, "Your 7-day free trial has ended. Upgrade to log meals.")) {
        return;
      }
      showToast(err?.message || "Unable to log meal to today.", "error");
    } finally {
      setIsLoggingLocal(false);
    }
  };

  const handleShareMeal = async () => {
    let text = "CORECONTROL MEAL RECIPE\n";
    text += `[${mealTypeStr.toUpperCase()}] ${meal.dish_name}\n`;
    text += `Estimated Cost: ${costInfo.formatted} / serving (${costInfo.percentage}% of daily budget)\n`;
    text += `Target Macros: ${meal.calories} kcal | ${meal.protein}g Protein | ${meal.carbs}g Carbs | ${meal.fat}g Fat\n\n`;

    if (ingredients.length > 0) {
      text += "Ingredients:\n";
      ingredients.forEach((ing) => {
        text += ` - ${ing}\n`;
      });
      text += "\n";
    }

    text += "Preparation:\n";
    prepSteps.forEach((st, i) => {
      text += ` ${i + 1}. ${st}\n`;
    });

    text += "\nShared via CoreControl · AI Nutrition Coach\n";

    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({
          title: `${meal.dish_name} - CoreControl Recipe`,
          text,
        });
        return;
      }
    } catch {
      // Fall back to clipboard if share cancelled or unsupported
    }

    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showToast({
          type: "success",
          title: "Recipe Copied",
          message: "Recipe copied to clipboard.",
        });
      }
    } catch {
      showToast("Unable to copy recipe right now.", "error");
    }
  };

  return (
    <div className={styles.sheetCard}>
      <header className={styles.headerRow}>
        <div className={styles.headerLeft}>
          <div className={styles.badgeCluster}>
            <Badge
              variant="primary"
              icon={getMealTypeIcon(mealTypeStr)}
              label={mealTypeStr}
              size="md"
            />
            <Badge
              variant="warning"
              icon={<TagIcon size={12} color="var(--color-primary)" />}
              label={`${costInfo.formatted} / meal`}
              size="md"
            />
          </div>
          <h2 id="meal-detail-title" className={styles.dishTitle}>
            {meal.dish_name}
          </h2>
        </div>

        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="Close meal detail"
          autoFocus
        >
          <CloseIcon size={18} color="var(--color-text-secondary)" />
        </button>
      </header>

      <div className={styles.scrollArea}>
        {/* 1. Estimated Cost Breakdown */}
        <Card variant="elevated" padding="md" className={styles.sectionCard}>
          <div className={styles.costHeaderRow}>
            <div>
              <span className={styles.costCardSub}>ESTIMATED COST PER SERVING</span>
              <div className={styles.costMainRow}>
                <span className={styles.costMainVal}>{costInfo.formatted}</span>
                <span className={styles.costPerUnit}> / serving</span>
              </div>
            </div>
            <Badge
              variant="neutral"
              label={`${costInfo.percentage}% of Daily`}
              size="sm"
            />
          </div>

          <div className={styles.budgetBarContainer}>
            <div
              className={styles.budgetBarFill}
              style={{ width: `${Math.min(costInfo.percentage, 100)}%` }}
            />
          </div>

          <div className={styles.budgetContextRow}>
            <span className={styles.budgetContextText}>
              Daily Budget: {costInfo.currency}
              {costInfo.dailyBudget}/day
            </span>
            <span className={styles.budgetTierNote}>{budgetContext.tierLabel}</span>
          </div>

          <p className={styles.costFootnote}>
            Estimated using local grocery prices and portion caloric share. Cost may vary by
            brand and market.
          </p>
        </Card>

        {/* 2. Nutrition Breakdown */}
        <Card variant="default" padding="md" className={styles.sectionCard}>
          <div className={styles.macroCardHeader}>
            <span className={styles.sectionLabel}>NUTRITION BREAKDOWN</span>
            <span className={styles.totalCalsBadge}>{meal.calories} kcal</span>
          </div>

          <div className={styles.macroBarTrack} aria-hidden="true">
            <div
              className={styles.macroBarSegment}
              style={{ width: `${pPercent}%`, backgroundColor: "var(--color-protein)" }}
            />
            <div
              className={styles.macroBarSegment}
              style={{ width: `${cPercent}%`, backgroundColor: "var(--color-carbs)" }}
            />
            <div
              className={styles.macroBarSegment}
              style={{ width: `${fPercent}%`, backgroundColor: "var(--color-fat)" }}
            />
          </div>

          <div className={styles.macroGridRow}>
            <div className={styles.macroStatCard}>
              <span
                className={styles.macroDotIndicator}
                style={{ backgroundColor: "var(--color-protein)" }}
              />
              <span className={styles.macroStatLabel}>PROTEIN</span>
              <span
                className={styles.macroStatVal}
                style={{ color: "var(--color-protein)" }}
              >
                {meal.protein}g
              </span>
              <span className={styles.macroStatSub}>
                {pPercent}% · {pCal} kcal
              </span>
            </div>

            <div className={styles.macroStatCard}>
              <span
                className={styles.macroDotIndicator}
                style={{ backgroundColor: "var(--color-carbs)" }}
              />
              <span className={styles.macroStatLabel}>CARBS</span>
              <span className={styles.macroStatVal} style={{ color: "var(--color-carbs)" }}>
                {meal.carbs}g
              </span>
              <span className={styles.macroStatSub}>
                {cPercent}% · {cCal} kcal
              </span>
            </div>

            <div className={styles.macroStatCard}>
              <span
                className={styles.macroDotIndicator}
                style={{ backgroundColor: "var(--color-fat)" }}
              />
              <span className={styles.macroStatLabel}>FAT</span>
              <span
                className={styles.macroStatVal}
                style={{ color: "var(--color-fat-text)" }}
              >
                {meal.fat}g
              </span>
              <span className={styles.macroStatSub}>
                {fPercent}% · {fCal} kcal
              </span>
            </div>
          </div>
        </Card>

        {/* 3. Ingredients Checklist */}
        <Card variant="default" padding="md" className={styles.sectionCard}>
          <div className={styles.ingredientsHeaderRow}>
            <div>
              <span className={styles.sectionLabel}>INGREDIENTS CHECKLIST</span>
              <span className={styles.checklistProgressText}>
                {checkedCount} of {ingredients.length} items ready
              </span>
            </div>

            {ingredients.length > 0 ? (
              <button
                type="button"
                className={styles.toggleAllBtn}
                onClick={handleToggleAllIngredients}
              >
                {allIngredientsChecked ? "Clear All" : "Select All"}
              </button>
            ) : null}
          </div>

          {ingredients.length > 0 ? (
            <div className={styles.ingredientList}>
              {ingredients.map((ing, idx) => {
                const isChecked = Boolean(checkedIngredients[idx]);
                return (
                  <button
                    key={idx}
                    type="button"
                    role="checkbox"
                    aria-checked={isChecked}
                    className={`${styles.ingredientRow} ${
                      isChecked ? styles.ingredientRowChecked : ""
                    }`}
                    onClick={() => toggleIngredient(idx)}
                  >
                    <span
                      className={`${styles.checkboxBox} ${
                        isChecked ? styles.checkboxBoxChecked : ""
                      }`}
                    >
                      {isChecked ? <CheckIcon size={12} color="#FFFFFF" /> : null}
                    </span>
                    <span
                      className={`${styles.ingredientText} ${
                        isChecked ? styles.ingredientTextChecked : ""
                      }`}
                    >
                      {ing}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className={styles.emptyNote}>
              {meal.description || "Standard ingredients as described in recipe."}
            </p>
          )}

          {allIngredientsChecked ? (
            <div className={styles.allReadyPill}>
              <CheckIcon size={14} color="var(--color-success)" />
              <span className={styles.allReadyText}>
                All ingredients checked &amp; ready to cook!
              </span>
            </div>
          ) : null}
        </Card>

        {/* 4. Preparation Instructions */}
        <Card variant="default" padding="md" className={styles.sectionCard}>
          <span className={styles.sectionLabel}>PREPARATION INSTRUCTIONS</span>

          <div className={styles.prepStepsList}>
            {prepSteps.map((step, idx) => (
              <div key={idx} className={styles.prepStepRow}>
                <span className={styles.stepNumberBadge}>{idx + 1}</span>
                <p className={styles.prepStepText}>{step.trim()}</p>
              </div>
            ))}
          </div>

          <div className={styles.cookingTipBox}>
            <LightbulbIcon size={18} color="var(--color-primary)" />
            <div>
              <span className={styles.cookingTipTitle}>Low-Oil Cooking Tip</span>
              <p className={styles.cookingTipBody}>
                Cap added cooking oil/ghee to 1 tsp (5g) for light tempering. Healthy fats
                come naturally from whole ingredients.
              </p>
            </div>
          </div>
        </Card>

        {/* 5. Recipe Variations & Swaps */}
        <Card variant="default" padding="md" className={styles.sectionCard}>
          <span className={styles.sectionLabel}>RECIPE VARIATIONS &amp; SWAPS</span>

          <div className={styles.variationsList}>
            {recipeVariations.map((v, idx) => (
              <div key={idx} className={styles.variationRow}>
                <span className={styles.variationIconBox}>
                  <SwapIcon size={14} color="var(--color-hydration-sky)" />
                </span>
                <div>
                  <span className={styles.variationTitle}>{v.title}</span>
                  <p className={styles.variationDesc}>{v.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <footer className={styles.footerContainer}>
        <div className={styles.footerActionsRow}>
          <Button
            variant={isLoggedToday ? "secondary" : "primary"}
            size="lg"
            title={
              isLoggedToday
                ? "Logged to Today"
                : isToday
                  ? "Mark as Eaten / Log to Today"
                  : "Available for Today's Diary"
            }
            icon={
              isLoggedToday ? (
                <CheckIcon size={16} color="var(--color-success)" />
              ) : (
                <UtensilsIcon size={16} color="#FFFFFF" />
              )
            }
            onClick={handleLogMealAction}
            disabled={!isToday || isLoggedToday || isCurrentlyLogging}
            loading={isCurrentlyLogging}
            className={styles.logFooterBtn}
          />

          <button
            type="button"
            className={styles.shareIconBtn}
            onClick={handleShareMeal}
            aria-label="Share recipe details"
            title="Share recipe"
          >
            <ShareIcon size={18} color="var(--color-text-primary)" />
          </button>
        </div>
      </footer>
    </div>
  );
}

export default function MealDetailModal({
  visible,
  isOpen,
  meal,
  selectedPlan,
  userSettings,
  dailyBudget,
  goalCalories,
  isAlreadyLogged = false,
  isLogged = false,
  isLogging = false,
  isToday = true,
  onClose,
  onMealLogged,
  onLogMeal,
}) {
  const dialogRef = useRef(null);
  const pressedOutsideRef = useRef(false);
  const open = Boolean((visible ?? isOpen) && meal);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore if already open
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handlePointerDown = (e) => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    pressedOutsideRef.current =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
  };

  const handlePointerUp = (e) => {
    const dialog = dialogRef.current;
    if (!dialog || !pressedOutsideRef.current) return;
    const rect = dialog.getBoundingClientRect();
    const releasedOutside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    pressedOutsideRef.current = false;
    if (releasedOutside) {
      onClose?.();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="meal-detail-title"
      closedby="any"
      onCancel={(e) => {
        e.preventDefault();
        onClose?.();
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      {open && meal ? (
        <MealDetailContent
          key={`${meal.meal_type || "meal"}-${meal.dish_name || "dish"}`}
          meal={meal}
          selectedPlan={selectedPlan}
          userSettings={userSettings}
          dailyBudget={dailyBudget}
          goalCalories={goalCalories}
          isAlreadyLogged={isAlreadyLogged}
          isLogged={isLogged}
          isLogging={isLogging}
          isToday={isToday}
          onClose={onClose}
          onMealLogged={onMealLogged}
          onLogMeal={onLogMeal}
        />
      ) : null}
    </dialog>
  );
}
