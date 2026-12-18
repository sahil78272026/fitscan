"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  SunriseIcon,
  SunIcon,
  MoonIcon,
  CloseIcon,
  ChevronRightIcon,
} from "@/components/ui/Icons";
import { spring, clamp01 } from "@/motion/spring";
import styles from "./MissedMealBanner.module.css";

const MEAL_CONFIG = {
  breakfast: {
    label: "Breakfast",
    ratio: 0.25,
    tag: "Missed Breakfast",
  },
  lunch: {
    label: "Lunch",
    ratio: 0.35,
    tag: "Missed Lunch",
  },
  dinner: {
    label: "Dinner",
    ratio: 0.3,
    tag: "Missed Dinner",
  },
};

function renderMealIcon(mealType, size = 13) {
  switch (mealType) {
    case "breakfast":
      return <SunriseIcon size={size} color="var(--color-fat)" />;
    case "lunch":
      return <SunIcon size={size} color="var(--color-primary)" />;
    case "dinner":
      return <MoonIcon size={size} color="var(--color-carbs)" />;
    default:
      return <SunIcon size={size} color="var(--color-primary)" />;
  }
}

const SNOOZE_DURATION_MS = 45 * 60 * 1000;

let clientTimeCache = null;
const listeners = new Set();
let timerId = null;

function subscribe(callback) {
  listeners.add(callback);
  if (listeners.size === 1 && typeof window !== "undefined") {
    clientTimeCache = Date.now();
    timerId = setInterval(() => {
      clientTimeCache = Date.now();
      listeners.forEach((cb) => cb());
    }, 30000);
  }
  return () => {
    listeners.delete(callback);
    if (listeners.size === 0 && timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  };
}

function getSnapshot() {
  if (clientTimeCache === null && typeof window !== "undefined") {
    clientTimeCache = Date.now();
  }
  return clientTimeCache;
}

function getServerSnapshot() {
  return null;
}

function useClientTime() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

function getStoredDismissals() {
  if (typeof window === "undefined") return {};
  try {
    const raw = sessionStorage.getItem("fitscan_missed_meals_dismissed");
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export default function MissedMealBanner({
  user,
  userSettings,
  summary,
  isToday,
  onLogMeal,
}) {
  const currentTime = useClientTime();
  const [selectedMealType, setSelectedMealType] = useState(null);
  const [dismissedMeals, setDismissedMeals] = useState(getStoredDismissals);
  const [shakeT, setShakeT] = useState(0.65);
  const lastScrollYRef = useRef(0);
  const shakeTimerRef = useRef(null);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    lastScrollYRef.current = window.scrollY || 0;

    const triggerShake = () => {
      if (shakeTimerRef.current) clearInterval(shakeTimerRef.current);
      let current = 0;
      const dt = 1 / 60;
      setShakeT(0);
      shakeTimerRef.current = setInterval(() => {
        current = Math.min(0.65, current + dt);
        setShakeT(current);
        if (current >= 0.65) {
          clearInterval(shakeTimerRef.current);
          shakeTimerRef.current = null;
        }
      }, 1000 / 60);
    };

    const onScroll = () => {
      const y = window.scrollY || 0;
      if (Math.abs(y - lastScrollYRef.current) > 90) {
        lastScrollYRef.current = y;
        triggerShake();
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (shakeTimerRef.current) clearInterval(shakeTimerRef.current);
    };
  }, []);

  const shakeEnvelope = 1 - clamp01(spring(shakeT, "settle", 0, 1));
  const shakeX =
    shakeT > 0 && shakeT < 0.65
      ? Math.sin(shakeT * Math.PI * 10) * 6 * shakeEnvelope
      : 0;

  const activePlan = (() => {
    const raw = userSettings?.selected_meal_plan;
    if (!raw) return null;
    if (typeof raw === "object") return Object.keys(raw).length > 0 ? raw : null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && Object.keys(parsed).length > 0
        ? parsed
        : null;
    } catch {
      return null;
    }
  })();

  if (!currentTime || !isToday || !activePlan) {
    return null;
  }

  const loggedMeals = summary?.meals || [];
  const now = new Date(currentTime);
  const currentHour = now.getHours();

  const hasBreakfast = loggedMeals.some(
    (m) => m.meal_type?.toLowerCase() === "breakfast"
  );
  const hasLunch = loggedMeals.some(
    (m) => m.meal_type?.toLowerCase() === "lunch"
  );
  const hasDinner = loggedMeals.some(
    (m) => m.meal_type?.toLowerCase() === "dinner"
  );

  const missedMeals = [];

  if (!hasBreakfast && (currentHour >= 11 || hasLunch || hasDinner)) {
    const dismissedAt = dismissedMeals.breakfast;
    if (!dismissedAt || currentTime - dismissedAt > SNOOZE_DURATION_MS) {
      missedMeals.push("breakfast");
    }
  }

  if (!hasLunch && (currentHour >= 15 || hasDinner)) {
    const dismissedAt = dismissedMeals.lunch;
    if (!dismissedAt || currentTime - dismissedAt > SNOOZE_DURATION_MS) {
      missedMeals.push("lunch");
    }
  }

  if (!hasDinner && currentHour >= 21) {
    const dismissedAt = dismissedMeals.dinner;
    if (!dismissedAt || currentTime - dismissedAt > SNOOZE_DURATION_MS) {
      missedMeals.push("dinner");
    }
  }

  if (missedMeals.length === 0) {
    return null;
  }

  const activeMealType =
    selectedMealType && missedMeals.includes(selectedMealType)
      ? selectedMealType
      : missedMeals[missedMeals.length - 1];

  const config = MEAL_CONFIG[activeMealType];
  if (!config) return null;

  const rawName = user?.name || userSettings?.name || "";
  const firstName = rawName.trim() ? rawName.trim().split(" ")[0] : "there";

  const planMeals = activePlan?.meals || [];
  const planMeal = planMeals.find(
    (m) => m.meal_type?.toLowerCase() === activeMealType
  );

  let targetCalories, targetProtein, targetCarbs, targetFat, dishName;

  if (planMeal) {
    targetCalories = planMeal.calories;
    targetProtein = planMeal.protein;
    targetCarbs = planMeal.carbs;
    targetFat = planMeal.fat;
    dishName = planMeal.dish_name;
  } else {
    const calsGoal = summary?.calorie_goal || userSettings?.calorie_goal || 2000;
    const protGoal = summary?.protein_goal || userSettings?.protein_goal || 150;
    const carbsGoal = summary?.carbs_goal || userSettings?.carbs_goal || 200;
    const fatGoal = summary?.fat_goal || userSettings?.fat_goal || 65;

    targetCalories = Math.round(calsGoal * config.ratio);
    targetProtein = Math.round(protGoal * config.ratio);
    targetCarbs = Math.round(carbsGoal * config.ratio);
    targetFat = Math.round(fatGoal * config.ratio);
    dishName = null;
  }

  const handleDismiss = () => {
    const updated = {
      ...dismissedMeals,
      [activeMealType]: Date.now(),
    };
    setDismissedMeals(updated);
    try {
      sessionStorage.setItem(
        "fitscan_missed_meals_dismissed",
        JSON.stringify(updated)
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleLogClick = () => {
    if (onLogMeal) {
      onLogMeal(activeMealType, dishName);
    }
  };

  return (
    <div
      className={styles.bannerContainer}
      role="alert"
      style={shakeX !== 0 ? { transform: `translateX(${shakeX}px)` } : undefined}
    >
      <div className={styles.bannerHeaderRow}>
        <div className={styles.badgeRow}>
          <span className={styles.pulseDot} aria-hidden="true" />
          {renderMealIcon(activeMealType, 13)}
          <span className={styles.badgeText}>{config.tag}</span>
        </div>

        <div className={styles.headerControls}>
          {missedMeals.length > 1 ? (
            <div className={styles.miniTabsRow}>
              {missedMeals.map((type) => {
                const isActive = activeMealType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    className={`${styles.miniTab} ${isActive ? styles.miniTabActive : ""}`}
                    onClick={() => setSelectedMealType(type)}
                    title={`Switch to ${MEAL_CONFIG[type].label}`}
                    aria-label={`Switch to ${MEAL_CONFIG[type].label}`}
                  >
                    {renderMealIcon(type, 13)}
                  </button>
                );
              })}
            </div>
          ) : null}

          <button
            type="button"
            className={styles.closeBtn}
            onClick={handleDismiss}
            aria-label="Dismiss reminder"
            title="Dismiss for 45 mins"
          >
            <CloseIcon size={13} color="var(--color-text-secondary)" />
          </button>
        </div>
      </div>

      <p className={styles.headline}>
        <strong className={styles.headlineBold}>{firstName}</strong>,{" "}
        {dishName ? `planned: ${dishName}` : `missing ~${targetCalories} kcal`}
      </p>

      <div className={styles.macroRow}>
        <span className={styles.macroPill}>
          <strong className={styles.macroPillVal} style={{ color: "var(--color-primary)" }}>
            {targetCalories}
          </strong>
          <span className={styles.macroPillLbl}> kcal</span>
        </span>
        <span className={styles.macroDot}>·</span>
        <span className={styles.macroPill}>
          <strong className={styles.macroPillVal} style={{ color: "var(--color-protein)" }}>
            {targetProtein}g
          </strong>
          <span className={styles.macroPillLbl}> protein</span>
        </span>
        <span className={styles.macroDot}>·</span>
        <span className={styles.macroPill}>
          <strong className={styles.macroPillVal} style={{ color: "var(--color-carbs)" }}>
            {targetCarbs}g
          </strong>
          <span className={styles.macroPillLbl}> carbs</span>
        </span>
        <span className={styles.macroDot}>·</span>
        <span className={styles.macroPill}>
          <strong className={styles.macroPillVal} style={{ color: "var(--color-fat-text)" }}>
            {targetFat}g
          </strong>
          <span className={styles.macroPillLbl}> fat</span>
        </span>
      </div>

      <button
        type="button"
        className={styles.logActionBtn}
        onClick={handleLogClick}
      >
        <span className={styles.logActionBtnText}>
          {dishName
            ? `Log Planned ${config.label} (${dishName})`
            : `Log ${config.label} Now`}
        </span>
        <ChevronRightIcon size={16} color="#FFFFFF" />
      </button>
    </div>
  );
}
