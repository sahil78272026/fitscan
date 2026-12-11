/**
 * Pure Nutrition & Profile Calculation Utilities
 * Ported 1:1 from mobile/src/components/OnboardingModal.js & WelcomeOnboardingScreen.js.
 */

export const GOALS = [
  {
    id: "fat_loss",
    label: "Fat Loss & Conditioning",
    tag: "20% Deficit • High Protein",
    desc: "Burn body fat while preserving lean muscle mass and optimizing definition.",
  },
  {
    id: "muscle_building",
    label: "Muscle Building & Hypertrophy",
    tag: "12% Surplus • High Protein",
    desc: "Build lean muscle mass and increase recovery capacity with surplus protein.",
  },
  {
    id: "weight_loss",
    label: "Steady Weight Loss",
    tag: "15% Deficit • Moderate Protein",
    desc: "Consistent caloric deficit designed for sustainable weekly scale reduction.",
  },
  {
    id: "muscle_maintain",
    label: "Maintenance & Athletic Tone",
    tag: "Energy Balance • Balanced Macros",
    desc: "Maintain current body weight, improve stamina, and boost daily energy.",
  },
];

export const DIETS = [
  {
    id: "veg",
    label: "Vegetarian",
    desc: "Plant foods, lentils, dairy, and legumes.",
  },
  {
    id: "non_veg",
    label: "Non-Vegetarian",
    desc: "Chicken, fish, eggs, dairy, and wholesome plant staples.",
  },
  {
    id: "eggetarian",
    label: "Eggetarian",
    desc: "Vegetarian meals supplemented with whole eggs.",
  },
  {
    id: "vegan",
    label: "Vegan",
    desc: "100% plant-based with zero animal products or dairy.",
  },
];

export const BUDGETS = [
  {
    id: "low_budget",
    label: "Pocket Friendly",
    cost: "₹100–140 / day",
    desc: "Affordable staples: Chana, rajma, eggs, rice, and seasonal produce.",
  },
  {
    id: "moderate",
    label: "Balanced Moderate",
    cost: "₹180–250 / day",
    desc: "Everyday variety: Paneer, oats, milk, tofu, and fresh chicken.",
  },
  {
    id: "flexible",
    label: "Performance & Gourmet",
    cost: "₹300+ / day",
    desc: "Premium selection: Whey isolate, salmon, nuts, seeds, and avocados.",
  },
];

export const ACTIVITIES = [
  {
    id: "sedentary",
    title: "Sedentary",
    schedule: "0–1 workouts/wk",
    desc: "Desk job, little to no structured exercise.",
  },
  {
    id: "light",
    title: "Lightly Active",
    schedule: "1–2 workouts/wk",
    desc: "Light weekly workouts or daily brisk walking.",
  },
  {
    id: "moderate",
    title: "Moderately Active",
    schedule: "3–5 workouts/wk",
    desc: "Regular gym sessions, running, or sport activities.",
  },
  {
    id: "very_active",
    title: "Very Active",
    schedule: "6+ workouts/wk",
    desc: "Daily intense training, heavy lifting, or athlete workload.",
  },
];

export const ACTIVITY_MULTIPLIERS = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very_active: 1.725,
};

export const GOAL_PROFILES = {
  fat_loss: {
    calorieMult: 0.8,
    proteinPerKg: 2.2,
    fatPct: 0.32,
    label: "Fat Loss (-20%)",
  },
  weight_loss: {
    calorieMult: 0.85,
    proteinPerKg: 2.0,
    fatPct: 0.3,
    label: "Weight Loss (-15%)",
  },
  muscle_building: {
    calorieMult: 1.12,
    proteinPerKg: 2.2,
    fatPct: 0.25,
    label: "Muscle Building (+12%)",
  },
  muscle_maintain: {
    calorieMult: 1.0,
    proteinPerKg: 1.8,
    fatPct: 0.28,
    label: "Maintenance",
  },
};

export const sanitizeWeightInput = (val) => {
  if (val === "" || val === null || val === undefined) return "";
  if (typeof val !== "string") val = String(val);
  let cleaned = val.replace(/[^0-9.]/g, "");
  const parts = cleaned.split(".");
  if (parts.length > 2) {
    cleaned = parts[0] + "." + parts.slice(1).join("");
  }
  const dotIndex = cleaned.indexOf(".");
  if (dotIndex !== -1 && cleaned.length > dotIndex + 2) {
    cleaned = cleaned.slice(0, dotIndex + 2);
  }
  return cleaned;
};

export const clampWeight = (val, unit = "kg") => {
  const num = parseFloat(val);
  if (unit === "kg") {
    const defaultKg = 70.0;
    const validNum = Number.isNaN(num) || num <= 0 ? defaultKg : num;
    const clamped = Math.max(30, Math.min(250, validNum));
    return Math.round(clamped * 10) / 10;
  }
  const defaultLbs = 154.3;
  const validNum = Number.isNaN(num) || num <= 0 ? defaultLbs : num;
  const clamped = Math.max(66, Math.min(550, validNum));
  return Math.round(clamped * 10) / 10;
};

export const calculateStepWeight = (currentVal, delta = 0.5, unit = "kg") => {
  const parsed = parseFloat(currentVal);
  const current =
    !Number.isNaN(parsed) && parsed > 0 ? parsed : unit === "kg" ? 70.0 : 154.3;
  const next = Math.round((current + delta) * 10) / 10;
  return clampWeight(next, unit);
};

export const convertWeightUnit = (val, fromUnit, toUnit) => {
  if (fromUnit === toUnit) {
    const num = parseFloat(val);
    return Number.isNaN(num) ? 0 : Math.round(num * 10) / 10;
  }
  const num = parseFloat(val);
  if (Number.isNaN(num) || num <= 0) {
    return toUnit === "lbs" ? 154.3 : 70.0;
  }
  if (fromUnit === "kg" && toUnit === "lbs") {
    return Math.round(num * 2.20462 * 10) / 10;
  }
  if (fromUnit === "lbs" && toUnit === "kg") {
    return Math.round((num / 2.20462) * 10) / 10;
  }
  return num;
};

export const convertCmToFtIn = (heightCm) => {
  const totalInches = Math.round((Number(heightCm) || 170) / 2.54);
  return {
    feet: Math.floor(totalInches / 12),
    inches: totalInches % 12,
  };
};

export const calculateNutritionPlan = ({
  goalType = "fat_loss",
  weightKg = 70,
  heightCm = 170,
  age = 25,
  gender = "male",
  activityLevel = "moderate",
} = {}) => {
  const parsedW = Number(weightKg);
  const w =
    weightKg !== null && weightKg !== undefined && Number.isFinite(parsedW)
      ? Math.max(30.0, Math.min(parsedW, 250.0))
      : 70.0;

  const parsedH = Number(heightCm);
  const h =
    heightCm !== null && heightCm !== undefined && Number.isFinite(parsedH)
      ? Math.max(100.0, Math.min(parsedH, 250.0))
      : 170.0;

  const parsedA = parseInt(age, 10);
  const a =
    age !== null && age !== undefined && Number.isFinite(parsedA)
      ? Math.max(12, Math.min(parsedA, 100))
      : 25;

  const gClean = String(gender || "neutral").trim().toLowerCase();
  const genderOffset =
    gClean === "female" || gClean === "woman" || gClean === "f"
      ? -161
      : gClean === "male" || gClean === "man" || gClean === "m"
        ? 5
        : -78;

  const baseEnergy = 10 * w + 6.25 * h - 5 * a + genderOffset;
  const actClean = String(activityLevel || "moderate").trim().toLowerCase();
  const actMultiplier = ACTIVITY_MULTIPLIERS[actClean] || ACTIVITY_MULTIPLIERS.moderate;
  const dailyExpenditure = baseEnergy * actMultiplier;

  const goalClean = String(goalType || "fat_loss").trim().toLowerCase();
  const profile = GOAL_PROFILES[goalClean] || GOAL_PROFILES.fat_loss;

  const rawTargetCalories = Math.trunc(dailyExpenditure * profile.calorieMult);
  const targetCalories = Math.max(1200, Math.min(rawTargetCalories, 5500));

  const rawProtein = w * profile.proteinPerKg;
  const maxProteinFromCalories = Math.trunc((targetCalories * 0.4) / 4);
  const proteinG = Math.max(45, Math.min(Math.trunc(rawProtein), 240, maxProteinFromCalories));
  const proteinCals = proteinG * 4;

  const fatG = Math.max(30, Math.trunc((targetCalories * profile.fatPct) / 9));
  const fatCals = fatG * 9;

  const remainingCals = targetCalories - (proteinCals + fatCals);
  const carbsG = Math.max(30, Math.trunc(remainingCals / 4));

  const target = proteinG * 4 + fatG * 9 + carbsG * 4;

  return {
    target,
    goalLabel: profile.label,
    proteinG,
    carbsG,
    fatG,
  };
};
