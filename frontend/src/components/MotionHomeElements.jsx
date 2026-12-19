"use client";

import { useEffect, useRef, useState } from "react";
import { spring, clamp01, innerRadius, useMotionScene } from "@/motion/spring";
import styles from "./MotionHomeElements.module.css";

// Concentric Geometry Math (innerRadius = outerRadius - padding)
const STREAK_OUTER_R = 20;
const STREAK_PAD = 8;
// outer 20 - pad 8 = inner 12
export const STREAK_INNER_R = innerRadius(STREAK_OUTER_R, STREAK_PAD);

const CARD_OUTER_R = 24;
const CARD_PAD = 12;
// outer 24 - pad 12 = inner 12
export const CARD_INNER_R = innerRadius(CARD_OUTER_R, CARD_PAD);

const TILE_OUTER_R = CARD_INNER_R; // 12
const TILE_PAD = 8;
// outer 12 - pad 8 = inner 4
export const TILE_INNER_R = innerRadius(TILE_OUTER_R, TILE_PAD);

const PILL_TRACK_OUTER_R = 16;
const PILL_TRACK_PAD = 4;
// outer 16 - pad 4 = inner 12
export const PILL_ITEM_INNER_R = innerRadius(PILL_TRACK_OUTER_R, PILL_TRACK_PAD);

// ============================================================================
// Pure Deterministic Scene Math — renderAt(t)
// ============================================================================

export function computeHomeFrame(t) {
  const safeT = Math.max(0, Number(t) || 0);

  const streakOpacity = clamp01(spring(safeT, "soft", 0, 1));
  const streakTranslateY = spring(safeT, "settle", 12, 0);

  const heroT = Math.max(0, safeT - 0.06);
  const heroOpacity = clamp01(spring(heroT, "soft", 0, 1));
  const heroTranslateY = spring(heroT, "settle", 16, 0);

  const ringT = Math.max(0, safeT - 0.12);
  const ringProgress = clamp01(spring(ringT, "settle", 0, 1));
  const caloriesProgress = clamp01(spring(ringT, "settle", 0, 1));

  const proteinProgress = clamp01(spring(Math.max(0, safeT - 0.18), "settle", 0, 1));
  const carbsProgress = clamp01(spring(Math.max(0, safeT - 0.24), "settle", 0, 1));
  const fatProgress = clamp01(spring(Math.max(0, safeT - 0.3), "settle", 0, 1));

  const quickLogT = Math.max(0, safeT - 0.16);
  const quickLogOpacity = clamp01(spring(quickLogT, "soft", 0, 1));
  const quickLogTranslateY = spring(quickLogT, "settle", 16, 0);

  const haloEnvelope = clamp01(spring(ringT, "soft", 0, 1));
  const ringHaloOpacity = haloEnvelope * (0.16 + 0.14 * Math.sin(safeT * Math.PI * 1.3));
  const scanGlowEnvelope = clamp01(spring(quickLogT, "soft", 0, 1));
  const scanGlowPulse = 0.5 + 0.5 * Math.sin(safeT * Math.PI * 1.8);
  const scanGlowOpacity = scanGlowEnvelope * (0.22 + 0.38 * scanGlowPulse);
  const scanGlowScale = 1 + scanGlowEnvelope * (0.015 * scanGlowPulse);

  return {
    t: safeT,
    streakOpacity,
    streakTranslateY,
    heroOpacity,
    heroTranslateY,
    ringProgress,
    caloriesProgress,
    proteinProgress,
    carbsProgress,
    fatProgress,
    quickLogOpacity,
    quickLogTranslateY,
    ringHaloOpacity,
    scanGlowOpacity,
    scanGlowScale,
  };
}

export function useHomeMotionScene(durationSeconds = 1.4) {
  return useMotionScene(computeHomeFrame, durationSeconds);
}

// ============================================================================
// Neutral + Single Accent Vector Icons
// ============================================================================

function FlameAccentIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M8.5 14.5A2.5 2.5 0 0011 17c1.38 0 2.5-1.12 2.5-2.5 0-1.63-1.07-2.91-1.5-3.5-.43.59-1.5 1.87-1.5 3.5zM12 2c-1.5 3-4.5 5.5-4.5 9.5a6.5 6.5 0 0013 0c0-4-3-6.5-4.5-9.5-1 2-2.5 3-4 0z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ZapAccentIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SearchNeutralIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
      <path d="M21 21l-4.35-4.35" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function CloseNeutralIcon({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function PlusAccentIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

// ============================================================================
// 1. Streak & Weekly Adherence Banner
// ============================================================================

export function MotionStreakBanner({ streakDays = 0, weeklyAdherence = 0, frame, onPress }) {
  const safeFrame = frame || computeHomeFrame(1.4);
  const pct = Math.round(Number(weeklyAdherence) || 0);
  const days = Number(streakDays) || 0;

  return (
    <div
      style={{
        opacity: safeFrame.streakOpacity,
        transform: `translateY(${safeFrame.streakTranslateY}px)`,
      }}
    >
      <button
        type="button"
        className={styles.streakBanner}
        onClick={onPress}
        aria-label={`Streak banner: ${days} day streak, ${pct}% weekly adherence. Tap to view details.`}
      >
        <span className={styles.streakIconPill}>
          <FlameAccentIcon size={14} />
          <span className={styles.streakCountText}>{days}d</span>
        </span>

        <span className={styles.streakTitle}>Active Streak</span>

        <span className={styles.streakRight}>
          <span className={styles.streakPctBadge}>
            <span className={styles.streakPctText}>{pct}% weekly</span>
          </span>
          <span className={styles.streakArrow} aria-hidden="true">
            →
          </span>
        </span>
      </button>
    </div>
  );
}

// ============================================================================
// 2. Daily Calorie Budget & Macro Hero Card
// ============================================================================

export function MotionCalorieHeroCard({
  consumedCals = 0,
  goalCals = 2000,
  protein = 0,
  proteinGoal = 150,
  carbs = 0,
  carbsGoal = 200,
  fat = 0,
  fatGoal = 65,
  mealCount = 0,
  healthPoints,
  frame,
  onPressRing,
  onPressFooter,
}) {
  const safeFrame = frame || computeHomeFrame(1.4);
  const safeGoal = goalCals > 0 ? goalCals : 2000;
  const safeConsumed = Math.max(0, Number(consumedCals) || 0);
  const ratio = Math.min(safeConsumed / safeGoal, 1);
  const animatedConsumed = Math.round(safeConsumed * safeFrame.caloriesProgress);
  const animatedRatio = ratio * safeFrame.ringProgress;
  const percent = Math.round((safeConsumed / safeGoal) * 100);
  const isOver = safeConsumed > safeGoal;
  const deltaCals = Math.abs(safeGoal - safeConsumed);

  const ringSize = 152;
  const bezelSize = ringSize + 14;
  const strokeWidth = 10;
  const ringRadius = (ringSize - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = circumference * (1 - animatedRatio);

  const [pressT, setPressT] = useState(1);
  const [ringPressed, setRingPressed] = useState(false);
  const pressAnimRef = useRef(null);

  useEffect(() => {
    return () => {
      if (pressAnimRef.current) clearInterval(pressAnimRef.current);
    };
  }, []);

  const animateRingPress = () => {
    if (pressAnimRef.current) clearInterval(pressAnimRef.current);
    let cur = 0;
    setPressT(0);
    pressAnimRef.current = setInterval(() => {
      cur = Math.min(1, cur + 1 / 14);
      setPressT(cur);
      if (cur >= 1 && pressAnimRef.current) {
        clearInterval(pressAnimRef.current);
        pressAnimRef.current = null;
      }
    }, 1000 / 60);
  };

  const ringScale = ringPressed
    ? spring(pressT, "settle", 1, 0.95)
    : spring(pressT, "settle", 0.95, 1);

  const macros = [
    {
      key: "protein",
      label: "Protein",
      val: Number(protein) || 0,
      goal: Number(proteinGoal) || 150,
      progress: safeFrame.proteinProgress,
    },
    {
      key: "carbs",
      label: "Carbs",
      val: Number(carbs) || 0,
      goal: Number(carbsGoal) || 200,
      progress: safeFrame.carbsProgress,
    },
    {
      key: "fat",
      label: "Fat",
      val: Number(fat) || 0,
      goal: Number(fatGoal) || 65,
      progress: safeFrame.fatProgress,
    },
  ];

  return (
    <section
      className={styles.heroCard}
      aria-label="Daily Calorie Budget"
      style={{
        opacity: safeFrame.heroOpacity,
        transform: `translateY(${safeFrame.heroTranslateY}px)`,
      }}
    >
      <div className={styles.heroHeader}>
        <div className={styles.heroHeaderText}>
          <h2 className={styles.heroTitle}>Daily Calorie Budget</h2>
          <p className={styles.heroSubtitle}>
            {isOver
              ? `+${deltaCals.toLocaleString()} kcal over ${safeGoal.toLocaleString()} target`
              : `${deltaCals.toLocaleString()} kcal left of ${safeGoal.toLocaleString()} kcal`}
          </p>
        </div>
        <div className={styles.heroPillGroup}>
          {typeof healthPoints === "number" ? (
            <div className={`${styles.heroStatusPill} ${styles.heroPtsPill}`}>
              <span className={styles.heroStatusText}>
                {Math.round(healthPoints * safeFrame.caloriesProgress)} pts
              </span>
            </div>
          ) : null}
          <div className={styles.heroStatusPill}>
            <span className={styles.heroStatusText}>{percent}%</span>
          </div>
        </div>
      </div>

      <button
        type="button"
        className={styles.ringWrap}
        onClick={onPressRing}
        onPointerDown={() => {
          setRingPressed(true);
          animateRingPress();
        }}
        onPointerUp={() => {
          setRingPressed(false);
          animateRingPress();
        }}
        onPointerLeave={() => {
          if (ringPressed) {
            setRingPressed(false);
            animateRingPress();
          }
        }}
        aria-label={`Calorie progress: ${safeConsumed} of ${safeGoal} kcal eaten. Tap to view activity details.`}
      >
        <div
          className={styles.ringBezel}
          style={{
            width: `${bezelSize}px`,
            height: `${bezelSize}px`,
            transform: `scale(${ringScale})`,
          }}
        >
          <div
            className={styles.ringContainer}
            style={{ width: `${ringSize}px`, height: `${ringSize}px` }}
          >
            <svg width={ringSize} height={ringSize} className={styles.ringSvg} aria-hidden="true">
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius + 5}
                stroke="var(--color-primary, #2E6B34)"
                strokeWidth={1.5}
                strokeOpacity={safeFrame.ringHaloOpacity}
                fill="none"
              />
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                stroke="var(--color-raised2, #EAE3D9)"
                strokeWidth={strokeWidth}
                fill="none"
              />
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                stroke="var(--color-primary, #2E6B34)"
                strokeWidth={strokeWidth}
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                fill="none"
                transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
              />
            </svg>
            <div className={styles.ringCenter}>
              <span className={styles.ringValue}>
                {animatedConsumed.toLocaleString()}
              </span>
              <span className={styles.ringUnit}>KCAL EATEN</span>
              <span className={styles.ringTapCue}>
                <span className={styles.ringTapCueText}>Details →</span>
              </span>
            </div>
          </div>
        </div>
      </button>

      <div className={styles.macroGrid}>
        {macros.map((m) => {
          const pct = Math.round((m.val / m.goal) * 100);
          const barRatio = Math.min(m.val / m.goal, 1) * m.progress;
          return (
            <div key={m.key} className={styles.macroTile}>
              <div className={styles.macroTileTop}>
                <span className={styles.macroLabel}>{m.label}</span>
                <span className={styles.macroPct}>{pct}%</span>
              </div>
              <div className={styles.macroVal}>
                {Math.round(m.val)}g
                <span className={styles.macroGoal}> / {Math.round(m.goal)}g</span>
              </div>
              <div className={styles.macroTrack} aria-hidden="true">
                <div
                  className={styles.macroFill}
                  style={{ width: `${Math.round(barRatio * 100)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        className={styles.heroFooter}
        onClick={onPressFooter}
        aria-label="View full nutrition activity breakdown"
      >
        <span className={styles.heroFooterLeft}>
          <span className={styles.heroFooterDot} aria-hidden="true" />
          <span className={styles.heroFooterText}>
            {mealCount} {mealCount === 1 ? "meal" : "meals"} logged today • Analytics
          </span>
        </span>
        <span className={styles.heroFooterArrow} aria-hidden="true">
          →
        </span>
      </button>
    </section>
  );
}

// ============================================================================
// 3. Quick Log Meal Card + Typewriter Placeholder + Floating Button
// ============================================================================

const MEAL_TYPES = ["breakfast", "lunch", "snack", "dinner"];

export const MEAL_PLACEHOLDER_PHRASES = [
  "2 eggs, 1 toast with butter",
  "grilled chicken bowl with rice",
  "oats with whey and banana",
  "paneer tikka with 2 rotis",
];

export function useTypewriterPlaceholder(active) {
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!active) return;
    const currentPhrase = MEAL_PLACEHOLDER_PHRASES[phraseIdx] || "";

    const delay = deleting
      ? 35
      : charCount >= currentPhrase.length
        ? 1400
        : 60;

    const timer = setTimeout(() => {
      if (!deleting) {
        if (charCount < currentPhrase.length) {
          setCharCount((c) => c + 1);
        } else {
          setDeleting(true);
        }
      } else {
        if (charCount > 0) {
          setCharCount((c) => c - 1);
        } else {
          setDeleting(false);
          setPhraseIdx((i) => (i + 1) % MEAL_PLACEHOLDER_PHRASES.length);
        }
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [active, phraseIdx, charCount, deleting]);

  const phrase = MEAL_PLACEHOLDER_PHRASES[phraseIdx] || "";
  const slice = phrase.slice(0, charCount);
  return slice ? `e.g. ${slice}|` : "e.g. |";
}

export function MotionQuickLogCard({
  mealType = "lunch",
  onSelectMealType,
  rawInput = "",
  onChangeRawInput,
  isInputFocused = false,
  onFocusInput,
  onBlurInput,
  submitting = false,
  onSubmitMeal,
  onScanPhoto,
  frame,
  recentChips,
  inputRef,
}) {
  const safeFrame = frame || computeHomeFrame(1.4);
  const animatedPlaceholder = useTypewriterPlaceholder(
    rawInput.length === 0 && !isInputFocused
  );

  const [toggleT, setToggleT] = useState(1);
  const toggleRef = useRef(null);

  useEffect(() => {
    return () => {
      if (toggleRef.current) clearInterval(toggleRef.current);
    };
  }, []);

  const handlePickType = (t) => {
    if (onSelectMealType) onSelectMealType(t);
    if (toggleRef.current) clearInterval(toggleRef.current);
    setToggleT(0);
    let cur = 0;
    toggleRef.current = setInterval(() => {
      cur = Math.min(1, cur + 1 / 20);
      setToggleT(cur);
      if (cur >= 1 && toggleRef.current) {
        clearInterval(toggleRef.current);
        toggleRef.current = null;
      }
    }, 1000 / 60);
  };

  const activeScale = spring(toggleT, "settle", 0.94, 1);

  return (
    <section
      className={styles.quickCard}
      aria-label="Quick Log Meal"
      style={{
        opacity: safeFrame.quickLogOpacity,
        transform: `translateY(${safeFrame.quickLogTranslateY}px)`,
      }}
    >
      <div className={styles.quickHeader}>
        <div className={styles.quickTitleRow}>
          <span className={styles.quickZapIcon}>
            <ZapAccentIcon size={16} />
          </span>
          <h2 className={styles.quickTitle}>Quick Log Meal</h2>
        </div>
        <span className={styles.quickActiveTag}>
          <span className={styles.quickActiveTagText}>
            {(mealType || "lunch").toUpperCase()}
          </span>
        </span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (onSubmitMeal && !submitting) onSubmitMeal();
        }}
      >
        <div
          className={`${styles.quickInputWrap} ${isInputFocused ? styles.quickInputWrapFocused : ""}`}
        >
          <span className={styles.quickSearchIcon}>
            <SearchNeutralIcon size={16} />
          </span>
          <input
            ref={inputRef}
            type="text"
            className={styles.quickInput}
            placeholder={animatedPlaceholder}
            value={rawInput}
            onChange={(e) => onChangeRawInput && onChangeRawInput(e.target.value)}
            onFocus={onFocusInput}
            onBlur={onBlurInput}
            aria-label="Meal description"
          />
          {rawInput.length > 0 ? (
            <button
              type="button"
              className={styles.quickClearBtn}
              onClick={() => onChangeRawInput && onChangeRawInput("")}
              aria-label="Clear meal description"
            >
              <CloseNeutralIcon size={12} />
            </button>
          ) : null}
        </div>

        <div className={styles.pillTrack} role="tablist" aria-label="Meal type">
          {MEAL_TYPES.map((t) => {
            const isSelected = mealType === t;
            const label = t.charAt(0).toUpperCase() + t.slice(1);
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-label={`${label} meal`}
                className={`${styles.pillItem} ${isSelected ? styles.pillItemActive : ""}`}
                style={isSelected ? { transform: `scale(${activeScale})` } : undefined}
                onClick={() => handlePickType(t)}
              >
                <span
                  className={`${styles.pillText} ${isSelected ? styles.pillTextActive : ""}`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>

        {recentChips}

        <div className={styles.quickActionRow}>
          <button
            type="submit"
            className={`${styles.primaryBtn} ${submitting ? styles.btnDisabled : ""}`}
            disabled={submitting}
          >
            <span className={styles.primaryBtnText}>
              {submitting ? "Logging..." : "Log Meal"}
            </span>
          </button>

          <div className={styles.scanGlowWrap}>
            <span
              aria-hidden="true"
              className={styles.scanGlowRing}
              style={{
                opacity: safeFrame.scanGlowOpacity,
                transform: `scale(${safeFrame.scanGlowScale})`,
              }}
            />
            <button
              type="button"
              className={`${styles.secondaryBtn} ${styles.scanPhotoBtn} ${submitting ? styles.btnDisabled : ""}`}
              onClick={onScanPhoto}
              disabled={submitting}
            >
              <span className={styles.scanPhotoBtnText}>Scan Photo</span>
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}

// ============================================================================
// 4. Floating Bottom-Right Log Meal Button (FAB)
// ============================================================================

export function MotionFloatingLogButton({ frame, onPress }) {
  const safeFrame = frame || computeHomeFrame(1.4);
  const [pressed, setPressed] = useState(false);
  const [tapT, setTapT] = useState(1);
  const tapRef = useRef(null);

  useEffect(() => {
    return () => {
      if (tapRef.current) clearInterval(tapRef.current);
    };
  }, []);

  const triggerSpring = () => {
    if (tapRef.current) clearInterval(tapRef.current);
    setTapT(0);
    let cur = 0;
    tapRef.current = setInterval(() => {
      cur = Math.min(1, cur + 1 / 14);
      setTapT(cur);
      if (cur >= 1 && tapRef.current) {
        clearInterval(tapRef.current);
        tapRef.current = null;
      }
    }, 1000 / 60);
  };

  const scale = pressed
    ? spring(tapT, "settle", 1, 0.93)
    : spring(tapT, "settle", 0.93, 1);

  return (
    <div
      className={styles.fabWrap}
      style={{
        opacity: safeFrame.quickLogOpacity,
        transform: `translateY(${safeFrame.quickLogTranslateY}px) scale(${scale})`,
      }}
    >
      <button
        type="button"
        className={styles.fabBtn}
        onClick={onPress}
        onPointerDown={() => {
          setPressed(true);
          triggerSpring();
        }}
        onPointerUp={() => {
          setPressed(false);
          triggerSpring();
        }}
        onPointerLeave={() => {
          if (pressed) {
            setPressed(false);
            triggerSpring();
          }
        }}
        aria-label="Log meal"
      >
        <span className={styles.fabIconPill}>
          <PlusAccentIcon size={14} />
        </span>
        <span className={styles.fabText}>Log Meal</span>
      </button>
    </div>
  );
}
