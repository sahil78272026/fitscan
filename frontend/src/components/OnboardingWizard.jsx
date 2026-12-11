"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ACTIVITIES,
  BUDGETS,
  DIETS,
  GOALS,
  calculateNutritionPlan,
  calculateStepWeight,
  clampWeight,
  convertCmToFtIn,
  convertWeightUnit,
  sanitizeWeightInput,
} from "@/lib/nutritionCalc";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
} from "@/components/ui/Icons";
import styles from "./OnboardingWizard.module.css";

const getGoalName = (id) =>
  GOALS.find((item) => item.id === id)?.label.split("&")[0].trim() || "Goal";
const getDietName = (id) =>
  DIETS.find((item) => item.id === id)?.label || "Diet";
const getBudgetName = (id) =>
  BUDGETS.find((item) => item.id === id)?.label.split(" ")[0] || "Budget";

function OnboardingWizardBody({
  effectiveInitial,
  handleSave,
  handleClose,
  titleId,
}) {
  const initialWeight = effectiveInitial?.weight_kg
    ? Number(effectiveInitial.weight_kg)
    : 70;

  const [step, setStep] = useState(1);
  const [goalType, setGoalType] = useState(
    effectiveInitial?.goal_type || "fat_loss"
  );
  const [dietType, setDietType] = useState(
    effectiveInitial?.diet_type || "veg"
  );
  const [budgetTier, setBudgetTier] = useState(
    effectiveInitial?.budget_tier || "moderate"
  );
  const [activityLevel, setActivityLevel] = useState(
    effectiveInitial?.activity_level || "moderate"
  );
  const [age, setAge] = useState(
    effectiveInitial?.age ? Number(effectiveInitial.age) : 25
  );
  const [gender, setGender] = useState(effectiveInitial?.gender || "male");
  const [heightCm, setHeightCm] = useState(
    effectiveInitial?.height_cm ? Number(effectiveInitial.height_cm) : 170
  );
  const [weightKg, setWeightKg] = useState(initialWeight);
  const [weightUnit, setWeightUnit] = useState("kg");
  const [weightInput, setWeightInput] = useState(String(initialWeight));
  const [heightUnit, setHeightUnit] = useState("cm");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const bodyRef = useRef(null);
  const autoAdvanceTimerRef = useRef(null);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [step]);

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
      }
    };
  }, []);

  const scheduleStep = (nextStep) => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
    }
    autoAdvanceTimerRef.current = setTimeout(() => {
      setStep(nextStep);
    }, 160);
  };

  const handleSelectGoal = (id) => {
    setGoalType(id);
    scheduleStep(2);
  };

  const handleSelectDiet = (id) => {
    setDietType(id);
    scheduleStep(3);
  };

  const handleSelectBudget = (id) => {
    setBudgetTier(id);
    scheduleStep(4);
  };

  // Weight handlers
  const handleWeightChange = (val) => {
    if (val === "") {
      setWeightInput("");
      return;
    }
    const sanitized = sanitizeWeightInput(val);
    if (!/^[0-9]*\.?[0-9]?$/.test(sanitized)) return;
    setWeightInput(sanitized);

    const num = parseFloat(sanitized);
    if (!Number.isNaN(num) && num > 0) {
      if (weightUnit === "kg") {
        setWeightKg(Math.round(num * 10) / 10);
      } else {
        setWeightKg(convertWeightUnit(num, "lbs", "kg"));
      }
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
    const effectiveCurrent =
      !Number.isNaN(current) && current > 0
        ? current
        : weightUnit === "kg"
          ? weightKg
          : convertWeightUnit(weightKg, "kg", "lbs");
    const stepped = calculateStepWeight(effectiveCurrent, delta, weightUnit);
    if (weightUnit === "kg") {
      setWeightKg(stepped);
      setWeightInput(String(stepped));
    } else {
      setWeightKg(convertWeightUnit(stepped, "lbs", "kg"));
      setWeightInput(String(stepped));
    }
  };

  const handleUnitToggle = (targetUnit) => {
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
    setHeightCm(
      Math.max(100, Math.min(240, Math.round(ft * 30.48 + inc * 2.54)))
    );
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

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitError("");
    setSubmitting(true);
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

      await handleSave?.(payload);
    } catch (err) {
      setSubmitError(err?.message || "Failed to save onboarding goals");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.wizardContainer}>
      <div className={styles.modalHeader}>
        <div>
          <h1 id={titleId} className={styles.headerTitle}>
            Fitness Profile &amp; Goals
          </h1>
          <div className={styles.headerSub}>Step {step} of 4</div>
        </div>
        {handleClose ? (
          <button
            type="button"
            className={styles.closeBtn}
            onClick={handleClose}
            disabled={submitting}
            aria-label="Close fitness profile wizard"
          >
            <CloseIcon size={16} />
          </button>
        ) : null}
      </div>

      <div className={styles.progressSection}>
        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-valuenow={(step / 4) * 100}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={styles.progressFill}
            style={{ width: `${(step / 4) * 100}%` }}
          />
        </div>
        <div className={styles.stepLabelsRow}>
          <button
            type="button"
            onClick={() => step > 1 && setStep(1)}
            disabled={step <= 1}
            className={`${styles.stepTab} ${
              step === 1 ? styles.stepTabActive : ""
            } ${step > 1 ? `${styles.stepTabCompleted} ${styles.stepTabClickable}` : ""}`}
          >
            {step > 1 ? `1. ${getGoalName(goalType)}` : "1. Goal"}
          </button>

          <button
            type="button"
            onClick={() => step > 2 && setStep(2)}
            disabled={step <= 2}
            className={`${styles.stepTab} ${
              step === 2 ? styles.stepTabActive : ""
            } ${step > 2 ? `${styles.stepTabCompleted} ${styles.stepTabClickable}` : ""}`}
          >
            {step > 2 ? `2. ${getDietName(dietType)}` : "2. Diet"}
          </button>

          <button
            type="button"
            onClick={() => step > 3 && setStep(3)}
            disabled={step <= 3}
            className={`${styles.stepTab} ${
              step === 3 ? styles.stepTabActive : ""
            } ${step > 3 ? `${styles.stepTabCompleted} ${styles.stepTabClickable}` : ""}`}
          >
            {step > 3 ? `3. ${getBudgetName(budgetTier)}` : "3. Budget"}
          </button>

          <span
            className={`${styles.stepTab} ${
              step === 4 ? styles.stepTabActive : ""
            }`}
          >
            4. Profile
          </span>
        </div>
      </div>

      <div ref={bodyRef} className={styles.wizardBody}>
        {/* STEP 1: GOALS */}
        {step === 1 ? (
          <div className={styles.stepSlide}>
            <h2 className={styles.screenTitle}>
              What is your primary fitness goal?
            </h2>
            <p className={styles.screenSubtitle}>
              Your daily calorie and macronutrient targets will align with this
              objective.
            </p>
            <div className={styles.cardList}>
              {GOALS.map((g) => {
                const isSelected = goalType === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    className={`${styles.cardItem} ${
                      isSelected ? styles.cardItemActive : ""
                    }`}
                    onClick={() => handleSelectGoal(g.id)}
                    aria-pressed={isSelected}
                  >
                    <div className={styles.cardTopRow}>
                      <span
                        className={`${styles.cardLabel} ${
                          isSelected ? styles.cardLabelActive : ""
                        }`}
                      >
                        {g.label}
                      </span>
                      <span
                        className={`${styles.cardTag} ${
                          isSelected ? styles.cardTagActive : ""
                        }`}
                      >
                        {g.tag}
                      </span>
                    </div>
                    <p className={styles.cardDesc}>{g.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* STEP 2: DIET */}
        {step === 2 ? (
          <div className={styles.stepSlide}>
            <h2 className={styles.screenTitle}>
              What is your dietary preference?
            </h2>
            <p className={styles.screenSubtitle}>
              Meal plans and recommendations will only include foods compatible
              with your choice.
            </p>
            <div className={styles.cardList}>
              {DIETS.map((d) => {
                const isSelected = dietType === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={`${styles.cardItem} ${
                      isSelected ? styles.cardItemActive : ""
                    }`}
                    onClick={() => handleSelectDiet(d.id)}
                    aria-pressed={isSelected}
                  >
                    <div className={styles.cardTopRow}>
                      <span
                        className={`${styles.cardLabel} ${
                          isSelected ? styles.cardLabelActive : ""
                        }`}
                      >
                        {d.label}
                      </span>
                      {isSelected ? (
                        <CheckIcon size={16} color="var(--color-primary)" />
                      ) : null}
                    </div>
                    <p className={styles.cardDesc}>{d.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* STEP 3: BUDGET */}
        {step === 3 ? (
          <div className={styles.stepSlide}>
            <h2 className={styles.screenTitle}>
              Select your daily grocery budget
            </h2>
            <p className={styles.screenSubtitle}>
              We will tailor recipes and ingredients to fit your everyday
              spending range.
            </p>
            <div className={styles.cardList}>
              {BUDGETS.map((b) => {
                const isSelected = budgetTier === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    className={`${styles.cardItem} ${
                      isSelected ? styles.cardItemActive : ""
                    }`}
                    onClick={() => handleSelectBudget(b.id)}
                    aria-pressed={isSelected}
                  >
                    <div className={styles.cardTopRow}>
                      <span
                        className={`${styles.cardLabel} ${
                          isSelected ? styles.cardLabelActive : ""
                        }`}
                      >
                        {b.label}
                      </span>
                      <span
                        className={`${styles.cardTag} ${
                          isSelected ? styles.cardTagActive : ""
                        }`}
                      >
                        {b.cost}
                      </span>
                    </div>
                    <p className={styles.cardDesc}>{b.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* STEP 4: BODY PROFILE & ACTIVITY */}
        {step === 4 ? (
          <div className={styles.stepSlide}>
            <h2 className={styles.screenTitle}>Your Body Profile &amp; Activity</h2>
            <p className={styles.screenSubtitle}>
              Used to compute your daily energy expenditure and precision macro
              targets.
            </p>

            {/* Biological Sex & Age */}
            <div className={styles.metricCard}>
              <h3 className={styles.cardSectionTitle}>Biological Sex &amp; Age</h3>

              <div className={styles.genderRow}>
                {["male", "female"].map((g) => {
                  const active = gender === g;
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
                      {g === "male" ? "Male" : "Female"}
                    </button>
                  );
                })}
              </div>

              <div className={styles.stepperRowBetween}>
                <label
                  htmlFor="wizard-age-input"
                  className={styles.inputFieldLabel}
                >
                  Age
                </label>
                <div className={styles.stepperControl}>
                  <button
                    type="button"
                    className={styles.stepperBtn}
                    onClick={() => stepAge(-1)}
                    aria-label="Decrease age"
                  >
                    -
                  </button>
                  <div className={styles.stepperValWrapper}>
                    <input
                      id="wizard-age-input"
                      type="number"
                      className={styles.stepperInput}
                      value={age}
                      onChange={(e) => {
                        setAge(
                          Math.max(
                            12,
                            Math.min(99, parseInt(e.target.value, 10) || 25)
                          )
                        );
                      }}
                      min={12}
                      max={99}
                    />
                    <span className={styles.stepperUnit}>years</span>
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
            </div>

            {/* Height & Current Weight */}
            <div className={styles.metricCard}>
              <h3 className={styles.cardSectionTitle}>
                Height &amp; Current Weight
              </h3>

              <div className={styles.metricSubSection}>
                <div className={styles.metricHeaderRow}>
                  <label
                    htmlFor="wizard-weight-input"
                    className={styles.inputFieldLabel}
                  >
                    Current Weight
                  </label>
                  <div className={styles.unitToggleGroup}>
                    {["kg", "lbs"].map((u) => (
                      <button
                        key={u}
                        type="button"
                        className={`${styles.unitToggleBtn} ${
                          weightUnit === u ? styles.unitToggleBtnActive : ""
                        }`}
                        onClick={() => handleUnitToggle(u)}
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
                  <div className={styles.stepperValWrapper}>
                    <input
                      id="wizard-weight-input"
                      type="text"
                      inputMode="decimal"
                      className={styles.stepperInput}
                      value={weightInput}
                      onChange={(e) => handleWeightChange(e.target.value)}
                      onBlur={handleWeightBlur}
                      maxLength={5}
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

              <div
                className={`${styles.metricSubSection} ${styles.metricSubSectionSpaced}`}
              >
                <div className={styles.metricHeaderRow}>
                  <label
                    htmlFor="wizard-height-input"
                    className={styles.inputFieldLabel}
                  >
                    Height
                  </label>
                  <div className={styles.unitToggleGroup}>
                    {["cm", "ft"].map((u) => (
                      <button
                        key={u}
                        type="button"
                        className={`${styles.unitToggleBtn} ${
                          heightUnit === u ? styles.unitToggleBtnActive : ""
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
                    <div className={styles.stepperValWrapper}>
                      <input
                        id="wizard-height-input"
                        type="number"
                        className={styles.stepperInput}
                        value={heightCm}
                        onChange={(e) =>
                          setHeightCm(
                            Math.max(
                              100,
                              Math.min(240, parseInt(e.target.value, 10) || 170)
                            )
                          )
                        }
                        min={100}
                        max={240}
                      />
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
                        className={styles.stepperMiniBtn}
                        onClick={() => stepFeet(-1)}
                        aria-label="Decrease feet"
                      >
                        -
                      </button>
                      <div className={styles.stepperValWrapper}>
                        <input
                          type="number"
                          className={styles.ftInput}
                          value={feet}
                          onChange={(e) =>
                            handleHeightFtChange(e.target.value, inches)
                          }
                          min={3}
                          max={7}
                          aria-label="Height feet"
                        />
                        <span className={styles.stepperUnit}>ft</span>
                      </div>
                      <button
                        type="button"
                        className={styles.stepperMiniBtn}
                        onClick={() => stepFeet(1)}
                        aria-label="Increase feet"
                      >
                        +
                      </button>
                    </div>

                    <div className={styles.ftInCol}>
                      <button
                        type="button"
                        className={styles.stepperMiniBtn}
                        onClick={() => stepInches(-1)}
                        aria-label="Decrease inches"
                      >
                        -
                      </button>
                      <div className={styles.stepperValWrapper}>
                        <input
                          type="number"
                          className={styles.ftInput}
                          value={inches}
                          onChange={(e) =>
                            handleHeightFtChange(feet, e.target.value)
                          }
                          min={0}
                          max={11}
                          aria-label="Height inches"
                        />
                        <span className={styles.stepperUnit}>in</span>
                      </div>
                      <button
                        type="button"
                        className={styles.stepperMiniBtn}
                        onClick={() => stepInches(1)}
                        aria-label="Increase inches"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Weekly Activity Level */}
            <div className={styles.metricCard}>
              <h3 className={styles.cardSectionTitle}>Weekly Activity Level</h3>
              <p className={styles.cardSectionSub}>
                Select the category matching your average weekly exercise
              </p>

              <div className={styles.activityList}>
                {ACTIVITIES.map((act) => {
                  const isSelected = activityLevel === act.id;
                  return (
                    <button
                      key={act.id}
                      type="button"
                      className={`${styles.activityItem} ${
                        isSelected ? styles.activityItemActive : ""
                      }`}
                      onClick={() => setActivityLevel(act.id)}
                      aria-pressed={isSelected}
                    >
                      <div className={styles.activityTopRow}>
                        <span
                          className={`${styles.activityTitle} ${
                            isSelected ? styles.activityTitleActive : ""
                          }`}
                        >
                          {act.title}
                        </span>
                        <span className={styles.activityRight}>
                          <span
                            className={`${styles.activityPill} ${
                              isSelected ? styles.activityPillActive : ""
                            }`}
                          >
                            {act.schedule}
                          </span>
                          {isSelected ? (
                            <CheckIcon size={14} color="var(--color-primary)" />
                          ) : null}
                        </span>
                      </div>
                      <span className={styles.activityDesc}>{act.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Nutrition Target Preview */}
            <div className={styles.previewBox}>
              <div className={styles.previewTopRow}>
                <span className={styles.previewHeading}>
                  Estimated Daily Target
                </span>
                <span className={styles.previewGoalBadge}>
                  {calcResults.goalLabel}
                </span>
              </div>

              <div className={styles.previewCalorieVal}>
                {calcResults.target.toLocaleString()}{" "}
                <span className={styles.previewCalorieUnit}>kcal / day</span>
              </div>

              <div className={styles.macroSplitRow}>
                <div className={styles.macroSplitItem}>
                  <span
                    className={`${styles.macroSplitNum} ${styles.macroProtein}`}
                  >
                    {calcResults.proteinG}g
                  </span>
                  <span className={styles.macroSplitLabel}>Protein</span>
                </div>
                <div className={styles.macroDivider} />
                <div className={styles.macroSplitItem}>
                  <span
                    className={`${styles.macroSplitNum} ${styles.macroCarbs}`}
                  >
                    {calcResults.carbsG}g
                  </span>
                  <span className={styles.macroSplitLabel}>Carbs</span>
                </div>
                <div className={styles.macroDivider} />
                <div className={styles.macroSplitItem}>
                  <span className={`${styles.macroSplitNum} ${styles.macroFat}`}>
                    {calcResults.fatG}g
                  </span>
                  <span className={styles.macroSplitLabel}>Fat</span>
                </div>
              </div>
            </div>

            <div className={styles.legalDisclaimerBox}>
              <strong>Health &amp; Medical Disclaimer:</strong> CoreControl
              generates AI meal suggestions and macro estimates for general
              wellness and educational purposes only. Consult a healthcare
              professional before beginning any diet program.
            </div>

            {submitError ? (
              <div className={styles.errorBanner} role="alert">
                {submitError}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Bottom Bar */}
      <div className={styles.bottomBar}>
        {step > 1 ? (
          <button
            type="button"
            className={styles.backBtn}
            onClick={() => setStep(step - 1)}
            disabled={submitting}
          >
            <ChevronLeftIcon size={16} />
            <span>Back</span>
          </button>
        ) : (
          <div className={styles.spacer} />
        )}

        {step < 4 ? (
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => setStep(step + 1)}
          >
            <span>Continue</span>
            <ChevronRightIcon size={16} color="var(--color-text-on-primary)" />
          </button>
        ) : (
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={handleSubmit}
            disabled={submitting}
          >
            {submitting ? (
              <>
                <span className={styles.spinner} aria-hidden="true" />
                <span>Saving Goals...</span>
              </>
            ) : (
              "Save Goals & Continue"
            )}
          </button>
        )}
      </div>
    </div>
  );
}

export default function OnboardingWizard({
  isOpen = true,
  visible = true,
  initialSettings,
  initialGoals,
  onComplete,
  onSave,
  onCancel,
  onClose,
}) {
  const open = Boolean(isOpen && visible);
  const effectiveInitial = initialSettings ?? initialGoals;
  const handleSave = onComplete ?? onSave;
  const handleClose = onCancel ?? onClose;

  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Fallback in non-DOM environments
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  const handleBackdropClick = (e) => {
    if (!handleClose) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    const clickedOutside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    if (clickedOutside) {
      handleClose();
    }
  };

  const settingsKey = JSON.stringify({
    g: effectiveInitial?.goal_type || "",
    d: effectiveInitial?.diet_type || "",
    b: effectiveInitial?.budget_tier || "",
    a: effectiveInitial?.activity_level || "",
    w: effectiveInitial?.weight_kg || "",
    h: effectiveInitial?.height_cm || "",
    age: effectiveInitial?.age || "",
    sex: effectiveInitial?.gender || "",
  });

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={() => handleClose?.()}
      onClick={handleBackdropClick}
    >
      <OnboardingWizardBody
        key={settingsKey}
        effectiveInitial={effectiveInitial}
        handleSave={handleSave}
        handleClose={handleClose}
        titleId={titleId}
      />
    </dialog>
  );
}
