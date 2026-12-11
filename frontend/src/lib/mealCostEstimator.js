/**
 * FitScan Proportional Meal Cost Estimation Utility
 */

export const BUDGET_TIER_COSTS = {
  low_budget: { inr: 120, usd: 1.5, label: "Low Budget (₹100–140/day)" },
  moderate: { inr: 215, usd: 2.75, label: "Moderate Budget (₹180–250/day)" },
  flexible: { inr: 350, usd: 4.5, label: "Flexible Tier (₹300+/day)" },
};

export function parseDailyBudget(
  costString,
  budgetTier = "moderate",
  currencyPreference = "INR"
) {
  const isString = typeof costString === "string";
  const isUsd = (isString && costString.includes("$")) || currencyPreference === "USD";
  const currency = isUsd ? "$" : "₹";
  const tierKey = budgetTier in BUDGET_TIER_COSTS ? budgetTier : "moderate";
  const fallbackTier = BUDGET_TIER_COSTS[tierKey];

  if (!isString || !costString.trim()) {
    return {
      dailyBudget: isUsd ? fallbackTier.usd : fallbackTier.inr,
      currency,
      tierLabel: fallbackTier.label,
    };
  }

  const rangeMatch = costString.match(/(\d+(?:\.\d+)?)\s*[-–]\s*[$₹Rs.]*\s*(\d+(?:\.\d+)?)/);
  if (rangeMatch) {
    const low = parseFloat(rangeMatch[1]);
    const high = parseFloat(rangeMatch[2]);
    const mid = (low + high) / 2;
    return {
      dailyBudget: mid,
      currency,
      tierLabel: `Daily Range: ${currency}${low}–${high}`,
    };
  }

  const plusMatch = costString.match(/(\d+(?:\.\d+)?)\s*\+/);
  if (plusMatch) {
    const base = parseFloat(plusMatch[1]);
    const estimated = base * 1.15;
    return {
      dailyBudget: estimated,
      currency,
      tierLabel: `Flexible Tier (${currency}${base}+/day)`,
    };
  }

  const singleMatch = costString.match(/(\d+(?:\.\d+)?)/);
  if (singleMatch) {
    return {
      dailyBudget: parseFloat(singleMatch[1]),
      currency,
      tierLabel: `Daily Budget: ${currency}${singleMatch[1]}`,
    };
  }

  return {
    dailyBudget: isUsd ? fallbackTier.usd : fallbackTier.inr,
    currency,
    tierLabel: fallbackTier.label,
  };
}

export function estimateMealCost(meal, selectedPlan, userSettings = {}) {
  if (!meal) {
    return {
      formatted: "~₹50",
      amount: 50,
      currency: "₹",
      percentage: 25,
      dailyBudget: 200,
      isDirect: false,
    };
  }

  if (meal.estimated_cost && typeof meal.estimated_cost === "string") {
    const directMatch = meal.estimated_cost.match(/([₹$])\s*([0-9]+(?:\.[0-9]+)?)/);
    if (directMatch) {
      const curr = directMatch[1];
      const amt = parseFloat(directMatch[2]);
      return {
        formatted: `${curr}~${amt}`,
        amount: amt,
        currency: curr,
        percentage: 25,
        dailyBudget: amt * 4,
        isDirect: true,
      };
    }
  }

  const { dailyBudget, currency } = parseDailyBudget(
    selectedPlan?.estimated_cost,
    userSettings?.budget_tier,
    userSettings?.currency
  );

  const dailyCalories = selectedPlan?.daily_calories || userSettings?.calorie_goal || 2000;
  let ratio = 0.25;

  if (meal.calories && typeof meal.calories === "number" && dailyCalories > 0) {
    ratio = meal.calories / dailyCalories;
  } else {
    const mealTypeWeights = {
      breakfast: 0.25,
      lunch: 0.35,
      snack: 0.15,
      dinner: 0.25,
    };
    const key = (meal.meal_type || "").toLowerCase();
    ratio = mealTypeWeights[key] || 0.25;
  }

  const clampedRatio = Math.min(Math.max(ratio, 0.1), 0.55);
  const rawCost = dailyBudget * clampedRatio;
  const percentage = Math.round(clampedRatio * 100);

  if (currency === "$") {
    const roundedUsd = parseFloat(rawCost.toFixed(2));
    return {
      formatted: `~$${roundedUsd.toFixed(2)}`,
      amount: roundedUsd,
      currency: "$",
      percentage,
      dailyBudget: parseFloat(dailyBudget.toFixed(2)),
      isDirect: false,
    };
  }

  const roundedInr = Math.round(rawCost / 5) * 5 || Math.round(rawCost) || 50;
  return {
    formatted: `~₹${roundedInr}`,
    amount: roundedInr,
    currency: "₹",
    percentage,
    dailyBudget: Math.round(dailyBudget),
    isDirect: false,
  };
}

export default estimateMealCost;
