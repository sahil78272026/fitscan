"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useSubscription } from "@/hooks/useSubscription";
import { ScreenHeader } from "@/components/ui";
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CloseIcon,
  EditIcon,
  PlateUtensilsIcon,
  RefreshIcon,
} from "@/components/ui/Icons";
import CalendarGrid from "@/components/CalendarGrid";
import PortionEditModal from "@/components/PortionEditModal";
import {
  getCalendarMonth,
  getDailySummary,
  updateFoodItemPortion,
} from "@/lib/api";
import { applyUpdatedMealToSummary, formatPortion } from "@/lib/formatPortion";
import {
  buildHourlyDistribution,
  buildMonthlyDistribution,
  buildWeeklyDistribution,
  calculateMonthAggregates,
  calculateWeekAggregates,
  formatDateKey,
  safeNavigateDate,
} from "@/lib/stepMetrics";
import styles from "./page.module.css";

const PERIOD_ORDER = ["day", "week", "month"];

function subscribeNoop() {
  return () => {};
}

function getClientTodayKey() {
  return formatDateKey(new Date());
}

function parseStrictDateKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const [yStr, mStr, dStr] = value.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const candidate = new Date(y, m - 1, d, 12, 0, 0);
  if (
    Number.isNaN(candidate.getTime()) ||
    candidate.getFullYear() !== y ||
    candidate.getMonth() !== m - 1 ||
    candidate.getDate() !== d
  ) {
    return null;
  }
  return value;
}

function dateFromKey(dateKey) {
  const valid = parseStrictDateKey(dateKey);
  if (!valid) return null;
  const [y, m, d] = valid.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

function formatYValue(num) {
  if (num >= 1000) {
    const k = num / 1000;
    return k % 1 === 0 ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return `${Math.round(num)}`;
}

function getLocalCachedMealImage(mealId) {
  if (typeof window === "undefined" || !mealId) return null;
  const key = `fitscan_local_meal_img_${mealId}`;
  try {
    return sessionStorage.getItem(key) || localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

function getMealLetter(type) {
  switch (type?.toLowerCase()) {
    case "breakfast":
      return "B";
    case "lunch":
      return "L";
    case "snack":
      return "S";
    case "dinner":
      return "D";
    default:
      return "M";
  }
}

function formatHourLabel(hour) {
  if (hour === 0) return "12:00 am";
  if (hour === 12) return "12:00 pm";
  if (hour > 12) return `${hour - 12}:00 pm`;
  return `${hour}:00 am`;
}

function ActivityLoadingShell() {
  return (
    <main className={styles.main}>
      <ScreenHeader title="My activity" backHref="/" maxWidth="560px" />
      <div className={styles.loaderState}>
        <div className={styles.loaderSpinner} />
        <span>Loading activity...</span>
      </div>
    </main>
  );
}

function ActivityContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated, loading: authLoading } = useAuth();
  const { showToast } = useToast();
  const { hasAccess, requireAccess, handleApiError, openUpgradeModal } =
    useSubscription();

  const todayKey = useSyncExternalStore(
    subscribeNoop,
    getClientTodayKey,
    () => ""
  );

  const rawDateParam = searchParams.get("date");
  const queryDateKey = useMemo(
    () => parseStrictDateKey(rawDateParam),
    [rawDateParam]
  );

  const [overrideState, setOverrideState] = useState({
    baseQuery: null,
    dateKey: null,
  });

  const activeDateKey =
    (overrideState.baseQuery === queryDateKey ? overrideState.dateKey : null) ||
    queryDateKey ||
    todayKey;

  const currentDate = useMemo(
    () => dateFromKey(activeDateKey),
    [activeDateKey]
  );

  const [period, setPeriod] = useState("day");
  const [selectedHourState, setSelectedHourState] = useState({
    dateKey: null,
    hour: null,
  });
  const [summary, setSummary] = useState(null);
  const [calendarData, setCalendarData] = useState(null);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [settledToken, setSettledToken] = useState("");
  const [loadError, setLoadError] = useState(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [gridExpanded, setGridExpanded] = useState(false);
  const [expandedMealIds, setExpandedMealIds] = useState({});
  const [mealSortFilter, setMealSortFilter] = useState("default");
  const [previewImage, setPreviewImage] = useState(null);
  const [editingPortion, setEditingPortion] = useState(null);

  const previewDialogRef = useRef(null);
  const pressedOutsidePreviewRef = useRef(false);

  // Auth guard: redirect unauthenticated users to /welcome
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/welcome");
    }
  }, [authLoading, isAuthenticated, router]);

  // Native <dialog> sync for photo lightbox
  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;
    if (previewImage) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore in non-supporting test env
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [previewImage]);

  const curYear = currentDate ? currentDate.getFullYear() : 0;
  const curMonth = currentDate ? currentDate.getMonth() + 1 : 0;
  const dateStr = activeDateKey;
  const requestToken = `${dateStr}:${reloadSeq}`;
  const selectedHour =
    selectedHourState.dateKey === dateStr ? selectedHourState.hour : null;
  const syncingSummary = initialLoaded && settledToken !== requestToken;

  // Fetch daily summary when active date changes
  useEffect(() => {
    if (!isAuthenticated || !dateStr) return undefined;
    let isMounted = true;
    const activeToken = `${dateStr}:${reloadSeq}`;

    getDailySummary(dateStr)
      .then((data) => {
        if (!isMounted) return;
        setSummary(data);
        setLoadError(null);
        setSettledToken(activeToken);
        setInitialLoaded(true);
      })
      .catch((err) => {
        if (!isMounted) return;
        handleApiError(err);
        setLoadError(
          err?.message ||
            "Unable to load activity details. Please check your internet connection."
        );
        setSettledToken(activeToken);
        setInitialLoaded(true);
      });

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, dateStr, reloadSeq, handleApiError]);

  // Fetch calendar month data when year/month changes
  useEffect(() => {
    if (!isAuthenticated || !curYear || !curMonth) return undefined;
    let isMounted = true;

    getCalendarMonth(curYear, curMonth)
      .then((data) => {
        if (isMounted && data) {
          setCalendarData(data);
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        handleApiError(err);
        setLoadError((prev) =>
          prev ||
          err?.message ||
          "Unable to load monthly calendar data. Tap to retry."
        );
      });

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, curYear, curMonth, reloadSeq, handleApiError]);

  const selectDateObj = useCallback(
    (nextDate) => {
      const nextKey = formatDateKey(nextDate);
      if (nextKey) {
        setOverrideState({ baseQuery: queryDateKey, dateKey: nextKey });
      }
    },
    [queryDateKey]
  );

  const prevPeriod = () => {
    if (!currentDate) return;
    selectDateObj(safeNavigateDate(currentDate, period, -1));
  };

  const nextPeriod = () => {
    if (!currentDate) return;
    selectDateObj(safeNavigateDate(currentDate, period, 1));
  };

  const handleRetry = () => {
    setLoadError(null);
    setReloadSeq((n) => n + 1);
  };

  const toggleMealExpanded = (id) => {
    setExpandedMealIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleSortFilterPress = (filterKey) => {
    setMealSortFilter((prev) => (prev === filterKey ? "default" : filterKey));
  };

  const sortedMeals = useMemo(() => {
    if (!summary?.meals || !Array.isArray(summary.meals)) return [];
    const list = [...summary.meals];
    const getProtein = (m) => Number(m.total_protein ?? m.protein ?? 0);
    const getCarbs = (m) => Number(m.total_carbs ?? m.carbs ?? 0);
    const getFat = (m) => Number(m.total_fat ?? m.fat ?? 0);

    if (mealSortFilter === "protein") {
      return list.sort((a, b) => getProtein(b) - getProtein(a));
    }
    if (mealSortFilter === "carbs") {
      return list.sort((a, b) => getCarbs(b) - getCarbs(a));
    }
    if (mealSortFilter === "fat") {
      return list.sort((a, b) => getFat(b) - getFat(a));
    }
    return list;
  }, [summary, mealSortFilter]);

  const handleUpdateItemPortion = async (mealId, itemId, newQuantity) => {
    if (!requireAccess("Upgrade to CoreControl Pro to adjust meal portions.")) {
      return;
    }
    try {
      const updatedMeal = await updateFoodItemPortion(
        mealId,
        itemId,
        newQuantity
      );
      setSummary((prev) => applyUpdatedMealToSummary(prev, updatedMeal));
      showToast({
        type: "success",
        title: "Portion Updated",
        message: "Meal macros and daily totals updated.",
      });
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to adjust meal portions."
        )
      ) {
        return;
      }
      showToast(err?.message || "Could not update meal portion.", "error");
      throw err;
    }
  };

  const periodLabel = useMemo(() => {
    if (!currentDate) return "";
    if (period === "day") {
      return currentDate.toLocaleDateString("en-US", {
        weekday: "long",
        day: "numeric",
        month: "long",
      });
    }
    if (period === "week") {
      const start = new Date(currentDate);
      const day = start.getDay();
      const diffToMon = (day + 6) % 7;
      start.setDate(start.getDate() - diffToMon);
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      if (start.getMonth() === end.getMonth()) {
        return `${start.getDate()} - ${end.getDate()} ${end.toLocaleDateString("en-US", { month: "long" })}`;
      }
      return `${start.toLocaleDateString("en-US", { month: "short" })} ${start.getDate()} - ${end.toLocaleDateString("en-US", { month: "short" })} ${end.getDate()}`;
    }
    return currentDate.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
  }, [currentDate, period]);

  const eatenCals = summary?.total_calories || 0;
  const goalCals = summary?.calorie_goal || 2000;

  const hourlyData = useMemo(
    () => buildHourlyDistribution(summary?.meals),
    [summary?.meals]
  );

  const maxHourlyValue = useMemo(() => {
    const vals = hourlyData.map((h) => h.cals);
    const maxVal = Math.max(0, ...vals);
    if (maxVal === 0) return 600;
    return Math.max(400, Math.ceil(maxVal / 200) * 200);
  }, [hourlyData]);

  const weeklyData = useMemo(() => {
    if (!currentDate) return [];
    return buildWeeklyDistribution({
      currentDate,
      activeDateStr: dateStr,
      activeEatenCals: eatenCals,
      calendarData,
      goalCals,
    });
  }, [currentDate, dateStr, eatenCals, calendarData, goalCals]);

  const monthlyData = useMemo(() => {
    if (!curYear || !curMonth) return [];
    return buildMonthlyDistribution({
      curYear,
      curMonth,
      activeDateStr: dateStr,
      summary,
      calendarData,
      goalCals,
    });
  }, [calendarData, curYear, curMonth, dateStr, summary, goalCals]);

  const dayStats = useMemo(() => {
    const eaten = summary?.total_calories || 0;
    const goal = summary?.calorie_goal || goalCals;
    const remaining = summary?.remaining_calories ?? goal - eaten;
    return {
      eaten,
      goal,
      remaining,
      label1: "Cal Eaten",
      val1: eaten.toLocaleString(),
      label2: "Remaining",
      val2: remaining.toLocaleString(),
      isDanger: remaining < 0,
      label3: "Goal",
      val3: goal.toLocaleString(),
      subMetricVal: `${eaten.toLocaleString()} kcal eaten of ${goal.toLocaleString()} kcal`,
    };
  }, [summary, goalCals]);

  const weekStats = useMemo(
    () => calculateWeekAggregates(weeklyData, goalCals),
    [weeklyData, goalCals]
  );

  const monthStats = useMemo(() => {
    if (!curYear || !curMonth) {
      return {
        eaten: 0,
        goal: 0,
        remaining: 0,
        label1: "Month Total",
        val1: "0",
        label2: "Daily Avg",
        val2: "0/d",
        label3: "Monthly Goal",
        val3: "0",
        subMetricVal: "",
      };
    }
    return calculateMonthAggregates({
      curYear,
      curMonth,
      activeDateStr: dateStr,
      summary,
      calendarData,
      goalCals,
    });
  }, [calendarData, curYear, curMonth, dateStr, summary, goalCals]);

  const periodStats =
    period === "day" ? dayStats : period === "week" ? weekStats : monthStats;

  if (authLoading || !isAuthenticated || !currentDate || !initialLoaded) {
    return <ActivityLoadingShell />;
  }

  const renderStatsBanner = (stats) => (
    <section className={styles.statsRow} aria-label="Period calorie summary">
      <div className={styles.statBox}>
        <span className={`${styles.statVal} ${styles.statValPrimary}`}>
          {stats.val1}
        </span>
        <span className={styles.statLbl}>{stats.label1}</span>
      </div>
      <div className={styles.statDivider} aria-hidden="true" />
      <div className={styles.statBox}>
        <span
          className={`${styles.statVal} ${
            stats.isDanger ? styles.statValDanger : styles.statValPrimary
          }`}
        >
          {stats.val2}
        </span>
        <span className={styles.statLbl}>{stats.label2}</span>
      </div>
      <div className={styles.statDivider} aria-hidden="true" />
      <div className={styles.statBox}>
        <span className={styles.statVal}>{stats.val3}</span>
        <span className={styles.statLbl}>{stats.label3}</span>
      </div>
    </section>
  );

  const renderDayChart = () => (
    <section className={styles.chartContainer} aria-label="Hourly calorie intake">
      {selectedHour !== null ? (
        <div className={styles.chartTooltip} role="status">
          <span>{formatHourLabel(selectedHour)}</span>
          {" • "}
          <span className={styles.chartTooltipVal}>
            {(hourlyData[selectedHour]?.cals || 0).toLocaleString()} kcal
          </span>
        </div>
      ) : null}

      <div className={styles.hourlyChartWrap}>
        <div className={styles.gridLinesContainer} aria-hidden="true">
          <div className={styles.gridLineRow}>
            <span className={styles.gridLabel}>
              {formatYValue(maxHourlyValue)}
            </span>
            <div className={styles.gridLine} />
          </div>
          <div className={styles.gridLineRow}>
            <span className={styles.gridLabel}>
              {formatYValue(maxHourlyValue / 2)}
            </span>
            <div className={styles.gridLine} />
          </div>
          <div className={styles.gridLineRow}>
            <span className={styles.gridLabel}>0</span>
            <div className={`${styles.gridLine} ${styles.gridLineBase}`} />
          </div>
        </div>

        <div className={styles.barsArea}>
          {hourlyData.map((h) => {
            const val = h.cals;
            const pct = Math.min(100, Math.round((val / maxHourlyValue) * 100));
            const hasVal = val > 0;
            const isSelected = selectedHour === h.hour;
            return (
              <button
                key={h.hour}
                type="button"
                className={styles.barCol}
                onClick={() =>
                  setSelectedHourState({
                    dateKey: dateStr,
                    hour: isSelected ? null : h.hour,
                  })
                }
                aria-label={`${formatHourLabel(h.hour)}: ${val} kcal`}
                aria-pressed={isSelected}
              >
                <span
                  className={`${styles.barTrack} ${
                    isSelected ? styles.barTrackSelected : ""
                  }`}
                >
                  {hasVal ? (
                    <span
                      className={`${styles.barFill} ${
                        isSelected ? styles.barFillSelected : ""
                      }`}
                      style={{ height: `${Math.max(14, pct)}%` }}
                    />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>

        <div className={styles.xAxisRow} aria-hidden="true">
          {hourlyData.map((h) => {
            const labelMap = {
              0: "12a",
              4: "4a",
              8: "8a",
              12: "12p",
              16: "4p",
              20: "8p",
            };
            const lbl = labelMap[h.hour];
            return (
              <div key={h.hour} className={styles.xLabelCol}>
                {lbl ? <span className={styles.xLabel}>{lbl}</span> : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );

  const renderDayMacroBreakdown = () => {
    const p = Number(summary?.total_protein) || 0;
    const pGoal = Number(summary?.protein_goal) || 150;
    const c = Number(summary?.total_carbs) || 0;
    const cGoal = Number(summary?.carbs_goal) || 200;
    const f = Number(summary?.total_fat) || 0;
    const fGoal = Number(summary?.fat_goal) || 65;

    const pCals = Math.round(p * 4);
    const cCals = Math.round(c * 4);
    const fCals = Math.round(f * 9);
    const macroCalsTotal = pCals + cCals + fCals;

    const pPct = pGoal > 0 ? Math.round((p / pGoal) * 100) : 0;
    const cPct = cGoal > 0 ? Math.round((c / cGoal) * 100) : 0;
    const fPct = fGoal > 0 ? Math.round((f / fGoal) * 100) : 0;

    const pRatio = macroCalsTotal > 0 ? (pCals / macroCalsTotal) * 100 : 33.3;
    const cRatio = macroCalsTotal > 0 ? (cCals / macroCalsTotal) * 100 : 33.3;
    const fRatio = macroCalsTotal > 0 ? (fCals / macroCalsTotal) * 100 : 33.4;
    const rawRatios = [pRatio, cRatio, fRatio];
    const floored = rawRatios.map(Math.floor);
    const rem = 100 - floored.reduce((a, b) => a + b, 0);
    const order = rawRatios
      .map((val, idx) => ({ idx, frac: val - floored[idx] }))
      .sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < rem; i++) {
      floored[order[i % 3].idx] += 1;
    }
    const [pRatioPct, cRatioPct, fRatioPct] = floored;

    return (
      <section
        className={styles.macroBreakdownCard}
        aria-label="All-Day Macro Breakdown"
      >
        <div className={styles.macroCardHeader}>
          <div>
            <h2 className={styles.macroCardTitle}>All-Day Macro Breakdown</h2>
            <p className={styles.macroCardSubTitle}>
              {macroCalsTotal > 0
                ? `${macroCalsTotal.toLocaleString()} kcal from macronutrients`
                : "Target nutrition balance for today"}
            </p>
          </div>
          <span className={styles.macroRatioBadge}>
            {macroCalsTotal > 0
              ? `${pRatioPct}% P • ${cRatioPct}% C • ${fRatioPct}% F`
              : "P · C · F"}
          </span>
        </div>

        {macroCalsTotal > 0 ? (
          <div className={styles.stackedMacroBar} aria-hidden="true">
            <div
              className={styles.stackedMacroSegment}
              style={{
                width: `${pRatio}%`,
                backgroundColor: "var(--color-protein)",
              }}
            />
            <div
              className={styles.stackedMacroSegment}
              style={{
                width: `${cRatio}%`,
                backgroundColor: "var(--color-carbs)",
              }}
            />
            <div
              className={styles.stackedMacroSegment}
              style={{
                width: `${fRatio}%`,
                backgroundColor: "var(--color-fat)",
              }}
            />
          </div>
        ) : null}

        <div className={styles.macroRowsContainer}>
          <div className={styles.macroDetailRow}>
            <div className={styles.macroDetailHeader}>
              <div className={styles.macroLabelWithIcon}>
                <span
                  className={styles.macroDot}
                  style={{ backgroundColor: "var(--color-protein)" }}
                />
                <span className={styles.macroDetailName}>Protein</span>
                <span className={styles.macroDetailCalSub}>({pCals} kcal)</span>
              </div>
              <span className={styles.macroDetailValues}>
                <span
                  className={styles.macroDetailCurrent}
                  style={{ color: "var(--color-protein-text)" }}
                >
                  {p}g
                </span>
                <span className={styles.macroDetailGoal}>
                  {" "}
                  / {pGoal}g ({pPct}%)
                </span>
              </span>
            </div>
            <div className={styles.macroBarTrack}>
              <div
                className={styles.macroBarFill}
                style={{
                  width: `${Math.min(100, pPct)}%`,
                  backgroundColor: "var(--color-protein)",
                }}
              />
            </div>
          </div>

          <div className={styles.macroDetailRow}>
            <div className={styles.macroDetailHeader}>
              <div className={styles.macroLabelWithIcon}>
                <span
                  className={styles.macroDot}
                  style={{ backgroundColor: "var(--color-carbs)" }}
                />
                <span className={styles.macroDetailName}>Carbs</span>
                <span className={styles.macroDetailCalSub}>({cCals} kcal)</span>
              </div>
              <span className={styles.macroDetailValues}>
                <span
                  className={styles.macroDetailCurrent}
                  style={{ color: "var(--color-carbs-text)" }}
                >
                  {c}g
                </span>
                <span className={styles.macroDetailGoal}>
                  {" "}
                  / {cGoal}g ({cPct}%)
                </span>
              </span>
            </div>
            <div className={styles.macroBarTrack}>
              <div
                className={styles.macroBarFill}
                style={{
                  width: `${Math.min(100, cPct)}%`,
                  backgroundColor: "var(--color-carbs)",
                }}
              />
            </div>
          </div>

          <div className={styles.macroDetailRow}>
            <div className={styles.macroDetailHeader}>
              <div className={styles.macroLabelWithIcon}>
                <span
                  className={styles.macroDot}
                  style={{ backgroundColor: "var(--color-fat)" }}
                />
                <span className={styles.macroDetailName}>Fat</span>
                <span className={styles.macroDetailCalSub}>({fCals} kcal)</span>
              </div>
              <span className={styles.macroDetailValues}>
                <span
                  className={styles.macroDetailCurrent}
                  style={{ color: "var(--color-fat-text)" }}
                >
                  {f}g
                </span>
                <span className={styles.macroDetailGoal}>
                  {" "}
                  / {fGoal}g ({fPct}%)
                </span>
              </span>
            </div>
            <div className={styles.macroBarTrack}>
              <div
                className={styles.macroBarFill}
                style={{
                  width: `${Math.min(100, fPct)}%`,
                  backgroundColor: "var(--color-fat)",
                }}
              />
            </div>
          </div>
        </div>
      </section>
    );
  };

  const renderDayActivities = () => (
    <section aria-label="Logged Meals">
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>
          Logged Meals{" "}
          {summary?.meals?.length ? `(${summary.meals.length})` : ""}
        </h2>
      </div>

      <div className={styles.mealFilterRow} role="group" aria-label="Sort logged meals">
        {[
          { key: "default", label: "Default" },
          { key: "protein", label: "Protein ↓" },
          { key: "carbs", label: "Carbs ↓" },
          { key: "fat", label: "Fat ↓" },
        ].map((f) => {
          const isActive = mealSortFilter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              className={`${styles.mealFilterPill} ${
                isActive ? styles.mealFilterPillActive : ""
              }`}
              onClick={() => handleSortFilterPress(f.key)}
              aria-pressed={isActive}
              aria-label={`Sort meals by ${f.label}`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {sortedMeals.length === 0 ? (
        <div className={styles.emptyMealBox}>
          <PlateUtensilsIcon size={32} color="var(--color-text-tertiary)" />
          <p className={styles.emptyMealText}>No meals logged for this date</p>
        </div>
      ) : (
        sortedMeals.map((m) => {
          let timeStr = m.meal_type ? m.meal_type.toUpperCase() : "MEAL";
          const dateVal = m.logged_at || m.created_at;
          if (dateVal) {
            const d = new Date(dateVal);
            if (!Number.isNaN(d.getTime())) {
              const formattedTime = d.toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
                hour12: true,
              });
              timeStr = m.meal_type
                ? `${m.meal_type.toUpperCase()} • ${formattedTime}`
                : formattedTime;
            }
          }

          const isExpanded = Boolean(expandedMealIds[m.id]);
          const hasItems =
            Array.isArray(m.food_items) && m.food_items.length > 0;
          const activeImageUrl = m.image_url || getLocalCachedMealImage(m.id);

          return (
            <article
              key={m.id}
              className={`${styles.activityCard} ${styles.activityMealCard} ${
                isExpanded ? styles.activityCardExpanded : ""
              }`}
            >
              <div className={styles.activityRowFlex}>
                {activeImageUrl ? (
                  <button
                    type="button"
                    className={styles.activityMealThumbContainer}
                    onClick={() => setPreviewImage(activeImageUrl)}
                    aria-label={`View photo for ${m.raw_input || m.meal_type || "meal"}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={activeImageUrl}
                      alt={m.raw_input || m.meal_type || "Meal"}
                      className={styles.activityMealThumb}
                    />
                    <span className={styles.activityMealThumbBadge}>VIEW</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  className={styles.mealHeaderTrigger}
                  onClick={() => toggleMealExpanded(m.id)}
                  aria-expanded={isExpanded}
                  aria-label={`${m.raw_input || m.meal_type || "Meal"}, ${m.total_calories || 0} kcal. Tap to ${isExpanded ? "collapse" : "expand"} details.`}
                >
                  {!activeImageUrl ? (
                    <span className={styles.activityIconBox} aria-hidden="true">
                      <span className={styles.activityIconText}>
                        {getMealLetter(m.meal_type)}
                      </span>
                    </span>
                  ) : null}

                  <span className={styles.activityDetails}>
                    <span className={styles.activityTopRow}>
                      <span className={styles.activityTime}>{timeStr}</span>
                      <span className={styles.activityChevron} aria-hidden="true">
                        {isExpanded ? (
                          <ChevronUpIcon size={16} color="var(--color-primary)" />
                        ) : (
                          <ChevronDownIcon size={16} color="var(--color-primary)" />
                        )}
                      </span>
                    </span>
                    <span
                      className={styles.activityName}
                      style={{ display: "block" }}
                    >
                      {m.raw_input || m.meal_type}
                    </span>
                    <span
                      className={styles.activityMeta}
                      style={{ display: "block" }}
                    >
                      {m.total_calories} kcal eaten • P: {m.total_protein || 0}g
                      {" | "}C: {m.total_carbs || 0}g | F: {m.total_fat || 0}g
                    </span>
                  </span>
                </button>
              </div>

              {isExpanded ? (
                <div className={styles.expandedDetailsContainer}>
                  {activeImageUrl ? (
                    <button
                      type="button"
                      className={styles.expandedImageBannerContainer}
                      onClick={() => setPreviewImage(activeImageUrl)}
                      aria-label="Enlarge meal photo"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeImageUrl}
                        alt={m.raw_input || m.meal_type || "Meal"}
                        className={styles.expandedImageBanner}
                      />
                      <span className={styles.expandedImageOverlay}>
                        Tap to enlarge photo
                      </span>
                    </button>
                  ) : null}

                  <div className={styles.expandedMacroRow}>
                    <div
                      className={`${styles.expandedMacroPill} ${styles.expandedMacroPillProtein}`}
                    >
                      <span className={styles.expandedMacroLabel}>PROTEIN</span>
                      <span
                        className={styles.expandedMacroVal}
                        style={{ color: "var(--color-protein)" }}
                      >
                        {m.total_protein || 0}g
                      </span>
                    </div>
                    <div
                      className={`${styles.expandedMacroPill} ${styles.expandedMacroPillCarbs}`}
                    >
                      <span className={styles.expandedMacroLabel}>CARBS</span>
                      <span
                        className={styles.expandedMacroVal}
                        style={{ color: "var(--color-carbs)" }}
                      >
                        {m.total_carbs || 0}g
                      </span>
                    </div>
                    <div
                      className={`${styles.expandedMacroPill} ${styles.expandedMacroPillFat}`}
                    >
                      <span className={styles.expandedMacroLabel}>FAT</span>
                      <span
                        className={styles.expandedMacroVal}
                        style={{ color: "var(--color-fat-text)" }}
                      >
                        {m.total_fat || 0}g
                      </span>
                    </div>
                  </div>

                  {hasItems ? (
                    <div className={styles.expandedFoodItemsBox}>
                      <div className={styles.expandedFoodItemsHeader}>
                        <span className={styles.expandedFoodItemsTitle}>
                          ITEMS IN THIS MEAL
                        </span>
                        <span className={styles.expandedFoodItemsCount}>
                          {m.food_items.length}{" "}
                          {m.food_items.length === 1 ? "item" : "items"}
                        </span>
                      </div>

                      {m.food_items.map((item, idx) => {
                        const portionLabel = formatPortion(
                          item.quantity,
                          item.unit
                        );
                        return (
                          <div
                            key={item.id || idx}
                            className={styles.expandedFoodItemRow}
                          >
                            <div className={styles.expandedFoodItemLeft}>
                              <div className={styles.expandedFoodItemNameRow}>
                                <span className={styles.expandedFoodItemName}>
                                  {item.name}
                                </span>
                                {portionLabel ? (
                                  item.id ? (
                                    <button
                                      type="button"
                                      className={`${styles.expandedFoodItemPortion} ${styles.expandedFoodItemPortionEditable}`}
                                      onClick={() =>
                                        setEditingPortion({ mealId: m.id, item })
                                      }
                                      aria-label={`Edit portion for ${item.name}`}
                                    >
                                      <span>{portionLabel}</span>
                                      <EditIcon
                                        size={11}
                                        color="var(--color-primary)"
                                      />
                                    </button>
                                  ) : (
                                    <span className={styles.expandedFoodItemPortion}>
                                      {portionLabel}
                                    </span>
                                  )
                                ) : null}
                              </div>
                              <span className={styles.expandedFoodItemMacros}>
                                P: {item.protein || 0}g · C: {item.carbs || 0}g
                                {" · "}F: {item.fat || 0}g
                              </span>
                            </div>
                            <span className={styles.expandedFoodItemCals}>
                              {item.calories} kcal
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className={styles.singleItemNote}>
                      <p className={styles.singleItemNoteText}>
                        Logged description: &ldquo;{m.raw_input}&rdquo;
                      </p>
                    </div>
                  )}
                </div>
              ) : null}
            </article>
          );
        })
      )}
    </section>
  );

  const renderWeekChart = () => (
    <section
      className={styles.chartContainer}
      aria-label="Weekly calorie distribution"
    >
      <div className={styles.weeklyChartArea}>
        {weeklyData.map((w) => {
          const maxVal = w.goal || 2000;
          const currentVal = w.cals;
          const pct = Math.min(100, Math.round((currentVal / maxVal) * 100));
          const isOver = w.cals > (w.goal || 2000);
          return (
            <div key={w.dateStr} className={styles.weeklyCol}>
              <span className={styles.weeklyVal}>{w.cals}</span>
              <div className={styles.weeklyTrack}>
                {currentVal > 0 ? (
                  <div
                    className={`${styles.weeklyFill} ${
                      isOver ? styles.weeklyFillOver : ""
                    }`}
                    style={{ height: `${Math.max(14, pct)}%` }}
                  />
                ) : null}
              </div>
              <span className={styles.weeklyDayName}>{w.dayName}</span>
              <span className={styles.weeklyDayNum}>{w.dayNum}</span>
            </div>
          );
        })}
      </div>
    </section>
  );

  const renderWeekActivities = () => (
    <section aria-label="Daily Intake Breakdown">
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>Daily Intake Breakdown</h2>
      </div>
      {weeklyData.map((w) => (
        <div
          key={w.dateStr}
          className={`${styles.activityCard} ${styles.activityRowFlex}`}
        >
          <div className={styles.activityIconBox} aria-hidden="true">
            <span className={styles.activityIconText}>
              {w.cals > 0 ? "CAL" : "—"}
            </span>
          </div>
          <div className={styles.activityDetails}>
            <span className={styles.activityTime}>
              {w.dayName}, {w.dayNum}
            </span>
            <p className={styles.activityName}>
              {w.cals > 0
                ? `${w.cals.toLocaleString()} kcal eaten`
                : "No meals logged"}
            </p>
            <p className={styles.activityMeta}>
              Goal: {w.goal.toLocaleString()} kcal{" "}
              {w.cals > 0 && w.goal > 0 ? `• ${Math.round((w.cals / w.goal) * 100)}%` : ""}
            </p>
          </div>
        </div>
      ))}
    </section>
  );

  const renderMonthChart = () => (
    <section
      className={styles.chartContainer}
      aria-label={gridExpanded ? "Calendar View" : "Monthly Trend"}
    >
      <div className={styles.monthSectionContainer}>
        <div className={styles.monthHeaderRow}>
          <span className={styles.monthHeaderTitle}>
            {gridExpanded ? "Calendar View" : `${monthlyData.length}-Week Trend`}
          </span>
          <button
            type="button"
            className={styles.compactToggleBtn}
            onClick={() => setGridExpanded((prev) => !prev)}
          >
            {gridExpanded ? "Show Chart" : "Show Full Month"}
          </button>
        </div>

        {gridExpanded ? (
          <div className={styles.calendarGridWrapper}>
            <CalendarGrid
              year={curYear}
              month={curMonth}
              calendarData={calendarData}
              selectedDate={currentDate}
              calendarGoal={goalCals}
              onSelectDate={(newDate) => {
                const d = new Date(newDate);
                d.setHours(12, 0, 0, 0);
                selectDateObj(d);
                setPeriod("day");
              }}
              onChangeMonth={(y, m) => {
                const daysInNewMonth = new Date(y, m, 0).getDate();
                const safeDay = Math.min(currentDate.getDate(), daysInNewMonth);
                selectDateObj(new Date(y, m - 1, safeDay, 12, 0, 0));
              }}
            />
          </div>
        ) : (
          <div className={styles.monthlyChartArea}>
            {monthlyData.map((m) => {
              const maxVal = m.max || 14000;
              const pct = Math.min(100, Math.round((m.val / maxVal) * 100));
              return (
                <div key={m.label} className={styles.monthlyCol}>
                  <span className={styles.monthlyVal}>{m.val}</span>
                  <div className={styles.monthlyTrack}>
                    {m.val > 0 ? (
                      <div
                        className={styles.monthlyFill}
                        style={{ height: `${Math.max(15, pct)}%` }}
                      />
                    ) : null}
                  </div>
                  <span className={styles.monthlyLabel}>{m.label}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );

  const renderMonthActivities = () => {
    const activeDays = (calendarData?.days || []).filter(
      (d) => d.total_calories > 0
    );
    return (
      <section aria-label="Monthly History">
        <div className={styles.sectionHeader}>
          <h2 className={styles.sectionTitle}>Monthly History</h2>
        </div>
        {activeDays.length === 0 ? (
          <div className={styles.emptyMealBox}>
            <PlateUtensilsIcon size={32} color="var(--color-text-tertiary)" />
            <p className={styles.emptyMealText}>No meals logged this month</p>
          </div>
        ) : (
          activeDays.map((d) => (
            <Link
              key={d.date}
              href={`/?date=${d.date}`}
              className={`${styles.activityCard} ${styles.activityHistoryCard}`}
              aria-label={`View meals logged for ${d.date}`}
            >
              <div className={styles.activityIconBox} aria-hidden="true">
                <span className={styles.activityIconText}>CAL</span>
              </div>
              <div className={styles.activityDetails}>
                <span className={styles.activityTime}>{d.date}</span>
                <p className={styles.activityName}>
                  {d.total_calories.toLocaleString()} kcal eaten
                </p>
                <p className={styles.activityMeta}>
                  Goal: {(d.calorie_goal || goalCals).toLocaleString()} kcal • P:{" "}
                  {d.total_protein || 0}g
                </p>
              </div>
              <div className={styles.activityArrowBox} aria-hidden="true">
                <ChevronRightIcon size={16} color="var(--color-text-secondary)" />
              </div>
            </Link>
          ))
        )}
      </section>
    );
  };

  return (
    <main className={styles.main}>
      <ScreenHeader title="My activity" backHref="/" maxWidth="560px" />

      <div className={styles.stickyHeader}>
        <div className={styles.stickyInner}>
          {!hasAccess ? (
            <div className={styles.upgradeBanner}>
              <div className={styles.upgradeBannerText}>
                <p className={styles.upgradeBannerTitle}>Continue on the FitScan App</p>
                <p className={styles.upgradeBannerSub}>
                  Download the Android app to continue or upgrade for full nutrition insights.
                </p>
              </div>
              <button
                type="button"
                className={styles.upgradeBannerBtn}
                onClick={() =>
                  openUpgradeModal(
                    "Your 7-day web trial has ended. Download the FitScan app on Google Play to continue or upgrade."
                  )
                }
              >
                Get App
              </button>
            </div>
          ) : null}

          <div className={styles.tabBar} role="tablist" aria-label="Activity period">
            {PERIOD_ORDER.map((p) => {
              const isActive = period === p;
              return (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`${styles.tabItem} ${
                    isActive ? styles.tabItemActive : ""
                  }`}
                  onClick={() => setPeriod(p)}
                >
                  {p.charAt(0).toUpperCase() + p.slice(1)}
                </button>
              );
            })}
          </div>

          <div className={styles.dateSelectorRow}>
            <button
              type="button"
              className={styles.dateNavBtn}
              onClick={prevPeriod}
              aria-label={`Previous ${period}`}
            >
              <ChevronLeftIcon size={18} color="var(--color-text-primary)" />
            </button>

            <div className={styles.dateCenterInfo}>
              <span className={styles.dateTitle}>{periodLabel}</span>
              <span className={styles.subMetricVal}>
                {periodStats.subMetricVal}
              </span>
            </div>

            <button
              type="button"
              className={styles.dateNavBtn}
              onClick={nextPeriod}
              aria-label={`Next ${period}`}
            >
              <ChevronRightIcon size={18} color="var(--color-text-primary)" />
            </button>
          </div>
        </div>
      </div>

      <div className={styles.container}>
        {loadError ? (
          <button
            type="button"
            className={styles.errorCard}
            onClick={handleRetry}
            aria-label="Activity data load error. Tap to retry."
          >
            <span className={styles.errorCardLeft}>
              <AlertTriangleIcon size={18} color="var(--color-danger-text)" />
              <span className={styles.errorCardText}>
                <span className={styles.errorCardTitle}>
                  Unable to Load Activity
                </span>
                <span className={styles.errorCardSub}>{loadError}</span>
              </span>
            </span>
            <span className={styles.retryPill}>
              <RefreshIcon size={13} color="var(--color-text-on-primary)" />
              <span>Tap to Retry</span>
            </span>
          </button>
        ) : null}

        {syncingSummary ? (
          <p className={styles.inlineSyncNotice}>Refreshing nutrition data...</p>
        ) : null}

        {period === "day" ? (
          <>
            {renderStatsBanner(dayStats)}
            {renderDayChart()}
            {renderDayMacroBreakdown()}
            {renderDayActivities()}
          </>
        ) : period === "week" ? (
          <>
            {renderStatsBanner(weekStats)}
            {renderWeekChart()}
            {renderWeekActivities()}
          </>
        ) : (
          <>
            {renderStatsBanner(monthStats)}
            {renderMonthChart()}
            {renderMonthActivities()}
          </>
        )}
      </div>

      <dialog
        ref={previewDialogRef}
        className={styles.imageDialog}
        aria-label="Meal photo preview"
        closedby="any"
        onCancel={(e) => {
          e.preventDefault();
          setPreviewImage(null);
        }}
        onPointerDown={(e) => {
          const dialog = previewDialogRef.current;
          if (!dialog) return;
          const rect = dialog.getBoundingClientRect();
          pressedOutsidePreviewRef.current =
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom;
        }}
        onPointerUp={(e) => {
          const dialog = previewDialogRef.current;
          if (!dialog || !pressedOutsidePreviewRef.current) return;
          const rect = dialog.getBoundingClientRect();
          const releasedOutside =
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom;
          pressedOutsidePreviewRef.current = false;
          if (releasedOutside) {
            setPreviewImage(null);
          }
        }}
      >
        {previewImage ? (
          <div className={styles.imageModalBody}>
            <button
              type="button"
              className={styles.imageModalClose}
              onClick={() => setPreviewImage(null)}
              autoFocus
            >
              <CloseIcon size={14} color="var(--color-text-primary)" />
              <span>Close</span>
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewImage}
              alt="Enlarged meal preview"
              className={styles.imageModalImg}
            />
          </div>
        ) : null}
      </dialog>

      <PortionEditModal
        visible={Boolean(editingPortion)}
        mealId={editingPortion?.mealId}
        item={editingPortion?.item}
        onClose={() => setEditingPortion(null)}
        onSave={handleUpdateItemPortion}
      />
    </main>
  );
}

export default function ActivityPage() {
  return (
    <Suspense fallback={<ActivityLoadingShell />}>
      <ActivityContent />
    </Suspense>
  );
}
