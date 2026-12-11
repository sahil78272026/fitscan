import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  getGreetingDetails,
  getActiveMilestones,
  getGoalInsights,
  getAdaptiveSuggestions,
} from "../src/lib/personalizationEngine.js";
import {
  formatPortion,
  applyUpdatedMealToSummary,
} from "../src/lib/formatPortion.js";
import {
  BUDGET_TIER_COSTS,
  parseDailyBudget,
  estimateMealCost,
} from "../src/lib/mealCostEstimator.js";
import {
  formatDateKey,
  buildHourlyDistribution,
  buildWeeklyDistribution,
  calculateWeekAggregates,
  partitionMonthIntoWeeks,
  buildMonthlyDistribution,
  calculateMonthAggregates,
  safeNavigateDate,
} from "../src/lib/stepMetrics.js";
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
} from "../src/lib/nutritionCalc.js";

const EMOJI_OR_DINGBAT_RE =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;

describe("personalizationEngine", () => {
  describe("getGreetingDetails", () => {
    it("maps hours to morning, afternoon, evening, and night windows", () => {
      const morningStart = getGreetingDetails({ user: { name: "Aarav" }, hour: 5 });
      assert.equal(morningStart.timePeriod, "morning");
      assert.equal(morningStart.icon, "sunrise");
      assert.equal(morningStart.greeting, "Good morning, Aarav");

      const morningEnd = getGreetingDetails({ user: { name: "Aarav" }, hour: 11 });
      assert.equal(morningEnd.timePeriod, "morning");

      const afternoon = getGreetingDetails({ user: { name: "Aarav" }, hour: 12 });
      assert.equal(afternoon.timePeriod, "afternoon");
      assert.equal(afternoon.icon, "sun");
      assert.equal(afternoon.greeting, "Good afternoon, Aarav");

      const afternoonEnd = getGreetingDetails({ user: { name: "Aarav" }, hour: 16 });
      assert.equal(afternoonEnd.timePeriod, "afternoon");

      const evening = getGreetingDetails({ user: { name: "Aarav" }, hour: 17 });
      assert.equal(evening.timePeriod, "evening");
      assert.equal(evening.icon, "sunset");
      assert.equal(evening.greeting, "Good evening, Aarav");

      const eveningEnd = getGreetingDetails({ user: { name: "Aarav" }, hour: 20 });
      assert.equal(eveningEnd.timePeriod, "evening");

      const lateNight = getGreetingDetails({ user: { name: "Aarav" }, hour: 21 });
      assert.equal(lateNight.timePeriod, "night");
      assert.equal(lateNight.icon, "moon");
      assert.equal(lateNight.greeting, "Night owl, Aarav");

      const earlyMorning = getGreetingDetails({ user: { name: "Aarav" }, hour: 4 });
      assert.equal(earlyMorning.timePeriod, "night");
    });

    it("resolves first name from user.name, email prefix, or Friend fallback", () => {
      assert.equal(
        getGreetingDetails({ user: { name: "  Priya Sharma " }, hour: 9 }).userName,
        "Priya"
      );
      assert.equal(
        getGreetingDetails({ user: { name: "  ", email: "rahul.dev@example.com" }, hour: 9 })
          .userName,
        "rahul.dev"
      );
      assert.equal(getGreetingDetails({ hour: 9 }).userName, "Friend");
    });

    it("produces goal-aware subGreetings using remaining calories and protein", () => {
      const fatLossAfternoon = getGreetingDetails({
        userSettings: { goal_type: "fat_loss", calorie_goal: 2000 },
        summary: { total_calories: 1250 },
        hour: 14,
      });
      assert.equal(fatLossAfternoon.goalType, "fat_loss");
      assert.match(fatLossAfternoon.subGreeting, /750 kcal remaining/);

      const muscleAfternoon = getGreetingDetails({
        userSettings: { goal_type: "muscle_building", protein_goal: 160 },
        summary: { total_protein: 95 },
        hour: 15,
      });
      assert.equal(muscleAfternoon.goalType, "muscle_building");
      assert.match(muscleAfternoon.subGreeting, /65g protein to reach target/);

      const maintainAfternoon = getGreetingDetails({
        userSettings: { goal_type: "muscle_maintain", calorie_goal: 2400 },
        summary: { remaining_calories: 900 },
        hour: 13,
      });
      assert.match(maintainAfternoon.subGreeting, /900 kcal remaining/);

      const overBudgetAfternoon = getGreetingDetails({
        userSettings: { goal_type: "weight_loss", calorie_goal: 1800 },
        summary: { total_calories: 2100 },
        hour: 13,
      });
      assert.match(overBudgetAfternoon.subGreeting, /0 kcal remaining/);
    });
  });

  describe("getActiveMilestones", () => {
    it("awards exact streak celebration badges with zero emojis", () => {
      const cases = [
        [3, "streak_3", "3D"],
        [7, "streak_7", "7D"],
        [15, "streak_15", "15D"],
        [30, "streak_30", "30D"],
      ];

      for (const [streak, expectedId, expectedIcon] of cases) {
        const result = getActiveMilestones({
          adherenceStats: { current_streak: streak },
        });
        assert.equal(result.length, 1);
        assert.equal(result[0].id, expectedId);
        assert.equal(result[0].icon, expectedIcon);
        assert.equal(result[0].variant, "celebration");
        assert.equal(result[0].priority, 1);
      }
    });

    it("awards upcoming streak badges one day prior to thresholds", () => {
      const cases = [
        [2, "streak_up_3", "3D"],
        [6, "streak_up_7", "7D"],
        [14, "streak_up_15", "15D"],
        [29, "streak_up_30", "30D"],
      ];

      for (const [streak, expectedId, expectedIcon] of cases) {
        const result = getActiveMilestones({
          adherenceStats: { current_streak: streak },
        });
        assert.equal(result.length, 1);
        assert.equal(result[0].id, expectedId);
        assert.equal(result[0].icon, expectedIcon);
        assert.equal(result[0].variant, "upcoming");
        assert.equal(result[0].priority, 2);
      }
    });

    it("sorts multiple milestones by priority (1 -> 2 -> 3) and contains no emojis", () => {
      const milestones = getActiveMilestones({
        adherenceStats: { current_streak: 7 },
        weightData: { net_change_kg: -2.4 },
        summary: { total_protein: 155, protein_goal: 150 },
        userSettings: { goal_type: "fat_loss", protein_goal: 150 },
      });

      assert.deepEqual(
        milestones.map((m) => [m.id, m.priority, m.icon]),
        [
          ["streak_7", 1, "7D"],
          ["weight_loss_milestone", 2, "-1KG"],
          ["protein_achieved", 3, "PRO"],
        ]
      );

      for (const m of milestones) {
        assert.equal(EMOJI_OR_DINGBAT_RE.test(m.icon), false);
        assert.equal(EMOJI_OR_DINGBAT_RE.test(m.title), false);
        assert.equal(EMOJI_OR_DINGBAT_RE.test(m.subtitle), false);
      }
    });

    it("detects muscle_building weight gain milestone and ignores sub-1kg changes", () => {
      const gained = getActiveMilestones({
        weightData: { net_change_kg: 1.5 },
        userSettings: { goal_type: "muscle_building" },
      });
      assert.equal(gained.length, 1);
      assert.equal(gained[0].id, "weight_gain_milestone");
      assert.equal(gained[0].icon, "+1KG");

      const minorLoss = getActiveMilestones({
        weightData: { net_change_kg: -0.6 },
        userSettings: { goal_type: "fat_loss" },
      });
      assert.equal(minorLoss.length, 0);
    });
  });

  describe("getGoalInsights", () => {
    it("flags caloric surplus with danger variant", () => {
      const res = getGoalInsights({
        summary: { total_calories: 2250, total_protein: 100 },
        userSettings: { calorie_goal: 2000, protein_goal: 150 },
        hour: 19,
      });
      assert.equal(res.status, "surplus");
      assert.equal(res.variant, "danger");
      assert.match(res.message, /250 kcal above/);
    });

    it("flags protein gap in late afternoon/evening when gap > 35g", () => {
      const res = getGoalInsights({
        summary: { total_calories: 1400, total_protein: 90 },
        userSettings: { calorie_goal: 2000, protein_goal: 150, goal_type: "muscle_building" },
        hour: 16,
      });
      assert.equal(res.status, "protein_gap");
      assert.equal(res.variant, "warning");
      assert.match(res.message, /60g more protein/);
      assert.match(res.message, /Muscle Building/);
    });

    it("flags budget pacing before 18:00 when remaining calories < 350 and no protein gap trigger", () => {
      const res = getGoalInsights({
        summary: { total_calories: 1750, total_protein: 130 },
        userSettings: { calorie_goal: 2000, protein_goal: 150 },
        hour: 15,
      });
      assert.equal(res.status, "budget_pacing");
      assert.equal(res.variant, "warning");
      assert.match(res.message, /250 kcal remaining/);
    });

    it("returns on_track when pacing is healthy", () => {
      const res = getGoalInsights({
        summary: { total_calories: 1200, total_protein: 100 },
        userSettings: { calorie_goal: 2000, protein_goal: 150 },
        hour: 14,
      });
      assert.equal(res.status, "on_track");
      assert.equal(res.variant, "success");
    });
  });

  describe("getAdaptiveSuggestions", () => {
    it("strictly respects diet boundaries across vegan, veg, eggetarian, and non_veg", () => {
      const vegan = getAdaptiveSuggestions({ userSettings: { diet_type: "vegan" }, hour: 13 });
      assert.equal(vegan.length, 3);
      assert.ok(vegan.every((item) => item.diet === "vegan"));

      const veg = getAdaptiveSuggestions({ userSettings: { diet_type: "veg" }, hour: 13 });
      assert.equal(veg.length, 3);
      assert.ok(veg.every((item) => item.diet === "veg" || item.diet === "vegan"));

      const eggetarian = getAdaptiveSuggestions({
        userSettings: { diet_type: "eggetarian" },
        hour: 9,
      });
      assert.equal(eggetarian.length, 3);
      assert.ok(eggetarian.every((item) => item.diet !== "non_veg"));

      const nonVeg = getAdaptiveSuggestions({
        userSettings: { diet_type: "non_veg" },
        hour: 18,
      });
      assert.equal(nonVeg.length, 3);
      assert.ok(nonVeg.some((item) => item.diet === "non_veg"));
    });

    it("prioritizes the meal slot matching the hour and sorts by protein descending", () => {
      const breakfast = getAdaptiveSuggestions({
        userSettings: { diet_type: "veg" },
        hour: 8,
      });
      assert.equal(breakfast[0].slot, "breakfast");

      const lunch = getAdaptiveSuggestions({
        userSettings: { diet_type: "non_veg" },
        hour: 13,
      });
      assert.equal(lunch[0].slot, "lunch");
      assert.ok(lunch[0].protein >= lunch[1].protein);

      const dinner = getAdaptiveSuggestions({
        userSettings: { diet_type: "non_veg" },
        hour: 18,
      });
      assert.equal(dinner[0].slot, "dinner");
      assert.ok(dinner[0].protein >= dinner[1].protein);

      const lateSnack = getAdaptiveSuggestions({
        userSettings: { diet_type: "veg" },
        hour: 22,
      });
      assert.equal(lateSnack[0].slot, "snack");
    });
  });
});

describe("formatPortion", () => {
  it("formats gram and compact metric units without spaces", () => {
    assert.equal(formatPortion(150, "grams"), "150g");
    assert.equal(formatPortion(100, "Gram"), "100g");
    assert.equal(formatPortion(50, "gms"), "50g");
    assert.equal(formatPortion(25, "gm"), "25g");
    assert.equal(formatPortion(75, "g"), "75g");
    assert.equal(formatPortion(250, "ML"), "250ml");
    assert.equal(formatPortion(1.5, "kg"), "1.5kg");
    assert.equal(formatPortion(2, "L"), "2l");
  });

  it("formats non-compact units with a space and normalizes decimal precision", () => {
    assert.equal(formatPortion(1.0, "katori"), "1 katori");
    assert.equal(formatPortion(2, "pieces"), "2 pieces");
    assert.equal(formatPortion(1.256, "cup"), "1.26 cup");
    assert.equal(formatPortion("1.50", "bowl"), "1.5 bowl");
  });

  it("handles missing, zero, negative, or non-numeric quantities and units", () => {
    assert.equal(formatPortion(0, "katori"), "katori");
    assert.equal(formatPortion(-2, "grams"), "grams");
    assert.equal(formatPortion(null, "  cup  "), "cup");
    assert.equal(formatPortion(2, ""), "2x");
    assert.equal(formatPortion(1.5, null), "1.5x");
    assert.equal(formatPortion(0, ""), "");
    assert.equal(formatPortion(undefined, undefined), "");
  });

  describe("applyUpdatedMealToSummary", () => {
    it("recalculates totals and remaining targets when replacing a meal", () => {
      const prev = {
        calorie_goal: 2000,
        protein_goal: 150,
        carbs_goal: 200,
        fat_goal: 65,
        total_calories: 900,
        total_protein: 50,
        total_carbs: 100,
        total_fat: 30,
        meals: [
          {
            id: "m1",
            total_calories: 400,
            total_protein: 20.4,
            total_carbs: 45.2,
            total_fat: 12.1,
          },
          {
            id: "m2",
            total_calories: 500,
            total_protein: 29.6,
            total_carbs: 54.8,
            total_fat: 17.9,
          },
        ],
      };

      const updatedMeal = {
        id: "m1",
        total_calories: 600,
        total_protein: 35.15,
        total_carbs: 60.3,
        total_fat: 18.35,
      };

      const next = applyUpdatedMealToSummary(prev, updatedMeal);
      assert.equal(next.total_calories, 1100);
      assert.equal(next.remaining_calories, 900);
      assert.equal(next.total_protein, 64.8);
      assert.equal(next.remaining_protein, 85.2);
      assert.equal(next.total_carbs, 115.1);
      assert.equal(next.remaining_carbs, 84.9);
      assert.equal(next.total_fat, 36.3);
      assert.equal(next.remaining_fat, 28.7);
      assert.equal(next.meals[0].total_calories, 600);
    });

    it("handles null inputs and non-array prev.meals gracefully", () => {
      const sample = { calorie_goal: 1800, meals: [] };
      assert.equal(applyUpdatedMealToSummary(null, { id: "1" }), null);
      assert.equal(applyUpdatedMealToSummary(sample, null), sample);

      const fallback = applyUpdatedMealToSummary(
        { calorie_goal: 1800, protein_goal: 120, carbs_goal: 150, fat_goal: 60 },
        { id: "m9", total_calories: 450, total_protein: 30, total_carbs: 40, total_fat: 15 }
      );
      assert.equal(fallback.meals.length, 1);
      assert.equal(fallback.total_calories, 450);
      assert.equal(fallback.remaining_calories, 1350);
    });
  });
});

describe("mealCostEstimator", () => {
  describe("parseDailyBudget", () => {
    it("falls back to BUDGET_TIER_COSTS when costString is missing or unparseable", () => {
      const lowInr = parseDailyBudget(null, "low_budget", "INR");
      assert.equal(lowInr.dailyBudget, BUDGET_TIER_COSTS.low_budget.inr);
      assert.equal(lowInr.currency, "₹");

      const flexUsd = parseDailyBudget("", "flexible", "USD");
      assert.equal(flexUsd.dailyBudget, BUDGET_TIER_COSTS.flexible.usd);
      assert.equal(flexUsd.currency, "$");

      const unknownTier = parseDailyBudget("not-a-number", "enterprise", "INR");
      assert.equal(unknownTier.dailyBudget, BUDGET_TIER_COSTS.moderate.inr);
    });

    it("parses ranges, plus tiers, and single numeric strings in INR and USD", () => {
      const inrRange = parseDailyBudget("₹180–250 / day");
      assert.equal(inrRange.dailyBudget, 215);
      assert.equal(inrRange.currency, "₹");

      const usdRange = parseDailyBudget("$2.00 - $4.00 / day");
      assert.equal(usdRange.dailyBudget, 3);
      assert.equal(usdRange.currency, "$");

      const plusInr = parseDailyBudget("₹300+ / day");
      assert.equal(Math.round(plusInr.dailyBudget), 345);
      assert.equal(plusInr.currency, "₹");

      const singleUsd = parseDailyBudget("$6", "moderate", "USD");
      assert.equal(singleUsd.dailyBudget, 6);
      assert.equal(singleUsd.currency, "$");
    });
  });

  describe("estimateMealCost", () => {
    it("returns default estimate for null meal and direct estimate when meal.estimated_cost is given", () => {
      const nullRes = estimateMealCost(null);
      assert.deepEqual(nullRes, {
        formatted: "~₹50",
        amount: 50,
        currency: "₹",
        percentage: 25,
        dailyBudget: 200,
        isDirect: false,
      });

      const directInr = estimateMealCost({ estimated_cost: "₹85" });
      assert.equal(directInr.isDirect, true);
      assert.equal(directInr.amount, 85);
      assert.equal(directInr.currency, "₹");
      assert.equal(directInr.formatted, "₹~85");
      assert.equal(directInr.dailyBudget, 340);

      const directUsd = estimateMealCost({ estimated_cost: "$3.25" });
      assert.equal(directUsd.isDirect, true);
      assert.equal(directUsd.amount, 3.25);
      assert.equal(directUsd.currency, "$");
      assert.equal(directUsd.formatted, "$~3.25");
    });

    it("scales proportionally by calories across budget tiers and clamps ratio to [10%, 55%]", () => {
      const lowBudgetLunch = estimateMealCost(
        { calories: 700, meal_type: "lunch" },
        { daily_calories: 2000, estimated_cost: "₹120" },
        { budget_tier: "low_budget" }
      );
      assert.equal(lowBudgetLunch.percentage, 35);
      assert.equal(lowBudgetLunch.amount, 40);
      assert.equal(lowBudgetLunch.formatted, "~₹40");

      const flexibleTinySnack = estimateMealCost(
        { calories: 50, meal_type: "snack" },
        { daily_calories: 2000 },
        { budget_tier: "flexible", currency: "INR" }
      );
      assert.equal(flexibleTinySnack.percentage, 10);
      assert.equal(flexibleTinySnack.amount, 35);

      const hugeMealUsd = estimateMealCost(
        { calories: 1800, meal_type: "dinner" },
        { daily_calories: 2000, estimated_cost: "$10" },
        { currency: "USD" }
      );
      assert.equal(hugeMealUsd.percentage, 55);
      assert.equal(hugeMealUsd.amount, 5.5);
      assert.equal(hugeMealUsd.formatted, "~$5.50");
    });

    it("falls back to meal_type weights when meal calories are absent", () => {
      const plan = { daily_calories: 2000, estimated_cost: "₹200" };
      assert.equal(estimateMealCost({ meal_type: "breakfast" }, plan).percentage, 25);
      assert.equal(estimateMealCost({ meal_type: "lunch" }, plan).percentage, 35);
      assert.equal(estimateMealCost({ meal_type: "snack" }, plan).percentage, 15);
      assert.equal(estimateMealCost({ meal_type: "dinner" }, plan).percentage, 25);
      assert.equal(estimateMealCost({ meal_type: "other" }, plan).percentage, 25);
    });
  });
});

describe("stepMetrics", () => {
  describe("formatDateKey", () => {
    it("formats Date instances, strips ISO timestamps, and handles empty input", () => {
      assert.equal(formatDateKey(new Date(2026, 0, 5, 14, 30)), "2026-01-05");
      assert.equal(formatDateKey("2026-12-11T09:58:33Z"), "2026-12-11");
      assert.equal(formatDateKey("2026-12-11"), "2026-12-11");
      assert.equal(formatDateKey(""), "");
      assert.equal(formatDateKey(null), "");
    });
  });

  describe("buildHourlyDistribution", () => {
    it("buckets meals into 24 hours using logged_at/created_at or meal_type fallback", () => {
      const morning = new Date(2026, 11, 11, 9, 15, 0).toISOString();
      const meals = [
        { logged_at: morning, meal_type: "breakfast", total_calories: 350.4 },
        { created_at: morning, meal_type: "snack", total_calories: 149.6 },
        { meal_type: "lunch", total_calories: 600 },
        { meal_type: "dinner", total_calories: 550 },
        { meal_type: "snack", total_calories: 150 },
        { meal_type: "custom", total_calories: -40 },
      ];

      const dist = buildHourlyDistribution(meals);
      assert.equal(dist.length, 24);
      assert.equal(dist[9].cals, 500);
      assert.equal(dist[13].cals, 600);
      assert.equal(dist[16].cals, 150);
      assert.equal(dist[20].cals, 550);
      assert.equal(dist[12].cals, 0);
    });
  });

  describe("buildWeeklyDistribution & calculateWeekAggregates", () => {
    it("builds a Mon-Sun week around currentDate, overriding activeDateStr and aggregating totals", () => {
      // 2026-12-11 is a Friday -> Monday is 2026-12-07, Sunday is 2026-12-13
      const friday = new Date(2026, 11, 11, 12, 0, 0);
      const calendarData = {
        days: [
          { date: "2026-12-07", total_calories: 1800, calorie_goal: 2000 },
          { date: "2026-12-08", total_calories: 2300, calorie_goal: 2000 },
          { date: "2026-12-11", total_calories: 500, calorie_goal: 2000 },
        ],
      };

      const week = buildWeeklyDistribution({
        currentDate: friday,
        activeDateStr: "2026-12-11",
        activeEatenCals: 1900,
        calendarData,
        goalCals: 2000,
      });

      assert.equal(week.length, 7);
      assert.equal(week[0].dateStr, "2026-12-07");
      assert.equal(week[0].dayName, "Mon");
      assert.equal(week[0].achieved, true);

      assert.equal(week[1].dateStr, "2026-12-08");
      assert.equal(week[1].achieved, false);

      assert.equal(week[4].dateStr, "2026-12-11");
      assert.equal(week[4].cals, 1900);
      assert.equal(week[4].achieved, true);

      assert.equal(week[6].dateStr, "2026-12-13");
      assert.equal(week[6].dayName, "Sun");
      assert.equal(week[6].cals, 0);
      assert.equal(week[6].achieved, false);

      const agg = calculateWeekAggregates(week, 2000);
      assert.equal(agg.eaten, 6000);
      assert.equal(agg.goal, 14000);
      assert.equal(agg.remaining, 8000);
      assert.equal(agg.label1, "Week Total");
      assert.equal(agg.label2, "Daily Avg");
      assert.equal(agg.label3, "Weekly Goal");
      assert.match(agg.val2, /857\/d/);
    });

    it("handles Sunday anchor dates correctly as the end of the Mon-Sun week", () => {
      // 2026-12-13 is a Sunday -> Monday should be 2026-12-07
      const sunday = new Date(2026, 11, 13, 12, 0, 0);
      const week = buildWeeklyDistribution({ currentDate: sunday });
      assert.equal(week[0].dateStr, "2026-12-07");
      assert.equal(week[6].dateStr, "2026-12-13");
    });
  });

  describe("partitionMonthIntoWeeks, buildMonthlyDistribution & calculateMonthAggregates", () => {
    it("partitions leap Feb 2024 and Dec 2026 cleanly into contiguous Mon-Sun chunks", () => {
      const feb2024 = partitionMonthIntoWeeks(2024, 2);
      assert.equal(
        feb2024.reduce((s, w) => s + w.numDays, 0),
        29
      );
      assert.equal(feb2024[0].start, 1);
      assert.equal(feb2024[feb2024.length - 1].end, 29);

      // Feb 2021 started on Monday and had 28 days -> exact 4 weeks
      const feb2021 = partitionMonthIntoWeeks(2021, 2);
      assert.equal(feb2021.length, 4);
      assert.deepEqual(
        feb2021.map((w) => w.numDays),
        [7, 7, 7, 7]
      );

      const dec2026 = partitionMonthIntoWeeks(2026, 12);
      assert.equal(
        dec2026.reduce((s, w) => s + w.numDays, 0),
        31
      );
      assert.equal(dec2026[0].dateRange, "12/1 - 12/6");
    });

    it("computes monthly weekly bars and aggregate metrics with activeDateStr summary override", () => {
      const calendarData = {
        days: [
          { date: "2026-12-01", total_calories: 1800 },
          { date: "2026-12-07", total_calories: 2100 },
          { date: "2026-12-11", total_calories: 999 },
        ],
      };
      const summary = { total_calories: 1950 };

      const monthly = buildMonthlyDistribution({
        curYear: 2026,
        curMonth: 12,
        activeDateStr: "2026-12-11",
        summary,
        calendarData,
        goalCals: 2000,
      });

      assert.equal(monthly[0].val, 1800);
      assert.equal(monthly[0].max, 6 * 2000);
      assert.equal(monthly[0].achieved, true);

      assert.equal(monthly[1].val, 2100 + 1950);
      assert.equal(monthly[1].max, 7 * 2000);
      assert.equal(monthly[1].achieved, true);

      const agg = calculateMonthAggregates({
        curYear: 2026,
        curMonth: 12,
        activeDateStr: "2026-12-11",
        summary,
        calendarData,
        goalCals: 2000,
      });
      assert.equal(agg.eaten, 1800 + 2100 + 1950);
      assert.equal(agg.goal, 31 * 2000);
      assert.equal(agg.remaining, 31 * 2000 - (1800 + 2100 + 1950));
      assert.equal(agg.label1, "Month Total");
    });
  });

  describe("safeNavigateDate", () => {
    it("navigates by day, week, and month including year rollovers and month-end clamping", () => {
      const jan31 = new Date(2024, 0, 31, 12, 0, 0);
      const nextDay = safeNavigateDate(jan31, "day", 1);
      assert.equal(formatDateKey(nextDay), "2024-02-01");

      const prevWeek = safeNavigateDate(jan31, "week", -1);
      assert.equal(formatDateKey(prevWeek), "2024-01-24");

      // Leap year Feb 2024 clamping
      const febLeap = safeNavigateDate(jan31, "month", 1);
      assert.equal(formatDateKey(febLeap), "2024-02-29");

      // Non-leap year Feb 2025 clamping
      const jan31_2025 = new Date(2025, 0, 31, 12, 0, 0);
      const febNonLeap = safeNavigateDate(jan31_2025, "month", 1);
      assert.equal(formatDateKey(febNonLeap), "2025-02-28");

      // Year rollover forward & backward
      const dec15 = new Date(2026, 11, 15, 12, 0, 0);
      assert.equal(formatDateKey(safeNavigateDate(dec15, "month", 1)), "2027-01-15");
      const jan15 = new Date(2026, 0, 15, 12, 0, 0);
      assert.equal(formatDateKey(safeNavigateDate(jan15, "month", -1)), "2025-12-15");
    });
  });
});

describe("nutritionCalc", () => {
  it("exports expected static option arrays for onboarding", () => {
    assert.equal(GOALS.length, 4);
    assert.equal(DIETS.length, 4);
    assert.equal(BUDGETS.length, 3);
    assert.equal(ACTIVITIES.length, 4);
  });

  describe("sanitizeWeightInput", () => {
    it("strips invalid characters, collapses multiple dots, and limits to 1 decimal place", () => {
      assert.equal(sanitizeWeightInput(""), "");
      assert.equal(sanitizeWeightInput(null), "");
      assert.equal(sanitizeWeightInput(undefined), "");
      assert.equal(sanitizeWeightInput("72.45kg"), "72.4");
      assert.equal(sanitizeWeightInput("7..2.89"), "7.2");
      assert.equal(sanitizeWeightInput(68.37), "68.3");
      assert.equal(sanitizeWeightInput("abc"), "");
    });
  });

  describe("clampWeight", () => {
    it("enforces kg [30, 250] and lbs [66, 550] limits with defaults for invalid values", () => {
      assert.equal(clampWeight(20, "kg"), 30);
      assert.equal(clampWeight(300, "kg"), 250);
      assert.equal(clampWeight("72.34", "kg"), 72.3);
      assert.equal(clampWeight(0, "kg"), 70);
      assert.equal(clampWeight("abc", "kg"), 70);

      assert.equal(clampWeight(50, "lbs"), 66);
      assert.equal(clampWeight(600, "lbs"), 550);
      assert.equal(clampWeight("165.46", "lbs"), 165.5);
      assert.equal(clampWeight(-5, "lbs"), 154.3);
    });
  });

  describe("calculateStepWeight", () => {
    it("steps cleanly without float drift and clamps at boundaries", () => {
      assert.equal(calculateStepWeight(70.1, 0.2, "kg"), 70.3);
      assert.equal(calculateStepWeight(30, -0.5, "kg"), 30);
      assert.equal(calculateStepWeight(250, 0.5, "kg"), 250);
      assert.equal(calculateStepWeight("", 0.5, "kg"), 70.5);
      assert.equal(calculateStepWeight("bad", -1.0, "lbs"), 153.3);
    });
  });

  describe("convertWeightUnit & convertCmToFtIn", () => {
    it("converts between kg and lbs and handles same-unit/invalid inputs", () => {
      assert.equal(convertWeightUnit(70, "kg", "lbs"), 154.3);
      assert.equal(convertWeightUnit(154.3, "lbs", "kg"), 70);
      assert.equal(convertWeightUnit(72.34, "kg", "kg"), 72.3);
      assert.equal(convertWeightUnit(0, "kg", "lbs"), 154.3);
      assert.equal(convertWeightUnit("bad", "lbs", "kg"), 70);
    });

    it("converts cm to feet and inches", () => {
      assert.deepEqual(convertCmToFtIn(170), { feet: 5, inches: 7 });
      assert.deepEqual(convertCmToFtIn(183), { feet: 6, inches: 0 });
      assert.deepEqual(convertCmToFtIn(0), { feet: 5, inches: 7 });
    });
  });

  describe("calculateNutritionPlan", () => {
    it("computes consistent calorie and macro targets across goals, genders, and activities", () => {
      const fatLossMale = calculateNutritionPlan({
        goalType: "fat_loss",
        weightKg: 80,
        heightCm: 180,
        age: 28,
        gender: "male",
        activityLevel: "moderate",
      });
      const muscleMale = calculateNutritionPlan({
        goalType: "muscle_building",
        weightKg: 80,
        heightCm: 180,
        age: 28,
        gender: "male",
        activityLevel: "moderate",
      });
      const maintainFemale = calculateNutritionPlan({
        goalType: "muscle_maintain",
        weightKg: 60,
        heightCm: 165,
        age: 30,
        gender: "female",
        activityLevel: "light",
      });
      const weightLossVeryActive = calculateNutritionPlan({
        goalType: "weight_loss",
        weightKg: 90,
        heightCm: 175,
        age: 35,
        gender: "other",
        activityLevel: "very_active",
      });

      assert.ok(muscleMale.target > fatLossMale.target);
      assert.equal(fatLossMale.goalLabel, "Fat Loss (-20%)");
      assert.equal(muscleMale.goalLabel, "Muscle Building (+12%)");
      assert.equal(maintainFemale.goalLabel, "Maintenance");
      assert.equal(weightLossVeryActive.goalLabel, "Weight Loss (-15%)");

      for (const plan of [
        fatLossMale,
        muscleMale,
        maintainFemale,
        weightLossVeryActive,
      ]) {
        assert.equal(
          plan.target,
          plan.proteinG * 4 + plan.fatG * 9 + plan.carbsG * 4
        );
        assert.ok(plan.proteinG >= 45 && plan.proteinG <= 240);
        assert.ok(plan.fatG >= 30);
        assert.ok(plan.carbsG >= 30);
      }
    });

    it("clamps extreme low/high inputs safely without NaN", () => {
      const tiny = calculateNutritionPlan({
        goalType: "fat_loss",
        weightKg: 10,
        heightCm: 50,
        age: 5,
        gender: "female",
        activityLevel: "sedentary",
      });
      assert.ok(Number.isFinite(tiny.target) && tiny.target >= 1185 && tiny.target <= 1200);
      assert.equal(
        tiny.target,
        tiny.proteinG * 4 + tiny.fatG * 9 + tiny.carbsG * 4
      );
      assert.ok(tiny.proteinG >= 45);
      assert.ok(tiny.fatG >= 30);
      assert.ok(tiny.carbsG >= 30);

      const huge = calculateNutritionPlan({
        goalType: "muscle_building",
        weightKg: 400,
        heightCm: 300,
        age: 18,
        gender: "male",
        activityLevel: "very_active",
      });
      assert.ok(Number.isFinite(huge.target) && huge.target >= 5485 && huge.target <= 5500);
      assert.equal(
        huge.target,
        huge.proteinG * 4 + huge.fatG * 9 + huge.carbsG * 4
      );
      assert.ok(huge.proteinG <= 240);
    });
  });
});
