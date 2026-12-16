"use client";

import { useEffect, useRef, useState } from "react";
import { spring, clamp01, innerRadius, useMotionScene } from "@/motion/spring";
import { CheckIcon, SwapIcon } from "@/components/ui/Icons";
import styles from "./MotionMealsElements.module.css";

const CARD_OUTER_R = 24;
const CARD_PAD = 12;
// outer 24 - pad 12 = inner 12
export const CARD_INNER_R = innerRadius(CARD_OUTER_R, CARD_PAD);

const TILE_OUTER_R = CARD_INNER_R; // 12
const TILE_PAD = 8;
// outer 12 - pad 8 = inner 4
export const TILE_INNER_R = innerRadius(TILE_OUTER_R, TILE_PAD);

export function computeMealsFrame(t) {
  const safeT = Math.max(0, Number(t) || 0);
  const heroOpacity = clamp01(spring(safeT, "soft", 0, 1));
  const heroTranslateY = spring(safeT, "settle", 14, 0);
  const barProgress = clamp01(spring(Math.max(0, safeT - 0.1), "settle", 0, 1));

  return {
    t: safeT,
    heroOpacity,
    heroTranslateY,
    barProgress,
    cardProgress: (idx) => {
      const ct = Math.max(0, safeT - 0.08 - idx * 0.05);
      return {
        opacity: clamp01(spring(ct, "soft", 0, 1)),
        translateY: spring(ct, "settle", 14, 0),
      };
    },
  };
}

export function useMealsMotionScene(durationSeconds = 1.35) {
  return useMotionScene(computeMealsFrame, durationSeconds);
}

export function MotionMasterPlanCard({
  title,
  goalType,
  dietType,
  estimatedCost,
  hoursUntilNextChange,
  calories,
  protein,
  carbs,
  fat,
  frame,
  onSwitchPlan,
  onBrowsePlans,
}) {
  const safeFrame = frame || computeMealsFrame(1.35);
  const safeCalories = Number(calories) || 0;
  const safeProtein = Number(protein) || 0;
  const safeCarbs = Number(carbs) || 0;
  const safeFat = Number(fat) || 0;

  const totalMacroCals = safeProtein * 4 + safeCarbs * 4 + safeFat * 9 || 1;
  const proteinPct = Math.round(((safeProtein * 4) / totalMacroCals) * 100);
  const carbsPct = Math.round(((safeCarbs * 4) / totalMacroCals) * 100);
  const fatPct = Math.max(0, 100 - proteinPct - carbsPct);

  const tiles = [
    { key: "kcal", label: "Daily", value: `${safeCalories}`, unit: "kcal", pct: 100 },
    { key: "p", label: "Protein", value: `${safeProtein}g`, unit: `${proteinPct}%`, pct: proteinPct },
    { key: "c", label: "Carbs", value: `${safeCarbs}g`, unit: `${carbsPct}%`, pct: carbsPct },
    { key: "f", label: "Fat", value: `${safeFat}g`, unit: `${fatPct}%`, pct: fatPct },
  ];

  const handleBrowse = onBrowsePlans || onSwitchPlan;

  return (
    <section
      className={styles.heroCard}
      aria-label="Active Meal Plan Overview"
      style={{
        opacity: safeFrame.heroOpacity,
        transform: `translateY(${safeFrame.heroTranslateY}px)`,
      }}
    >
      <div className={styles.heroTopRow}>
        <span className={styles.planTag}>
          <span className={styles.planTagText}>DAILY PLAN</span>
        </span>
        <span className={styles.activePill}>
          <span className={styles.activeDot} aria-hidden="true" />
          <span className={styles.activePillText}>Active</span>
        </span>
      </div>

      <h2 className={styles.heroTitle}>{title || "Daily Meal Plan"}</h2>

      <div className={styles.metaRow}>
        <span className={styles.metaChip}>
          <span className={styles.metaChipText}>
            {(goalType || "fat_loss").replace(/_/g, " ").toUpperCase()}
          </span>
        </span>
        <span className={styles.metaChip}>
          <span className={styles.metaChipText}>
            {(dietType || "veg").replace(/_/g, " ").toUpperCase()}
          </span>
        </span>
        {estimatedCost ? (
          <span className={styles.metaChip}>
            <span className={styles.metaChipText}>{estimatedCost}</span>
          </span>
        ) : null}
        {hoursUntilNextChange != null ? (
          <span className={styles.metaChip}>
            <span className={styles.metaChipText}>
              Change in {hoursUntilNextChange}h
            </span>
          </span>
        ) : null}
      </div>

      <div className={styles.macroGrid}>
        {tiles.map((tile) => (
          <div key={tile.key} className={styles.macroTile}>
            <span className={styles.macroLabel}>{tile.label}</span>
            <span className={styles.macroVal}>{tile.value}</span>
            <span className={styles.macroUnit}>{tile.unit}</span>
            <div className={styles.macroTrack} aria-hidden="true">
              <div
                className={styles.macroFill}
                style={{
                  width: `${Math.round(tile.pct * safeFrame.barProgress)}%`,
                }}
              />
            </div>
          </div>
        ))}
      </div>

      {onSwitchPlan || handleBrowse ? (
        <div className={styles.heroActionsRow}>
          {onSwitchPlan ? (
            <button
              type="button"
              className={styles.heroActionPrimary}
              onClick={onSwitchPlan}
            >
              Switch Plan
            </button>
          ) : null}
          {handleBrowse ? (
            <button
              type="button"
              className={styles.heroActionOutline}
              onClick={handleBrowse}
            >
              Browse Plans
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function MotionPlannedMealItem({
  index,
  mealType,
  dishName,
  calories,
  protein,
  carbs,
  fat,
  costFormatted,
  logged = false,
  mealStatus,
  substitutionSummary,
  loading = false,
  swapDisabled = false,
  frame,
  onPressCard,
  onPressSwap,
  onPressLog,
}) {
  const safeFrame = frame || computeMealsFrame(1.35);
  const resolvedStatus = mealStatus || (logged ? "on_plan" : "unlogged");
  const anim = safeFrame.cardProgress(index);

  const [pressed, setPressed] = useState(false);
  const [tapT, setTapT] = useState(1);
  const tapTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current) {
        clearInterval(tapTimerRef.current);
        tapTimerRef.current = null;
      }
    };
  }, []);

  const triggerScale = () => {
    if (tapTimerRef.current) {
      clearInterval(tapTimerRef.current);
      tapTimerRef.current = null;
    }
    setTapT(0);
    let cur = 0;
    tapTimerRef.current = setInterval(() => {
      cur = Math.min(1, cur + 1 / 14);
      setTapT(cur);
      if (cur >= 1 && tapTimerRef.current) {
        clearInterval(tapTimerRef.current);
        tapTimerRef.current = null;
      }
    }, 1000 / 60);
  };

  const scale = pressed
    ? spring(tapT, "settle", 1, 0.97)
    : spring(tapT, "settle", 0.97, 1);

  const handlePressIn = () => {
    setPressed(true);
    triggerScale();
  };

  const handlePressOut = () => {
    if (pressed) {
      setPressed(false);
      triggerScale();
    }
  };

  return (
    <div
      className={styles.mealCardWrapper}
      style={{
        opacity: anim.opacity,
        transform: `translateY(${anim.translateY}px) scale(${scale})`,
      }}
    >
      <article className={styles.mealCard}>
        <button
          type="button"
          className={styles.mealMainHit}
          onClick={onPressCard}
          onPointerDown={handlePressIn}
          onPointerUp={handlePressOut}
          onPointerLeave={handlePressOut}
          onPointerCancel={handlePressOut}
          aria-label={`${mealType}: ${dishName}, ${calories} calories. Open full recipe.`}
        >
          <div className={styles.mealTopRow}>
            <span className={styles.slotPill}>
              <span className={styles.slotPillText}>
                {(mealType || "Meal").toUpperCase()}
              </span>
            </span>

            <div className={styles.mealTopRight}>
              {resolvedStatus === "on_plan" ? (
                <span className={styles.loggedPill}>
                  <CheckIcon size={11} color="var(--color-primary)" />
                  <span className={styles.loggedPillText}>Logged</span>
                </span>
              ) : resolvedStatus === "substituted" ? (
                <span className={styles.loggedPill}>
                  <span className={styles.loggedPillText}>Substituted</span>
                </span>
              ) : null}
              <span className={styles.calText}>{calories} kcal</span>
            </div>
          </div>

          <div className={styles.titleRow}>
            <h3 className={styles.dishTitle}>{dishName}</h3>
            {costFormatted ? (
              <span className={styles.costText}>{costFormatted}</span>
            ) : null}
          </div>

          <div className={styles.macroStrip}>
            <span className={styles.macroStripText}>
              P {protein}g · C {carbs}g · F {fat}g
            </span>
            <span className={styles.recipeCue}>Recipe →</span>
          </div>

          {resolvedStatus === "substituted" && substitutionSummary ? (
            <div className={styles.substitutedStrip}>
              <p className={styles.substitutedStripText}>
                {substitutionSummary}
              </p>
            </div>
          ) : null}
        </button>

        <div className={styles.actionRow}>
          <button
            type="button"
            className={styles.swapBtn}
            disabled={swapDisabled}
            onClick={(e) => {
              e.stopPropagation();
              onPressSwap?.();
            }}
            aria-label={`Swap slot for ${dishName}`}
          >
            <SwapIcon size={13} color="var(--color-text-secondary)" />
            <span>Swap Slot</span>
          </button>

          {resolvedStatus === "on_plan" ? (
            <span className={styles.completedPill}>
              <CheckIcon size={13} color="var(--color-primary)" />
              <span className={styles.completedPillText}>Completed</span>
            </span>
          ) : resolvedStatus === "substituted" ? (
            <span className={styles.completedPill}>
              <span className={styles.completedPillText}>Substituted</span>
            </span>
          ) : (
            <button
              type="button"
              className={styles.logBtn}
              onClick={(e) => {
                e.stopPropagation();
                onPressLog?.();
              }}
              disabled={loading}
              aria-label={`Log ${dishName} to today's diary`}
            >
              {loading ? (
                <span className={styles.btnMiniSpinner} aria-hidden="true" />
              ) : (
                <span>Log Meal</span>
              )}
            </button>
          )}
        </div>
      </article>
    </div>
  );
}
