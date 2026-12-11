"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { useAuth } from "@/context/AuthContext";
import {
  GOALS,
  DIETS,
  BUDGETS,
  ACTIVITIES,
  sanitizeWeightInput,
  clampWeight,
  calculateStepWeight,
  convertWeightUnit,
  convertCmToFtIn,
  calculateNutritionPlan,
} from "@/lib/nutritionCalc";
import {
  CameraIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MealsTabIcon,
  SparkleIcon,
  TargetIcon,
} from "@/components/ui/Icons";
import styles from "./page.module.css";

const PENDING_ONBOARDING_KEY = "pending_onboarding_goals";
const PENDING_PLAN_SUMMARY_KEY = "pending_plan_summary";
const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.fitscan.wellness";
const TOTAL_QUESTION_STEPS = 5;

function GooglePlayTriangleIcon({ size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 3.87v16.26a1 1 0 0 0 1.5.86l13.9-8.13a1 1 0 0 0 0-1.72L6.5 3.01A1 1 0 0 0 5 3.87Z"
        fill="var(--color-primary)"
      />
    </svg>
  );
}

function WelcomeOnboardingContent() {
  const router = useRouter();
  const { isAuthenticated, loading: authLoading } = useAuth();

  const [step, setStep] = useState(0);
  const [goalType, setGoalType] = useState("fat_loss");
  const [dietType, setDietType] = useState("veg");
  const [budgetTier, setBudgetTier] = useState("moderate");
  const [activityLevel, setActivityLevel] = useState("moderate");
  const [gender, setGender] = useState("male");
  const [age, setAge] = useState(25);
  const [heightCm, setHeightCm] = useState(172);
  const [weightKg, setWeightKg] = useState(72);
  const [weightUnit, setWeightUnit] = useState("kg");
  const [weightInput, setWeightInput] = useState("72");
  const [heightUnit, setHeightUnit] = useState("cm");
  const [calculating, setCalculating] = useState(false);
  const [calcStage, setCalcStage] = useState(0);
  const [saving, setSaving] = useState(false);
  const [storageError, setStorageError] = useState("");

  const autoAdvanceTimerRef = useRef(null);
  const calcTimersRef = useRef([]);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      router.replace("/");
    }
  }, [authLoading, isAuthenticated, router]);

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
      }
      calcTimersRef.current.forEach((id) => clearTimeout(id));
      calcTimersRef.current = [];
    };
  }, []);

  const goToStep = (nextStep) => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setStep(nextStep);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const selectAndAdvance = (setter, value, nextStep) => {
    setter(value);
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
    }
    autoAdvanceTimerRef.current = setTimeout(() => {
      goToStep(nextStep);
    }, 200);
  };

  const handleCalculatePlan = () => {
    if (calculating) return;
    setCalculating(true);
    setCalcStage(0);
    calcTimersRef.current.forEach((id) => clearTimeout(id));
    calcTimersRef.current = [];

    const t1 = setTimeout(() => {
      setCalcStage(1);
      const t2 = setTimeout(() => {
        setCalcStage(2);
        const t3 = setTimeout(() => {
          setCalculating(false);
          goToStep(6);
        }, 420);
        calcTimersRef.current.push(t3);
      }, 420);
      calcTimersRef.current.push(t2);
    }, 380);
    calcTimersRef.current.push(t1);
  };

  // Weight handlers
  const handleWeightTextChange = (rawVal) => {
    const cleaned = sanitizeWeightInput(rawVal);
    setWeightInput(cleaned);
    const num = parseFloat(cleaned);
    if (!Number.isNaN(num) && num > 0) {
      const kgVal =
        weightUnit === "kg" ? num : convertWeightUnit(num, "lbs", "kg");
      setWeightKg(clampWeight(kgVal, "kg"));
    }
  };

  const handleWeightBlur = () => {
    const num = parseFloat(weightInput);
    if (weightUnit === "kg") {
      const clamped = clampWeight(
        Number.isNaN(num) || num <= 0 ? weightKg : num,
        "kg"
      );
      setWeightKg(clamped);
      setWeightInput(String(clamped));
    } else {
      const fallbackLbs = convertWeightUnit(weightKg, "kg", "lbs");
      const clamped = clampWeight(
        Number.isNaN(num) || num <= 0 ? fallbackLbs : num,
        "lbs"
      );
      setWeightKg(convertWeightUnit(clamped, "lbs", "kg"));
      setWeightInput(String(clamped));
    }
  };

  const stepWeight = (delta = 0.5) => {
    const current = parseFloat(weightInput);
    const effective =
      !Number.isNaN(current) && current > 0
        ? current
        : weightUnit === "kg"
          ? weightKg
          : convertWeightUnit(weightKg, "kg", "lbs");
    const stepped = calculateStepWeight(effective, delta, weightUnit);
    if (weightUnit === "kg") {
      setWeightKg(stepped);
      setWeightInput(String(stepped));
    } else {
      setWeightKg(convertWeightUnit(stepped, "lbs", "kg"));
      setWeightInput(String(stepped));
    }
  };

  const handleWeightUnitToggle = (targetUnit) => {
    if (targetUnit === weightUnit) return;
    const parsed = parseFloat(weightInput);
    if (targetUnit === "lbs") {
      const currentKg =
        !Number.isNaN(parsed) && parsed > 0
          ? clampWeight(parsed, "kg")
          : weightKg;
      setWeightKg(currentKg);
      setWeightInput(String(convertWeightUnit(currentKg, "kg", "lbs")));
      setWeightUnit("lbs");
    } else {
      const currentLbs =
        !Number.isNaN(parsed) && parsed > 0
          ? clampWeight(parsed, "lbs")
          : convertWeightUnit(weightKg, "kg", "lbs");
      const kgVal = clampWeight(
        convertWeightUnit(currentLbs, "lbs", "kg"),
        "kg"
      );
      setWeightKg(kgVal);
      setWeightInput(String(kgVal));
      setWeightUnit("kg");
    }
  };

  // Height handlers
  const { feet, inches } = convertCmToFtIn(heightCm);

  const handleHeightFtChange = (newFt, newIn) => {
    const ft = Math.max(3, Math.min(7, parseInt(newFt, 10) || 0));
    const inc = Math.max(0, Math.min(11, parseInt(newIn, 10) || 0));
    setHeightCm(Math.max(100, Math.min(240, Math.round(ft * 30.48 + inc * 2.54))));
  };

  const stepHeight = (delta) => {
    setHeightCm((prev) => Math.max(100, Math.min(240, Number(prev) + delta)));
  };

  const stepFeet = (delta) => {
    handleHeightFtChange(Math.max(3, Math.min(7, feet + delta)), inches);
  };

  const stepInches = (delta) => {
    const clamped = Math.max(36, Math.min(95, feet * 12 + inches + delta));
    handleHeightFtChange(Math.floor(clamped / 12), clamped % 12);
  };

  const stepAge = (delta) => {
    setAge((prev) => Math.max(12, Math.min(99, Number(prev) + delta)));
  };

  const calcResults = useMemo(
    () =>
      calculateNutritionPlan({
        goalType,
        weightKg,
        heightCm,
        age,
        gender,
        activityLevel,
      }),
    [weightKg, heightCm, age, gender, activityLevel, goalType]
  );

  const handleSavePlanAndContinue = (initialSignUp = true) => {
    if (saving) return;
    setSaving(true);
    setStorageError("");
    try {
      const parsedInput = parseFloat(weightInput);
      const finalKg =
        weightUnit === "kg"
          ? !Number.isNaN(parsedInput) && parsedInput > 0
            ? parsedInput
            : weightKg
          : !Number.isNaN(parsedInput) && parsedInput > 0
            ? convertWeightUnit(parsedInput, "lbs", "kg")
            : weightKg;
      const clampedKg = clampWeight(finalKg, "kg");

      const payload = {
        goal_type: goalType,
        diet_type: dietType,
        budget_tier: budgetTier,
        activity_level: activityLevel,
        age: parseInt(age, 10) || 25,
        gender,
        height_cm: parseFloat(heightCm) || 170,
        weight_kg: clampedKg,
      };

      const summary = {
        target: calcResults.target,
        proteinG: calcResults.proteinG,
        carbsG: calcResults.carbsG,
        fatG: calcResults.fatG,
        goalLabel: calcResults.goalLabel,
      };

      localStorage.setItem(PENDING_ONBOARDING_KEY, JSON.stringify(payload));
      localStorage.setItem(PENDING_PLAN_SUMMARY_KEY, JSON.stringify(summary));

      router.push(initialSignUp ? "/login?signup=1&from=welcome" : "/login?from=welcome");
    } catch (err) {
      console.warn("Failed to persist onboarding plan:", err);
      setStorageError(
        "We had trouble saving your onboarding plan locally. Please try again."
      );
      setSaving(false);
    }
  };

  const handleSignInFromWelcome = () => {
    try {
      localStorage.removeItem(PENDING_ONBOARDING_KEY);
      localStorage.removeItem(PENDING_PLAN_SUMMARY_KEY);
    } catch {
      // Ignore storage cleanup errors
    }
    router.push("/login?from=welcome");
  };

  const progressPct =
    step === 0
      ? 0
      : step >= 6
        ? 100
        : Math.round((step / TOTAL_QUESTION_STEPS) * 100);

  // Self-contained SVG calorie ring geometry for Step 6 (150px diameter)
  const ringSize = 150;
  const strokeWidth = 9;
  const ringRadius = (ringSize - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * ringRadius;
  const selectedDietLabel =
    DIETS.find((d) => d.id === dietType)?.label?.toLowerCase() || "preferred";

  return (
    <main className={styles.main}>
      <div className={styles.shell}>
        {step > 0 ? (
          <header className={styles.topHeader}>
            <button
              type="button"
              className={styles.backIconBtn}
              onClick={() => !calculating && goToStep(step - 1)}
              disabled={calculating}
              aria-label="Previous step"
            >
              <ChevronLeftIcon size={20} />
            </button>

            <div className={styles.progressTrackWrap}>
              <div
                className={styles.progressTrack}
                role="progressbar"
                aria-valuenow={progressPct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={styles.progressFill}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <span className={styles.stepCounterText}>
              {step <= TOTAL_QUESTION_STEPS
                ? `${step}/${TOTAL_QUESTION_STEPS}`
                : "Plan"}
            </span>
          </header>
        ) : null}

        <div
          className={`${styles.scrollContent} ${
            step === 0 ? styles.scrollContentWelcome : ""
          }`}
        >
          <div key={step} className={styles.stepPanel}>
            {/* STEP 0: WELCOME HERO */}
            {step === 0 ? (
              <div className={styles.welcomeContainer}>
                <div className={styles.welcomeHero}>
                  <div className={styles.logoFrame}>
                    <Image
                      unoptimized
                      src="/corecontrol_logo.png"
                      alt="CoreControl Logo"
                      width={52}
                      height={52}
                      className={styles.logoImg}
                      priority
                    />
                  </div>
                  <div className={styles.eyebrowPill}>
                    <SparkleIcon size={13} color="var(--color-primary)" />
                    <span className={styles.eyebrowText}>KINETIC NUTRITION</span>
                  </div>
                  <h1 className={styles.welcomeTitle}>CoreControl</h1>
                  <p className={styles.welcomeSubtitle}>
                    Personalized nutrition, budget-smart meal plans, and daily
                    macro &amp; streak insights.
                  </p>
                </div>

                <div className={styles.featureList}>
                  <div className={styles.featureRow}>
                    <div className={styles.featureIconBox}>
                      <TargetIcon size={18} color="var(--color-primary)" />
                    </div>
                    <div className={styles.featureTextCol}>
                      <h2 className={styles.featureTitle}>Smart Macro &amp; Streak Insights</h2>
                      <p className={styles.featureDesc}>
                        Track daily calories, macro balance, streaks, and weight
                        trends in one place.
                      </p>
                    </div>
                  </div>

                  <div className={styles.featureRow}>
                    <div className={styles.featureIconBox}>
                      <MealsTabIcon size={18} color="var(--color-primary)" />
                    </div>
                    <div className={styles.featureTextCol}>
                      <h2 className={styles.featureTitle}>Tailored Meal Plans</h2>
                      <p className={styles.featureDesc}>
                        Indian &amp; global recipes calibrated to your budget and
                        protein goals.
                      </p>
                    </div>
                  </div>

                  <div className={styles.featureRow}>
                    <div className={styles.featureIconBox}>
                      <CameraIcon size={18} color="var(--color-primary)" />
                    </div>
                    <div className={styles.featureTextCol}>
                      <h2 className={styles.featureTitle}>
                        Instant Meal Scanning
                      </h2>
                      <p className={styles.featureDesc}>
                        Snap a photo or type what you ate for accurate calorie
                        &amp; macro tracking.
                      </p>
                    </div>
                  </div>

                  <a
                    href={PLAY_STORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.playStoreCard}
                  >
                    <div className={styles.playStoreIconBox}>
                      <GooglePlayTriangleIcon size={18} />
                    </div>
                    <div className={styles.playStoreTextCol}>
                      <div className={styles.playStoreTitle}>
                        Get the Android App
                      </div>
                      <div className={styles.playStoreSub}>
                        Download on Google Play for a more personalized experience
                      </div>
                    </div>
                    <ChevronRightIcon
                      size={18}
                      color="var(--color-primary)"
                    />
                  </a>
                </div>

                <div className={styles.welcomeActions}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => goToStep(1)}
                  >
                    Get Started
                  </button>

                  <button
                    type="button"
                    className={styles.secondaryLinkBtn}
                    onClick={handleSignInFromWelcome}
                  >
                    <span>Already have an account?</span>
                    <span className={styles.secondaryLinkHighlight}>
                      Sign in
                    </span>
                  </button>
                </div>
              </div>
            ) : null}

            {/* STEP 1: PRIMARY GOAL */}
            {step === 1 ? (
              <div className={styles.questionWrap}>
                <h1 className={styles.questionTitle}>
                  What is your primary goal?
                </h1>
                <p className={styles.questionSubtitle}>
                  We will calibrate your daily calories and protein around this
                  target.
                </p>

                <div className={styles.optionsList}>
                  {GOALS.map((g) => {
                    const active = goalType === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        className={`${styles.optionCard} ${
                          active ? styles.optionCardActive : ""
                        }`}
                        onClick={() => selectAndAdvance(setGoalType, g.id, 2)}
                        aria-pressed={active}
                      >
                        <div className={styles.optionTopRow}>
                          <span
                            className={`${styles.optionTitle} ${
                              active ? styles.optionTitleActive : ""
                            }`}
                          >
                            {g.label}
                          </span>
                          {active ? (
                            <span className={styles.checkCircleBadge}>
                              <CheckIcon size={12} color="#FFFFFF" />
                            </span>
                          ) : null}
                        </div>
                        <span
                          className={`${styles.tagPill} ${
                            active ? styles.tagPillActive : ""
                          }`}
                        >
                          {g.tag}
                        </span>
                        <span className={styles.optionDesc}>{g.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* STEP 2: DIET PREFERENCE */}
            {step === 2 ? (
              <div className={styles.questionWrap}>
                <h1 className={styles.questionTitle}>
                  How do you prefer to eat?
                </h1>
                <p className={styles.questionSubtitle}>
                  Every meal suggestion and AI recipe will respect your dietary
                  preference.
                </p>

                <div className={styles.optionsList}>
                  {DIETS.map((d) => {
                    const active = dietType === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        className={`${styles.optionCard} ${
                          active ? styles.optionCardActive : ""
                        }`}
                        onClick={() => selectAndAdvance(setDietType, d.id, 3)}
                        aria-pressed={active}
                      >
                        <div className={styles.optionTopRow}>
                          <span
                            className={`${styles.optionTitle} ${
                              active ? styles.optionTitleActive : ""
                            }`}
                          >
                            {d.label}
                          </span>
                          {active ? (
                            <span className={styles.checkCircleBadge}>
                              <CheckIcon size={12} color="#FFFFFF" />
                            </span>
                          ) : null}
                        </div>
                        <span className={styles.optionDesc}>{d.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* STEP 3: DAILY BUDGET */}
            {step === 3 ? (
              <div className={styles.questionWrap}>
                <h1 className={styles.questionTitle}>
                  What is your daily meal budget?
                </h1>
                <p className={styles.questionSubtitle}>
                  We tailor ingredient choices to fit your everyday food
                  spending.
                </p>

                <div className={styles.optionsList}>
                  {BUDGETS.map((b) => {
                    const active = budgetTier === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        className={`${styles.optionCard} ${
                          active ? styles.optionCardActive : ""
                        }`}
                        onClick={() => selectAndAdvance(setBudgetTier, b.id, 4)}
                        aria-pressed={active}
                      >
                        <div className={styles.optionTopRow}>
                          <span
                            className={`${styles.optionTitle} ${
                              active ? styles.optionTitleActive : ""
                            }`}
                          >
                            {b.label}
                          </span>
                          <div className={styles.optionTopRight}>
                            <span
                              className={`${styles.tagPill} ${
                                styles.tagPillInline
                              } ${active ? styles.tagPillActive : ""}`}
                            >
                              {b.cost}
                            </span>
                            {active ? (
                              <span className={styles.checkCircleBadge}>
                                <CheckIcon size={12} color="#FFFFFF" />
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <span className={styles.optionDesc}>{b.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* STEP 4: ACTIVITY LEVEL */}
            {step === 4 ? (
              <div className={styles.questionWrap}>
                <h1 className={styles.questionTitle}>
                  How active is your typical week?
                </h1>
                <p className={styles.questionSubtitle}>
                  This helps estimate your daily energy burn accurately.
                </p>

                <div className={styles.optionsList}>
                  {ACTIVITIES.map((a) => {
                    const active = activityLevel === a.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        className={`${styles.optionCard} ${
                          active ? styles.optionCardActive : ""
                        }`}
                        onClick={() =>
                          selectAndAdvance(setActivityLevel, a.id, 5)
                        }
                        aria-pressed={active}
                      >
                        <div className={styles.optionTopRow}>
                          <span
                            className={`${styles.optionTitle} ${
                              active ? styles.optionTitleActive : ""
                            }`}
                          >
                            {a.title}
                          </span>
                          <div className={styles.optionTopRight}>
                            <span
                              className={`${styles.tagPill} ${
                                styles.tagPillInline
                              } ${active ? styles.tagPillActive : ""}`}
                            >
                              {a.schedule}
                            </span>
                            {active ? (
                              <span className={styles.checkCircleBadge}>
                                <CheckIcon size={12} color="#FFFFFF" />
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <span className={styles.optionDesc}>{a.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* STEP 5: BODY PROFILE */}
            {step === 5 ? (
              <div className={styles.questionWrap}>
                <h1 className={styles.questionTitle}>Tell us about yourself</h1>
                <p className={styles.questionSubtitle}>
                  Used solely to compute your personalized calorie &amp; macro
                  targets.
                </p>

                <div className={styles.metricsCard}>
                  {/* Biological Sex */}
                  <div className={styles.metricBlock}>
                    <span className={styles.fieldLabel}>Biological Sex</span>
                    <div className={styles.genderRow}>
                      {["male", "female"].map((g) => {
                        const active = gender === g;
                        const label = g === "male" ? "Male" : "Female";
                        return (
                          <button
                            key={g}
                            type="button"
                            className={`${styles.genderBtn} ${
                              active ? styles.genderBtnActive : ""
                            }`}
                            onClick={() => setGender(g)}
                            aria-pressed={active}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Age */}
                  <div className={styles.metricBlock}>
                    <span className={styles.fieldLabel}>Age</span>
                    <div className={styles.stepperControl}>
                      <button
                        type="button"
                        className={styles.stepperBtn}
                        onClick={() => stepAge(-1)}
                        aria-label="Decrease age"
                      >
                        -
                      </button>
                      <div className={styles.stepperValWrap}>
                        <span className={styles.stepperValText}>{age}</span>
                        <span className={styles.stepperUnit}>yrs</span>
                      </div>
                      <button
                        type="button"
                        className={styles.stepperBtn}
                        onClick={() => stepAge(1)}
                        aria-label="Increase age"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Height */}
                  <div className={styles.metricBlock}>
                    <div className={styles.metricHeaderRow}>
                      <span className={styles.fieldLabel}>Height</span>
                      <div className={styles.unitToggleGroup}>
                        {["cm", "ft"].map((u) => (
                          <button
                            key={u}
                            type="button"
                            className={`${styles.unitBtn} ${
                              heightUnit === u ? styles.unitBtnActive : ""
                            }`}
                            onClick={() => setHeightUnit(u)}
                            aria-pressed={heightUnit === u}
                          >
                            {u === "cm" ? "cm" : "ft / in"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {heightUnit === "cm" ? (
                      <div className={styles.stepperControl}>
                        <button
                          type="button"
                          className={styles.stepperBtn}
                          onClick={() => stepHeight(-1)}
                          aria-label="Decrease height"
                        >
                          -
                        </button>
                        <div className={styles.stepperValWrap}>
                          <span className={styles.stepperValText}>
                            {heightCm}
                          </span>
                          <span className={styles.stepperUnit}>cm</span>
                        </div>
                        <button
                          type="button"
                          className={styles.stepperBtn}
                          onClick={() => stepHeight(1)}
                          aria-label="Increase height"
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <div className={styles.ftInRow}>
                        <div className={styles.ftInCol}>
                          <button
                            type="button"
                            className={styles.miniBtn}
                            onClick={() => stepFeet(-1)}
                            aria-label="Decrease feet"
                          >
                            -
                          </button>
                          <span className={styles.stepperValText}>
                            {feet} ft
                          </span>
                          <button
                            type="button"
                            className={styles.miniBtn}
                            onClick={() => stepFeet(1)}
                            aria-label="Increase feet"
                          >
                            +
                          </button>
                        </div>
                        <div className={styles.ftInCol}>
                          <button
                            type="button"
                            className={styles.miniBtn}
                            onClick={() => stepInches(-1)}
                            aria-label="Decrease inches"
                          >
                            -
                          </button>
                          <span className={styles.stepperValText}>
                            {inches} in
                          </span>
                          <button
                            type="button"
                            className={styles.miniBtn}
                            onClick={() => stepInches(1)}
                            aria-label="Increase inches"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Weight */}
                  <div className={styles.metricBlock}>
                    <div className={styles.metricHeaderRow}>
                      <label
                        htmlFor="welcome-weight-input"
                        className={styles.fieldLabel}
                      >
                        Current Weight
                      </label>
                      <div className={styles.unitToggleGroup}>
                        {["kg", "lbs"].map((u) => (
                          <button
                            key={u}
                            type="button"
                            className={`${styles.unitBtn} ${
                              weightUnit === u ? styles.unitBtnActive : ""
                            }`}
                            onClick={() => handleWeightUnitToggle(u)}
                            aria-pressed={weightUnit === u}
                          >
                            {u}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className={styles.stepperControl}>
                      <button
                        type="button"
                        className={styles.stepperBtn}
                        onClick={() => stepWeight(-0.5)}
                        aria-label="Decrease weight"
                      >
                        -
                      </button>
                      <div className={styles.stepperValWrap}>
                        <input
                          id="welcome-weight-input"
                          type="text"
                          inputMode="decimal"
                          className={styles.weightInput}
                          value={weightInput}
                          onChange={(e) => handleWeightTextChange(e.target.value)}
                          onBlur={handleWeightBlur}
                          maxLength={5}
                          aria-label={`Current weight in ${weightUnit}`}
                        />
                        <span className={styles.stepperUnit}>{weightUnit}</span>
                      </div>
                      <button
                        type="button"
                        className={styles.stepperBtn}
                        onClick={() => stepWeight(0.5)}
                        aria-label="Increase weight"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={handleCalculatePlan}
                  disabled={calculating}
                >
                  {calculating ? "Preparing Your Plan..." : "Calculate My Plan"}
                </button>

                {calculating ? (
                  <div
                    className={styles.calcProcessingCard}
                    aria-live="polite"
                  >
                    {[
                      "Analyzing your body metrics",
                      "Calibrating daily calorie & macro targets",
                      "Preparing your custom meal plan",
                    ].map((label, idx) => {
                      const done = idx < calcStage;
                      const active = idx === calcStage;
                      return (
                        <div key={label} className={styles.calcStageRow}>
                          <span
                            className={`${styles.calcDot} ${
                              done
                                ? styles.calcDotDone
                                : active
                                  ? styles.calcDotActive
                                  : ""
                            }`}
                          />
                          <span
                            className={`${styles.calcStageText} ${
                              done || active ? styles.calcStageTextActive : ""
                            }`}
                          >
                            {label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* STEP 6: PERSONALIZED PLAN REVEAL */}
            {step === 6 ? (
              <div className={styles.revealWrap}>
                <div className={styles.revealHeader}>
                  <div className={styles.eyebrowPill}>
                    <SparkleIcon size={13} color="var(--color-primary)" />
                    <span className={styles.eyebrowText}>
                      {calcResults.goalLabel}
                    </span>
                  </div>
                  <h1 className={styles.revealTitle}>Your Custom Daily Plan</h1>
                  <p className={styles.revealSubtitle}>
                    Calibrated for your body metrics, {selectedDietLabel} diet,
                    and daily routine.
                  </p>
                </div>

                <div className={styles.planHeroCard}>
                  <div
                    className={styles.ringCasing}
                    role="img"
                    aria-label={`Daily calorie target: ${calcResults.target} kcal`}
                  >
                    <svg
                      width={ringSize}
                      height={ringSize}
                      viewBox={`0 0 ${ringSize} ${ringSize}`}
                      className={styles.ringSvg}
                      aria-hidden="true"
                    >
                      <circle
                        cx={ringSize / 2}
                        cy={ringSize / 2}
                        r={ringRadius}
                        stroke="var(--color-primary-light)"
                        strokeWidth={strokeWidth}
                        fill="none"
                      />
                      <circle
                        cx={ringSize / 2}
                        cy={ringSize / 2}
                        r={ringRadius}
                        stroke="var(--color-primary)"
                        strokeWidth={strokeWidth}
                        strokeDasharray={circumference}
                        strokeDashoffset={0}
                        strokeLinecap="round"
                        fill="none"
                        transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
                      />
                    </svg>
                    <div className={styles.ringInnerWell}>
                      <span className={styles.ringValueText}>
                        {Math.round(calcResults.target).toLocaleString()}
                      </span>
                      <span className={styles.ringSubText}>KCAL / DAY</span>
                    </div>
                  </div>

                  <span className={styles.planTargetCaption}>
                    DAILY CALORIE TARGET
                  </span>

                  <div className={styles.macroCardsRow}>
                    <div
                      className={`${styles.macroBox} ${styles.macroBoxProtein}`}
                    >
                      <span
                        className={`${styles.macroBoxVal} ${styles.macroValProtein}`}
                      >
                        {calcResults.proteinG}g
                      </span>
                      <span className={styles.macroBoxLabel}>Protein</span>
                    </div>
                    <div
                      className={`${styles.macroBox} ${styles.macroBoxCarbs}`}
                    >
                      <span
                        className={`${styles.macroBoxVal} ${styles.macroValCarbs}`}
                      >
                        {calcResults.carbsG}g
                      </span>
                      <span className={styles.macroBoxLabel}>Carbs</span>
                    </div>
                    <div className={`${styles.macroBox} ${styles.macroBoxFat}`}>
                      <span
                        className={`${styles.macroBoxVal} ${styles.macroValFat}`}
                      >
                        {calcResults.fatG}g
                      </span>
                      <span className={styles.macroBoxLabel}>Fat</span>
                    </div>
                  </div>
                </div>

                {storageError ? (
                  <div className={styles.errorBanner} role="alert">
                    {storageError}
                  </div>
                ) : null}

                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => handleSavePlanAndContinue(true)}
                  disabled={saving}
                >
                  {saving
                    ? "Preparing..."
                    : "Save My Plan & Create Account"}
                </button>

                <button
                  type="button"
                  className={styles.secondaryLinkBtn}
                  onClick={() => handleSavePlanAndContinue(false)}
                  disabled={saving}
                >
                  <span>Already have an account?</span>
                  <span className={styles.secondaryLinkHighlight}>Sign in</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </main>
  );
}

export default function WelcomePage() {
  return (
    <Suspense fallback={<main className={styles.main} />}>
      <WelcomeOnboardingContent />
    </Suspense>
  );
}
