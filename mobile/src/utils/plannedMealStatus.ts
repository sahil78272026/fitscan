export type PlannedMealMatchStatus = 'unlogged' | 'on_plan' | 'substituted';

export interface PlannedMealInfo {
  meal_type?: string;
  dish_name?: string;
  calories?: number;
}

export interface LoggedMealInfo {
  id?: string | number;
  meal_type?: string;
  raw_input?: string;
  calories?: number;
}

export interface PlannedMealStatusResult {
  status: PlannedMealMatchStatus;
  actualCalories: number;
  plannedCalories: number;
  deltaCalories: number;
  summaryLabel: string | null;
}

function isDishMatch(plannedName: string, loggedRaw: string): boolean {
  if (!plannedName || !loggedRaw) return false;
  return loggedRaw.includes(plannedName) || plannedName.includes(loggedRaw);
}

/**
 * Classifies a planned meal slot against today's logged meals:
 * - 'unlogged': nothing logged for this meal_type or dish_name
 * - 'on_plan': logged meal matches planned dish_name
 * - 'substituted': logged meal shares meal_type, but different food
 */
export function getPlannedMealStatus(
  plannedMeal: PlannedMealInfo | null | undefined,
  loggedMeals: LoggedMealInfo[] | null | undefined
): PlannedMealStatusResult {
  const plannedCalories = Number(plannedMeal?.calories) || 0;
  if (!plannedMeal || !Array.isArray(loggedMeals) || loggedMeals.length === 0) {
    return {
      status: 'unlogged',
      actualCalories: 0,
      plannedCalories,
      deltaCalories: 0,
      summaryLabel: null,
    };
  }

  const pType = (plannedMeal.meal_type || '').toLowerCase().trim();
  const pName = (plannedMeal.dish_name || '').toLowerCase().trim();

  const matchingMeals = loggedMeals.filter((logged) => {
    const lType = (logged?.meal_type || '').toLowerCase().trim();
    const lRaw = (logged?.raw_input || '').toLowerCase().trim();
    return (pType && lType === pType) || isDishMatch(pName, lRaw);
  });

  if (matchingMeals.length === 0) {
    return {
      status: 'unlogged',
      actualCalories: 0,
      plannedCalories,
      deltaCalories: 0,
      summaryLabel: null,
    };
  }

  const onPlan = matchingMeals.some((logged) =>
    isDishMatch(pName, (logged?.raw_input || '').toLowerCase().trim())
  );

  const actualCalories = Math.round(
    matchingMeals.reduce((sum, m) => sum + (Number(m?.calories) || 0), 0)
  );
  const deltaCalories = actualCalories - plannedCalories;

  if (onPlan) {
    return {
      status: 'on_plan',
      actualCalories,
      plannedCalories,
      deltaCalories,
      summaryLabel: null,
    };
  }

  const names = matchingMeals
    .map((m) => (m?.raw_input || '').trim())
    .filter(Boolean);
  const primaryName =
    names.length === 0
      ? 'Other meal'
      : names.length <= 2
      ? names.join(', ')
      : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;

  const deltaStr =
    deltaCalories === 0
      ? 'on target'
      : `${deltaCalories > 0 ? '+' : ''}${deltaCalories} kcal`;

  return {
    status: 'substituted',
    actualCalories,
    plannedCalories,
    deltaCalories,
    summaryLabel: `Ate: ${primaryName} • ${actualCalories} kcal (${deltaStr})`,
  };
}
