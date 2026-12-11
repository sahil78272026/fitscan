/**
 * Formats a food item's quantity and unit into a concise portion label.
 * Examples: (1.0, "katori") -> "1 katori", (150, "grams") -> "150g", (2, "pieces") -> "2 pieces".
 */
export function formatPortion(quantity, unit) {
  const num = typeof quantity === "number" ? quantity : parseFloat(quantity);
  const hasQty = Number.isFinite(num) && num > 0;
  const qtyStr = hasQty
    ? Number.isInteger(num)
      ? String(num)
      : String(Number(num.toFixed(2)))
    : "";

  const rawUnit = typeof unit === "string" ? unit.trim() : "";
  const lowerUnit = rawUnit.toLowerCase();

  if (hasQty && rawUnit) {
    if (
      lowerUnit === "grams" ||
      lowerUnit === "gram" ||
      lowerUnit === "gms" ||
      lowerUnit === "gm" ||
      lowerUnit === "g"
    ) {
      return `${qtyStr}g`;
    }
    if (lowerUnit === "ml" || lowerUnit === "kg" || lowerUnit === "l") {
      return `${qtyStr}${lowerUnit}`;
    }
    return `${qtyStr} ${rawUnit}`;
  }

  if (rawUnit) return rawUnit;
  if (hasQty) return `${qtyStr}x`;
  return "";
}

export function applyUpdatedMealToSummary(prev, updatedMeal) {
  if (!prev || !updatedMeal) return prev;
  const meals = Array.isArray(prev.meals)
    ? prev.meals.map((m) => (m.id === updatedMeal.id ? updatedMeal : m))
    : [updatedMeal];

  const total_calories = meals.reduce((sum, m) => sum + Number(m.total_calories || 0), 0);
  const total_protein = Number(
    meals.reduce((sum, m) => sum + Number(m.total_protein || 0), 0).toFixed(1)
  );
  const total_carbs = Number(
    meals.reduce((sum, m) => sum + Number(m.total_carbs || 0), 0).toFixed(1)
  );
  const total_fat = Number(
    meals.reduce((sum, m) => sum + Number(m.total_fat || 0), 0).toFixed(1)
  );

  return {
    ...prev,
    meals,
    total_calories,
    total_protein,
    total_carbs,
    total_fat,
    remaining_calories: (prev.calorie_goal || 0) - total_calories,
    remaining_protein: Number(((prev.protein_goal || 0) - total_protein).toFixed(1)),
    remaining_carbs: Number(((prev.carbs_goal || 0) - total_carbs).toFixed(1)),
    remaining_fat: Number(((prev.fat_goal || 0) - total_fat).toFixed(1)),
  };
}
