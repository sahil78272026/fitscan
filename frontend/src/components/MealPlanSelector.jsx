"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getSuggestedMealPlans, selectMealPlan } from "@/lib/api";
import { useSubscription } from "@/hooks/useSubscription";
import { useToast } from "@/context/ToastContext";
import {
  AlertTriangleIcon,
  CheckIcon,
  ChevronLeftIcon,
  CloseIcon,
  SparkleIcon,
} from "@/components/ui/Icons";
import styles from "./MealPlanSelector.module.css";

const AI_STEPS = [
  {
    step: "01",
    title: "Analyzing Nutrition Targets",
    detail: "Reading daily calories, protein split, and fitness goal...",
  },
  {
    step: "02",
    title: "Filtering Dietary Preferences",
    detail: "Matching cuisine styles, dietary restrictions, and budget tier...",
  },
  {
    step: "03",
    title: "Balancing Daily Meals",
    detail: "Designing optimal portions for breakfast, lunch, and dinner...",
  },
  {
    step: "04",
    title: "Estimating Costs & Macros",
    detail: "Auditing ingredient pricing and macronutrient distribution...",
  },
  {
    step: "05",
    title: "Finalizing 3 Custom Plans",
    detail: "Polishing dish descriptions and recipes for your review...",
  },
];

function MealPlanSelectorBody({
  initialPlans,
  onSelectPlan,
  onPlanSelected,
  onBackToWizard,
  onClose,
  titleId,
  selectingId,
  setSelectingId,
}) {
  const { subResolved, requireAccess, handleApiError } = useSubscription();
  const { showToast } = useToast();

  const initialPlanList = Array.isArray(initialPlans?.plans)
    ? initialPlans.plans
    : [];

  const [fetchedPlans, setFetchedPlans] = useState([]);
  const [fetching, setFetching] = useState(() => initialPlanList.length === 0);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [activeStepIndex, setActiveStepIndex] = useState(0);

  const hasAttemptedFetchRef = useRef(false);

  const plans = fetchedPlans.length > 0 ? fetchedPlans : initialPlanList;
  const isLoading = fetching && plans.length === 0 && !error;

  const loadMealPlans = useCallback(async () => {
    if (
      subResolved &&
      !requireAccess("Upgrade to CoreControl Pro to generate AI meal plans.")
    ) {
      setError("CoreControl Pro is required to generate AI meal plans.");
      setFetching(false);
      return;
    }

    hasAttemptedFetchRef.current = true;
    setActiveStepIndex(0);
    setFetching(true);
    setError(null);
    try {
      const data = await getSuggestedMealPlans();
      setFetchedPlans(Array.isArray(data?.plans) ? data.plans : []);
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to generate AI meal plans."
        )
      ) {
        setError(
          "Your 7-day free trial has ended. Upgrade to generate AI meal plans."
        );
        return;
      }
      setError(
        err?.message || "Failed to generate AI meal plans. Please try again."
      );
    } finally {
      setFetching(false);
    }
  }, [subResolved, requireAccess, handleApiError]);

  useEffect(() => {
    if (initialPlanList.length > 0 || hasAttemptedFetchRef.current) {
      return;
    }
    let ignore = false;
    hasAttemptedFetchRef.current = true;

    const run = async () => {
      if (
        subResolved &&
        !requireAccess("Upgrade to CoreControl Pro to generate AI meal plans.")
      ) {
        if (!ignore) {
          setError("CoreControl Pro is required to generate AI meal plans.");
          setFetching(false);
        }
        return;
      }

      try {
        const data = await getSuggestedMealPlans();
        if (!ignore) {
          setFetchedPlans(Array.isArray(data?.plans) ? data.plans : []);
        }
      } catch (err) {
        if (!ignore) {
          if (
            handleApiError(
              err,
              "Your 7-day free trial has ended. Upgrade to generate AI meal plans."
            )
          ) {
            setError(
              "Your 7-day free trial has ended. Upgrade to generate AI meal plans."
            );
          } else {
            setError(
              err?.message ||
                "Failed to generate AI meal plans. Please try again."
            );
          }
        }
      } finally {
        if (!ignore) {
          setFetching(false);
        }
      }
    };

    run();
    return () => {
      ignore = true;
    };
  }, [initialPlanList.length, subResolved, requireAccess, handleApiError]);

  useEffect(() => {
    if (!isLoading) return;
    const interval = setInterval(() => {
      setActiveStepIndex((prev) =>
        prev < AI_STEPS.length - 1 ? prev + 1 : prev
      );
    }, 3600);

    return () => {
      clearInterval(interval);
    };
  }, [isLoading]);

  const handleChoosePlan = async (plan, idx) => {
    if (
      subResolved &&
      !requireAccess("Upgrade to CoreControl Pro to activate a meal plan.")
    ) {
      return;
    }

    const planKey = plan.plan_id || plan.title || plan.plan_name || idx;
    const planTitle =
      plan.title || plan.plan_name || plan.name || `Meal Plan #${idx + 1}`;
    setSelectingId(planKey);
    setActionError(null);
    try {
      if (onSelectPlan) {
        await onSelectPlan(plan);
      } else if (onPlanSelected) {
        const updated = await selectMealPlan(plan);
        showToast({
          type: "success",
          title: "Meal Plan Activated",
          message: `Activated: ${planTitle}`,
        });
        await onPlanSelected(updated);
      }
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to activate a meal plan."
        )
      ) {
        return;
      }
      setActionError(err?.message || "Failed to activate meal plan.");
    } finally {
      setSelectingId(null);
    }
  };

  const progressPercent = Math.min(
    95,
    Math.round(((activeStepIndex + 1) / AI_STEPS.length) * 100)
  );

  return (
    <div className={styles.selectorShell}>
      <div className={styles.modalHeader}>
        <h1 id={titleId} className={styles.headerTitle}>
          AI Meal Plan Generator
        </h1>
        <div className={styles.headerActions}>
          {onBackToWizard && !isLoading ? (
            <button
              type="button"
              className={styles.editTargetsBtn}
              onClick={onBackToWizard}
              disabled={Boolean(selectingId)}
            >
              Edit Targets
            </button>
          ) : null}
          {onClose ? (
            <button
              type="button"
              className={styles.closeBtn}
              onClick={onClose}
              disabled={Boolean(selectingId)}
              aria-label="Close meal plan generator"
            >
              <CloseIcon size={16} />
            </button>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <div className={styles.loadingScroll}>
          <div className={styles.loadingInner}>
            <div className={styles.glowIconWrapper}>
              <div className={styles.glowPulse} aria-hidden="true" />
              <SparkleIcon size={24} color="var(--color-primary)" />
            </div>

            <h2 className={styles.loadingTitle}>Crafting Your Meal Plans</h2>
            <p className={styles.loadingSubtitle}>
              Evaluating your target macros, preferences, and local ingredient
              costs.
            </p>

            <div className={styles.progressContainer}>
              <div className={styles.progressHeaderRow}>
                <span className={styles.progressStepLbl}>
                  Step {activeStepIndex + 1} of {AI_STEPS.length}
                </span>
                <span className={styles.progressPercentLbl}>
                  {progressPercent}%
                </span>
              </div>
              <div
                className={styles.progressBarTrack}
                role="progressbar"
                aria-valuenow={progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={styles.progressBarFill}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            <div className={styles.stepsList}>
              {AI_STEPS.map((step, idx) => {
                const isCompleted = idx < activeStepIndex;
                const isCurrent = idx === activeStepIndex;

                return (
                  <div
                    key={step.title}
                    className={`${styles.stepItem} ${
                      isCompleted ? styles.stepItemCompleted : ""
                    } ${isCurrent ? styles.stepItemActive : ""}`}
                  >
                    <div className={styles.stepStatusIcon}>
                      {isCompleted ? (
                        <CheckIcon size={14} color="var(--color-success)" />
                      ) : isCurrent ? (
                        <span
                          className={styles.stepMiniSpinner}
                          aria-hidden="true"
                        />
                      ) : (
                        <span
                          className={styles.pendingDot}
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    <div className={styles.stepTextCol}>
                      <div className={styles.stepTitleRow}>
                        <span className={styles.stepNumberBadge}>
                          {step.step}
                        </span>
                        <span
                          className={`${styles.stepTitle} ${
                            isCurrent ? styles.stepTitleActive : ""
                          }`}
                        >
                          {step.title}
                        </span>
                      </div>
                      {isCurrent ? (
                        <p className={styles.stepDetailText}>{step.detail}</p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            <p className={styles.loadingFooterNote}>
              Macro calculation usually takes 5–10 seconds
            </p>
          </div>
        </div>
      ) : error ? (
        <div className={styles.errorContainer}>
          <div className={styles.errorIconWrap}>
            <AlertTriangleIcon size={24} color="var(--color-danger-text)" />
          </div>
          <h2 className={styles.errorTitle}>Generation Failed</h2>
          <p className={styles.errorMsg}>{error}</p>

          <div className={styles.errorActions}>
            <button
              type="button"
              className={styles.retryBtn}
              onClick={loadMealPlans}
            >
              Retry AI Generation
            </button>

            {onBackToWizard ? (
              <button
                type="button"
                className={styles.dismissBtn}
                onClick={onBackToWizard}
              >
                <ChevronLeftIcon size={16} />
                <span>Edit Targets</span>
              </button>
            ) : null}

            {onClose ? (
              <button
                type="button"
                className={styles.dismissBtn}
                onClick={onClose}
              >
                Keep Current Plan
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className={styles.scroll}>
          <div className={styles.screenHeader}>
            <span className={styles.stepPill}>Select Active Plan</span>
            <h2 className={styles.screenTitle}>Choose Your Daily Meal Plan</h2>
            <p className={styles.screenSubtitle}>
              Based on your metrics &amp; budget, pick the schedule that best
              fits your daily routine.
            </p>
          </div>

          {actionError ? (
            <div className={styles.actionErrorBanner} role="alert">
              {actionError}
            </div>
          ) : null}

          <div className={styles.plansGrid}>
            {plans.map((plan, idx) => {
              const planKey =
                plan.plan_id || plan.title || plan.plan_name || idx;
              const isSelected = selectingId === planKey;
              const mealsList = Array.isArray(plan.meals) ? plan.meals : [];
              const planTitle =
                plan.title ||
                plan.plan_name ||
                plan.name ||
                `Meal Plan #${idx + 1}`;
              const planCals = Math.round(
                plan.daily_calories ??
                  plan.total_calories ??
                  mealsList.reduce(
                    (acc, m) => acc + (Number(m.calories) || 0),
                    0
                  )
              );
              const planProtein = Math.round(
                plan.protein_g ??
                  plan.total_protein ??
                  mealsList.reduce(
                    (acc, m) => acc + (Number(m.protein) || 0),
                    0
                  )
              );
              const planCarbs = Math.round(
                plan.carbs_g ??
                  plan.total_carbs ??
                  mealsList.reduce((acc, m) => acc + (Number(m.carbs) || 0), 0)
              );
              const planFat = Math.round(
                plan.fat_g ??
                  plan.total_fat ??
                  mealsList.reduce((acc, m) => acc + (Number(m.fat) || 0), 0)
              );

              return (
                <article key={plan.plan_id || idx} className={styles.planCard}>
                  <div>
                    <div className={styles.planCardTop}>
                      <div className={styles.planCardHeader}>
                        <span className={styles.planBadge}>
                          Plan #{idx + 1}
                        </span>
                        {plan.estimated_cost ? (
                          <span className={styles.costBadge}>
                            {plan.estimated_cost}
                          </span>
                        ) : null}
                      </div>

                      <h3 className={styles.planTitle}>{planTitle}</h3>
                      {plan.tagline ? (
                        <p className={styles.planTagline}>{plan.tagline}</p>
                      ) : null}
                    </div>

                    <div className={styles.macroRow}>
                      <div className={styles.macroBox}>
                        <span
                          className={`${styles.macroVal} ${styles.macroValCals}`}
                        >
                          {planCals}
                        </span>
                        <span className={styles.macroLbl}>Calories</span>
                      </div>
                      <div className={styles.macroBox}>
                        <span
                          className={`${styles.macroVal} ${styles.macroValProtein}`}
                        >
                          {planProtein}g
                        </span>
                        <span className={styles.macroLbl}>Protein</span>
                      </div>
                      <div className={styles.macroBox}>
                        <span
                          className={`${styles.macroVal} ${styles.macroValCarbs}`}
                        >
                          {planCarbs}g
                        </span>
                        <span className={styles.macroLbl}>Carbs</span>
                      </div>
                      <div className={styles.macroBox}>
                        <span
                          className={`${styles.macroVal} ${styles.macroValFat}`}
                        >
                          {planFat}g
                        </span>
                        <span className={styles.macroLbl}>Fat</span>
                      </div>
                    </div>

                    <h4 className={styles.breakdownHeader}>
                      Daily Meal Schedule
                    </h4>
                    <div className={styles.mealsContainer}>
                      {mealsList.map((m, mIdx) => (
                        <div key={mIdx} className={styles.mealItemBox}>
                          <div className={styles.mealItemTopRow}>
                            <span className={styles.mealTypePill}>
                              {m.meal_type}
                            </span>
                            <span className={styles.mealCalsText}>
                              {m.calories} kcal
                            </span>
                          </div>

                          <h5 className={styles.dishNameText}>{m.dish_name}</h5>

                          {Array.isArray(m.ingredients) &&
                          m.ingredients.length > 0 ? (
                            <ul className={styles.ingredientsList}>
                              {m.ingredients.map((ing, ingIdx) => (
                                <li
                                  key={ingIdx}
                                  className={styles.ingredientBullet}
                                >
                                  {ing}
                                </li>
                              ))}
                            </ul>
                          ) : m.description ? (
                            <p className={styles.descriptionText}>
                              {m.description}
                            </p>
                          ) : null}

                          <div className={styles.mealMacroRow}>
                            <span>
                              P:{" "}
                              <strong className={styles.mealMacroStrong}>
                                {m.protein}g
                              </strong>
                            </span>
                            <span>
                              C:{" "}
                              <strong className={styles.mealMacroStrong}>
                                {m.carbs}g
                              </strong>
                            </span>
                            <span>
                              F:{" "}
                              <strong className={styles.mealMacroStrong}>
                                {m.fat}g
                              </strong>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    className={styles.selectBtn}
                    onClick={() => handleChoosePlan(plan, idx)}
                    disabled={Boolean(selectingId)}
                  >
                    {isSelected ? (
                      <>
                        <span
                          className={styles.btnSpinner}
                          aria-hidden="true"
                        />
                        <span>Activating Plan...</span>
                      </>
                    ) : (
                      "Activate This Meal Plan"
                    )}
                  </button>
                </article>
              );
            })}
          </div>

          <div className={styles.disclaimerBox}>
            <strong>Disclaimer:</strong> Nutritional targets are for general
            guidance only. Consult a healthcare professional for clinical needs.
          </div>
        </div>
      )}
    </div>
  );
}

export default function MealPlanSelector({
  isOpen = true,
  visible = true,
  initialPlans,
  userGoals: _userGoals,
  onSelectPlan,
  onPlanSelected,
  onBackToWizard,
  onClose,
}) {
  const { hasAccess, subResolved } = useSubscription();
  const isBlockedByExpiredTrial = Boolean(subResolved && !hasAccess);
  const open = Boolean(isOpen && visible && !isBlockedByExpiredTrial);
  const [selectingId, setSelectingId] = useState(null);
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (isBlockedByExpiredTrial && isOpen && visible) {
      onClose?.();
    }
  }, [isBlockedByExpiredTrial, isOpen, visible, onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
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
  }, [open]);

  if (!open) return null;

  const handleBackdropClick = (e) => {
    if (selectingId || !onClose) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    const clickedOutside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    if (clickedOutside) {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (selectingId) {
          e.preventDefault();
          return;
        }
        onClose?.();
      }}
      onClick={handleBackdropClick}
    >
      <MealPlanSelectorBody
        key={open ? "open" : "closed"}
        initialPlans={initialPlans}
        onSelectPlan={onSelectPlan}
        onPlanSelected={onPlanSelected}
        onBackToWizard={onBackToWizard}
        onClose={onClose}
        titleId={titleId}
        selectingId={selectingId}
        setSelectingId={setSelectingId}
      />
    </dialog>
  );
}
