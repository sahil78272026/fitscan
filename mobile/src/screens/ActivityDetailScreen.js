import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  useWindowDimensions,
  Image,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CalendarGrid from '../components/CalendarGrid';
import PortionEditModal from '../components/PortionEditModal';
import { getDailySummary, getCalendarMonth, updateFoodItemPortion } from '../services/api';
import useSubscription from '../hooks/useSubscription';
import { colors } from '../theme';
import { font } from '../theme/tokens';
import { spring, clamp01 } from '../motion/spring';
import {
  formatDateKey,
  buildHourlyDistribution,
  buildWeeklyDistribution,
  calculateWeekAggregates,
  buildMonthlyDistribution,
  calculateMonthAggregates,
  safeNavigateDate,
} from '../utils/stepMetrics';
import { formatPortion, applyUpdatedMealToSummary } from '../utils/formatPortion';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function ChevronRightIcon({ size = 16, color = colors.textSecondary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M9 18l6-6-6-6" />
    </Svg>
  );
}

function formatYValue(num) {
  if (num >= 1000) {
    const k = num / 1000;
    return k % 1 === 0 ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return `${Math.round(num)}`;
}

export default function ActivityDetailScreen({ navigation, route }) {
  const { hasAccess, handleApiError, openUpgradeModal } = useSubscription();
  const initialDateStr = route.params?.selectedDate;
  const initialSummary = route.params?.summary;
  const initialCalendarData = route.params?.calendarData;

  const [period, setPeriod] = useState('day'); // 'day' | 'week' | 'month'
  const [selectedHour, setSelectedHour] = useState(null);
  const [currentDate, setCurrentDate] = useState(() => {
    if (initialDateStr) {
      const parts = initialDateStr.split('-');
      if (parts.length === 3) {
        return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 12, 0, 0);
      }
    }
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    return d;
  });

  const [summary, setSummary] = useState(initialSummary || null);
  const [calendarData, setCalendarData] = useState(initialCalendarData || null);
  const hasUsedInitialSummary = useRef(false);
  const hasUsedInitialCalendar = useRef(false);
  const [gridExpanded, setGridExpanded] = useState(false);
  const [motionT, setMotionT] = useState(0);
  const [expandedMealIds, setExpandedMealIds] = useState({});
  const [selectedWeekDate, setSelectedWeekDate] = useState(null);
  const [selectedMonthDate, setSelectedMonthDate] = useState(null);
  const [dayMacroCache, setDayMacroCache] = useState({});
  const [previewImage, setPreviewImage] = useState(null);

  const ensureDayMacros = async (targetDateStr) => {
    if (!targetDateStr || targetDateStr === dateStr || dayMacroCache[targetDateStr]) return;
    try {
      const data = await getDailySummary(targetDateStr);
      if (data) {
        setDayMacroCache((prev) => ({
          ...prev,
          [targetDateStr]: {
            protein: Math.round(Number(data.total_protein) || 0),
            carbs: Math.round(Number(data.total_carbs) || 0),
            fat: Math.round(Number(data.total_fat) || 0),
          },
        }));
      }
    } catch {
      // Ignore silent fetch error
    }
  };

  useEffect(() => {
    let cur = 0;
    const dt = 1 / 60;
    setMotionT(0);
    const id = setInterval(() => {
      cur = Math.min(1.2, cur + dt);
      setMotionT(cur);
      if (cur >= 1.2) clearInterval(id);
    }, 1000 / 60);
    return () => clearInterval(id);
  }, [period, currentDate]);

  const chartSpring = clamp01(spring(motionT, 'settle', 0, 1));

  const toggleMealExpanded = (id) => {
    setExpandedMealIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  // R2: Nutrient sorting filter state: 'default' | 'protein' | 'carbs' | 'fat'
  const [mealSortFilter, setMealSortFilter] = useState('default');

  const handleSortFilterPress = (filterKey) => {
    setMealSortFilter((prev) => (prev === filterKey ? 'default' : filterKey));
  };

  // Pure non-mutating sorted meals hook
  const sortedMeals = useMemo(() => {
    if (!summary?.meals || !Array.isArray(summary.meals)) return [];
    const list = [...summary.meals];

    const getProtein = (m) => Number(m.total_protein ?? m.protein ?? 0);
    const getCarbs = (m) => Number(m.total_carbs ?? m.carbs ?? 0);
    const getFat = (m) => Number(m.total_fat ?? m.fat ?? 0);

    if (mealSortFilter === 'protein') {
      return list.sort((a, b) => getProtein(b) - getProtein(a));
    }
    if (mealSortFilter === 'carbs') {
      return list.sort((a, b) => getCarbs(b) - getCarbs(a));
    }
    if (mealSortFilter === 'fat') {
      return list.sort((a, b) => getFat(b) - getFat(a));
    }
    return list; // Preserves default order
  }, [summary?.meals, mealSortFilter]);

  const [localMealImages, setLocalMealImages] = useState({});
  const [editingPortion, setEditingPortion] = useState(null);

  const handleUpdateItemPortion = async (mealId, itemId, newQuantity) => {
    if (!requireAccess('Upgrade to CoreControl Pro to adjust meal portions.')) {
      return;
    }
    try {
      const updatedMeal = await updateFoodItemPortion(mealId, itemId, newQuantity);
      setSummary((prev) => applyUpdatedMealToSummary(prev, updatedMeal));
    } catch (err) {
      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to adjust meal portions.')) {
        return;
      }
      Alert.alert('Update Failed', err.message || 'Could not update meal portion.');
      throw err;
    }
  };

  useEffect(() => {
    let isMounted = true;
    const meals = Array.isArray(summary?.meals) ? summary.meals : [];
    const missingIds = meals.filter((m) => !m?.image_url && m?.id).map((m) => m.id);
    if (missingIds.length === 0) return;

    const keys = missingIds.map((id) => `fitscan_local_meal_img_${id}`);
    AsyncStorage.multiGet(keys)
      .then((entries) => {
        if (!isMounted) return;
        const resolved = {};
        entries.forEach(([key, val]) => {
          if (val) {
            const mealId = key.replace('fitscan_local_meal_img_', '');
            resolved[mealId] = val;
          }
        });
        if (Object.keys(resolved).length > 0) {
          setLocalMealImages((prev) => ({ ...prev, ...resolved }));
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [summary?.meals]);

  // Tab order & Horizontal Paging for buttery-smooth sliding
  const { width: windowWidth } = useWindowDimensions();
  const horizontalScrollRef = useRef(null);
  const currentPageRef = useRef(0);
  const periodOrder = ['day', 'week', 'month'];

  const handleTabPress = (p, idx) => {
    currentPageRef.current = idx;
    setPeriod(p);
    horizontalScrollRef.current?.scrollTo({
      x: idx * windowWidth,
      animated: true,
    });
  };

  const onMomentumScrollEnd = (e) => {
    if (!windowWidth || windowWidth <= 0) return;
    const page = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
    if (page >= 0 && page < periodOrder.length) {
      currentPageRef.current = page;
      const newPeriod = periodOrder[page];
      if (newPeriod && newPeriod !== period) {
        setPeriod(newPeriod);
      }
    }
  };

  useEffect(() => {
    const idx = periodOrder.indexOf(period);
    if (idx >= 0 && idx !== currentPageRef.current && horizontalScrollRef.current && windowWidth > 0) {
      currentPageRef.current = idx;
      horizontalScrollRef.current.scrollTo({
        x: idx * windowWidth,
        animated: true,
      });
    }
  }, [period, windowWidth]);

  const curYear = currentDate.getFullYear();
  const curMonth = currentDate.getMonth() + 1;

  // Synchronize data whenever selected date changes
  const dateStr = useMemo(() => {
    const y = currentDate.getFullYear();
    const m = String(currentDate.getMonth() + 1).padStart(2, '0');
    const d = String(currentDate.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, [currentDate]);

  // Synchronize meal summary for active date from backend API
  useEffect(() => {
    let isMounted = true;
    setSelectedHour(null);

    // Skip redundant initial refetch if valid initialSummary was provided via route params on mount
    if (!hasUsedInitialSummary.current && initialSummary) {
      hasUsedInitialSummary.current = true;
      return;
    }

    getDailySummary(dateStr)
      .then((data) => {
        if (isMounted) setSummary(data);
      })
      .catch((err) => {
        handleApiError(err);
      });

    return () => {
      isMounted = false;
    };
  }, [currentDate, dateStr, handleApiError]);

  // Dynamically fetch calendar month whenever month changes
  useEffect(() => {
    let isMounted = true;

    // Skip redundant initial refetch if valid initialCalendarData was provided via route params on mount
    if (!hasUsedInitialCalendar.current && initialCalendarData) {
      hasUsedInitialCalendar.current = true;
      return;
    }

    getCalendarMonth(curYear, curMonth)
      .then((data) => {
        if (isMounted && data) setCalendarData(data);
      })
      .catch((err) => {
        handleApiError(err);
      });
    return () => {
      isMounted = false;
    };
  }, [curYear, curMonth, handleApiError]);


  // Period navigation
  const prevPeriod = () => {
    setCurrentDate((prev) => safeNavigateDate(prev, period, -1));
  };

  const nextPeriod = () => {
    setCurrentDate((prev) => safeNavigateDate(prev, period, 1));
  };

  // Date heading label
  const periodLabel = useMemo(() => {
    if (period === 'day') {
      return currentDate.toLocaleDateString('en-US', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });
    } else if (period === 'week') {
      const start = new Date(currentDate);
      const day = start.getDay();
      const diffToMon = (day + 6) % 7;
      start.setDate(start.getDate() - diffToMon);
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      if (start.getMonth() === end.getMonth()) {
        return `${start.getDate()} - ${end.getDate()} ${end.toLocaleDateString('en-US', { month: 'long' })}`;
      }
      return `${start.toLocaleDateString('en-US', { month: 'short' })} ${start.getDate()} - ${end.toLocaleDateString('en-US', { month: 'short' })} ${end.getDate()}`;
    } else {
      return currentDate.toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      });
    }
  }, [currentDate, period]);

  const eatenCals = summary?.total_calories || 0;
  const goalCals = summary?.calorie_goal || 2000;
  const remainingCals = summary?.remaining_calories ?? (goalCals - eatenCals);

  // 24-hour distribution for day view
  const hourlyData = useMemo(() => {
    return buildHourlyDistribution(summary?.meals);
  }, [summary?.meals]);

  const maxHourlyValue = useMemo(() => {
    const vals = hourlyData.map((h) => h.cals);
    const maxVal = Math.max(0, ...vals);
    if (maxVal === 0) return 600;
    return Math.max(400, Math.ceil(maxVal / 200) * 200);
  }, [hourlyData]);

  // 7-day distribution for week view (Monday - Sunday)
  const weeklyData = useMemo(() => {
    return buildWeeklyDistribution({
      currentDate,
      activeDateStr: dateStr,
      activeEatenCals: eatenCals,
      calendarData,
      goalCals,
    });
  }, [currentDate, dateStr, eatenCals, calendarData, goalCals]);

  // Dynamic calendar weeks distribution for month view (Monday - Sunday, zero overlap)
  const monthlyData = useMemo(() => {
    return buildMonthlyDistribution({
      curYear,
      curMonth,
      activeDateStr: dateStr,
      summary,
      calendarData,
      goalCals,
    });
  }, [calendarData, curYear, curMonth, dateStr, summary, goalCals]);

  // Dynamic period metrics (Day, Week, Month)
  const dayStats = useMemo(() => {
    const eaten = summary?.total_calories || 0;
    const goal = summary?.calorie_goal || goalCals;
    const remaining = summary?.remaining_calories ?? (goal - eaten);
    const mealCount = summary?.meal_count || summary?.meals?.length || 0;
    const pctOfGoal = goal > 0 ? Math.round((eaten / goal) * 100) : 0;
    return {
      eaten,
      goal,
      remaining,
      label1: 'Cal Eaten',
      val1: eaten.toLocaleString(),
      label2: 'Remaining',
      val2: remaining.toLocaleString(),
      val2Color: remaining < 0 ? '#f85149' : '#00D287',
      label3: 'Goal',
      val3: goal.toLocaleString(),
      subMetricVal: `${mealCount} ${mealCount === 1 ? 'meal' : 'meals'} · ${pctOfGoal}% of target`,
    };
  }, [summary, goalCals]);

  const weekStats = useMemo(() => {
    return calculateWeekAggregates(weeklyData, goalCals);
  }, [weeklyData, goalCals]);

  const monthStats = useMemo(() => {
    return calculateMonthAggregates({
      curYear,
      curMonth,
      activeDateStr: dateStr,
      summary,
      calendarData,
      goalCals,
    });
  }, [calendarData, curYear, curMonth, dateStr, summary, goalCals]);

  const periodStats = period === 'day' ? dayStats : period === 'week' ? weekStats : monthStats;

  // --- Helper Renderers for Modular, Buttery-Smooth Tab Paging ---
  const renderStatsBanner = (stats) => (
    <View style={styles.statsRow}>
      <View style={styles.statBox}>
        <Text style={[styles.statVal, { color: colors.primary }]}>{stats.val1}</Text>
        <Text style={styles.statLbl}>{stats.label1}</Text>
      </View>
      <View style={styles.statDivider} />
      <View style={styles.statBox}>
        <Text style={[styles.statVal, { color: stats.val2Color }]}>
          {stats.val2}
        </Text>
        <Text style={styles.statLbl}>{stats.label2}</Text>
      </View>
      <View style={styles.statDivider} />
      <View style={styles.statBox}>
        <Text style={styles.statVal}>{stats.val3}</Text>
        <Text style={styles.statLbl}>{stats.label3}</Text>
      </View>
    </View>
  );

  const renderDayChart = () => (
    <View style={styles.chartContainer}>
      {selectedHour !== null && (
        <View style={styles.chartTooltip}>
          <Text style={styles.chartTooltipText}>
            {selectedHour === 0
              ? '12:00 am'
              : selectedHour === 12
              ? '12:00 pm'
              : selectedHour > 12
              ? `${selectedHour - 12}:00 pm`
              : `${selectedHour}:00 am`}
            {' • '}
            <Text
              style={{
                fontWeight: '700',
                color: colors.primary,
              }}
            >
              {(hourlyData[selectedHour]?.cals || 0).toLocaleString()} kcal
            </Text>
          </Text>
        </View>
      )}

      <View style={styles.gridLinesContainer}>
        <View style={styles.gridLineRow}>
          <Text style={styles.gridLabel}>{formatYValue(maxHourlyValue)}</Text>
          <View style={styles.gridLine} />
        </View>
        <View style={styles.gridLineRow}>
          <Text style={styles.gridLabel}>{formatYValue(maxHourlyValue / 2)}</Text>
          <View style={styles.gridLine} />
        </View>
        <View style={styles.gridLineRow}>
          <Text style={styles.gridLabel}>0</Text>
          <View style={[styles.gridLine, styles.gridLineBase]} />
        </View>
      </View>

      <View style={styles.barsArea}>
        {hourlyData.map((h) => {
          const val = h.cals;
          const pct = Math.min(100, Math.round((val / maxHourlyValue) * 100));
          const hasVal = val > 0;
          const isSelected = selectedHour === h.hour;
          return (
            <TouchableOpacity
              key={h.hour}
              style={styles.barCol}
              onPress={() => setSelectedHour(isSelected ? null : h.hour)}
              activeOpacity={0.7}
            >
              <View
                style={[
                  styles.barTrack,
                  isSelected && styles.barTrackSelected,
                ]}
              >
                {hasVal && (
                  <View
                    style={[
                      styles.barFill,
                      {
                        height: `${Math.max(14, Math.round(pct * chartSpring))}%`,
                        backgroundColor: isSelected
                          ? colors.primaryDark
                          : colors.primary,
                      },
                    ]}
                  />
                )}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.xAxisRow}>
        {hourlyData.map((h) => {
          const labelMap = { 0: '12a', 4: '4a', 8: '8a', 12: '12p', 16: '4p', 20: '8p' };
          const lbl = labelMap[h.hour];
          return (
            <View key={h.hour} style={styles.xLabelCol}>
              {lbl ? <Text style={styles.xLabel}>{lbl}</Text> : null}
            </View>
          );
        })}
      </View>
    </View>
  );

  const renderWeekChart = () => (
    <View style={styles.chartContainer}>
      <View style={styles.weeklyChartArea}>
        {weeklyData.map((w, idx) => {
          const maxVal = w.goal || 2000;
          const currentVal = w.cals;
          const pct = Math.min(100, Math.round((currentVal / maxVal) * 100));
          const labelVal = `${w.cals}`;
          return (
            <View key={idx} style={styles.weeklyCol}>
              <Text style={styles.weeklyVal}>{labelVal}</Text>
              <View style={styles.weeklyTrack}>
                {currentVal > 0 && (
                  <View
                    style={[
                      styles.weeklyFill,
                      {
                        height: `${Math.max(14, Math.round(pct * chartSpring))}%`,
                        backgroundColor: w.cals > (w.goal || 2000) ? colors.danger : colors.primary,
                      },
                    ]}
                  />
                )}
              </View>
              <Text style={styles.weeklyDayName}>{w.dayName}</Text>
              <Text style={styles.weeklyDayNum}>{w.dayNum}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );

  const renderMonthChart = () => (
    <View style={styles.chartContainer}>
      <View style={styles.monthSectionContainer}>
        <View style={styles.monthHeaderRow}>
          <Text style={styles.monthHeaderTitle}>
            {gridExpanded ? 'Calendar View' : `${monthlyData.length}-Week Trend`}
          </Text>
          <TouchableOpacity
            style={styles.compactToggleBtn}
            onPress={() => setGridExpanded(!gridExpanded)}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.compactToggleText}>
              {gridExpanded ? 'Show Chart' : 'Show Full Month'}
            </Text>
          </TouchableOpacity>
        </View>

        {gridExpanded ? (
          <View style={styles.calendarGridWrapper}>
            <CalendarGrid
              year={curYear}
              month={curMonth}
              calendarData={calendarData}
              calendarGoal={goalCals}
              selectedDateStr={dateStr}
              onSelectDate={(newDate) => {
                const d = new Date(newDate);
                d.setHours(12, 0, 0, 0);
                setCurrentDate(d);
                setPeriod('day');
              }}
              onChangeMonth={(y, m) => {
                const daysInNewMonth = new Date(y, m, 0).getDate();
                const safeDay = Math.min(currentDate.getDate(), daysInNewMonth);
                setCurrentDate(new Date(y, m - 1, safeDay, 12, 0, 0));
              }}
            />
          </View>
        ) : (
          <View style={styles.monthlyChartArea}>
            {monthlyData.map((m, idx) => {
              const maxVal = m.max || 14000;
              const pct = Math.min(100, Math.round((m.val / maxVal) * 100));
              const labelVal = `${m.val}`;
              return (
                <View key={idx} style={styles.monthlyCol}>
                  <Text style={styles.monthlyVal}>{labelVal}</Text>
                  <View style={styles.monthlyTrack}>
                    {m.val > 0 && (
                      <View
                        style={[
                          styles.monthlyFill,
                          {
                            height: `${Math.max(15, Math.round(pct * chartSpring))}%`,
                            backgroundColor: colors.primary,
                          },
                        ]}
                      />
                    )}
                  </View>
                  <Text style={styles.monthlyLabel}>{m.shortRange || m.label}</Text>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );

  const renderDayMacroBreakdown = () => {

    const p = Math.round(Number(summary?.total_protein) || 0);
    const pGoal = Number(summary?.protein_goal) || 150;
    const c = Math.round(Number(summary?.total_carbs) || 0);
    const cGoal = Number(summary?.carbs_goal) || 200;
    const f = Math.round(Number(summary?.total_fat) || 0);
    const fGoal = Number(summary?.fat_goal) || 65;

    const pCals = Math.round(p * 4);
    const cCals = Math.round(c * 4);
    const fCals = Math.round(f * 9);
    const macroCalsTotal = pCals + cCals + fCals;

    const pPct = pGoal > 0 ? Math.round((p / pGoal) * 100) : 0;
    const cPct = cGoal > 0 ? Math.round((c / cGoal) * 100) : 0;
    const fPct = fGoal > 0 ? Math.round((f / fGoal) * 100) : 0;

    // Ratio for the segmented stacked bar (largest-remainder so integer % always sums to 100)
    const pRatio = macroCalsTotal > 0 ? (pCals / macroCalsTotal) * 100 : 33.3;
    const cRatio = macroCalsTotal > 0 ? (cCals / macroCalsTotal) * 100 : 33.3;
    const fRatio = macroCalsTotal > 0 ? (fCals / macroCalsTotal) * 100 : 33.4;
    const rawRatios = [pRatio, cRatio, fRatio];
    const floored = rawRatios.map(Math.floor);
    let rem = 100 - floored.reduce((a, b) => a + b, 0);
    const order = rawRatios
      .map((val, idx) => ({ idx, frac: val - floored[idx] }))
      .sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < rem; i++) {
      floored[order[i % 3].idx] += 1;
    }
    const [pRatioPct, cRatioPct, fRatioPct] = floored;

    return (
      <View style={styles.macroBreakdownCard}>
        {/* 3 Macro Progress Bars */}
        <View style={styles.macroRowsContainer}>
          {/* Protein */}
          <View style={styles.macroDetailRow}>
            <View style={styles.macroDetailHeader}>
              <View style={styles.macroLabelWithIcon}>
                <View style={[styles.macroDot, { backgroundColor: colors.protein }]} />
                <Text style={styles.macroDetailName}>Protein</Text>
                <Text style={styles.macroDetailCalSub}>({pCals} kcal)</Text>
              </View>
              <Text style={styles.macroDetailValues}>
                <Text style={[styles.macroDetailCurrent, { color: colors.proteinText }, font.tabular]}>{p}g</Text>
                <Text style={[styles.macroDetailGoal, font.tabular]}> / {pGoal}g ({pPct}% goal)</Text>
              </Text>
            </View>
            <View style={styles.macroBarTrack}>
              <View style={[styles.macroBarFill, { width: `${Math.min(100, Math.round(pPct * chartSpring))}%`, backgroundColor: colors.protein }]} />
            </View>
          </View>

          {/* Carbs */}
          <View style={styles.macroDetailRow}>
            <View style={styles.macroDetailHeader}>
              <View style={styles.macroLabelWithIcon}>
                <View style={[styles.macroDot, { backgroundColor: colors.carbs }]} />
                <Text style={styles.macroDetailName}>Carbs</Text>
                <Text style={styles.macroDetailCalSub}>({cCals} kcal)</Text>
              </View>
              <Text style={styles.macroDetailValues}>
                <Text style={[styles.macroDetailCurrent, { color: colors.carbsText }, font.tabular]}>{c}g</Text>
                <Text style={[styles.macroDetailGoal, font.tabular]}> / {cGoal}g ({cPct}% goal)</Text>
              </Text>
            </View>
            <View style={styles.macroBarTrack}>
              <View style={[styles.macroBarFill, { width: `${Math.min(100, Math.round(cPct * chartSpring))}%`, backgroundColor: colors.carbs }]} />
            </View>
          </View>

          {/* Fat */}
          <View style={styles.macroDetailRow}>
            <View style={styles.macroDetailHeader}>
              <View style={styles.macroLabelWithIcon}>
                <View style={[styles.macroDot, { backgroundColor: colors.fat }]} />
                <Text style={styles.macroDetailName}>Fat</Text>
                <Text style={styles.macroDetailCalSub}>({fCals} kcal)</Text>
              </View>
              <Text style={styles.macroDetailValues}>
                <Text style={[styles.macroDetailCurrent, { color: colors.fatText }, font.tabular]}>{f}g</Text>
                <Text style={[styles.macroDetailGoal, font.tabular]}> / {fGoal}g ({fPct}% goal)</Text>
              </Text>
            </View>
            <View style={styles.macroBarTrack}>
              <View style={[styles.macroBarFill, { width: `${Math.min(100, Math.round(fPct * chartSpring))}%`, backgroundColor: colors.fat }]} />
            </View>
          </View>
        </View>
      </View>
    );
  };

  const renderDayActivities = () => {
    return (
        <>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              Logged Meals {summary?.meals?.length ? `(${summary.meals.length})` : ''}
            </Text>
          </View>

          {/* R2: Interactive Nutrient Sorting Filter Pills */}
          <View style={styles.mealFilterRow}>
            {[
              { key: 'default', label: 'Default' },
              { key: 'protein', label: 'Protein ↓' },
              { key: 'carbs', label: 'Carbs ↓' },
              { key: 'fat', label: 'Fat ↓' },
            ].map((f) => {
              const isActive = mealSortFilter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[
                    styles.mealFilterPill,
                    isActive && styles.mealFilterPillActive,
                  ]}
                  onPress={() => handleSortFilterPress(f.key)}
                  activeOpacity={0.7}
                  hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Sort meals by ${f.label}${isActive ? ' (active)' : ''}`}
                >
                  <Text
                    style={[
                      styles.mealFilterPillText,
                      isActive && styles.mealFilterPillTextActive,
                    ]}
                  >
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {(!sortedMeals || sortedMeals.length === 0) ? (
            <View style={styles.emptyMealBox}>
              <Text style={styles.emptyMealText}>No meals logged for this date</Text>
            </View>
          ) : (
            sortedMeals.map((m) => {
              const getMealLetter = (type) => {
                switch (type?.toLowerCase()) {
                  case 'breakfast': return 'B';
                  case 'lunch': return 'L';
                  case 'snack': return 'S';
                  case 'dinner': return 'D';
                  default: return 'M';
                }
              };
              let timeStr = m.meal_type ? m.meal_type.toUpperCase() : 'MEAL';
              const dateVal = m.logged_at || m.created_at;
              if (dateVal) {
                const d = new Date(dateVal);
                if (!isNaN(d.getTime())) {
                  const formattedTime = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
                  timeStr = m.meal_type ? `${m.meal_type.toUpperCase()} • ${formattedTime}` : formattedTime;
                }
              }
              const isExpanded = !!expandedMealIds[m.id];
              const hasItems = Array.isArray(m.food_items) && m.food_items.length > 0;
              const activeImageUrl = m.image_url || localMealImages[m.id];

              return (
                <TouchableOpacity
                  key={m.id}
                  style={[
                    styles.activityCard,
                    styles.activityMealCard,
                    isExpanded && styles.activityCardExpanded,
                  ]}
                  onPress={() => toggleMealExpanded(m.id)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`${m.raw_input || m.meal_type}, ${m.total_calories} kcal. Tap to ${isExpanded ? 'collapse' : 'expand'} details.`}
                >
                  <View style={styles.activityCardHeaderRow}>
                    {activeImageUrl ? (
                      <TouchableOpacity
                        onPress={(e) => {
                          e.stopPropagation();
                          setPreviewImage(activeImageUrl);
                        }}
                        activeOpacity={0.8}
                        style={styles.activityMealThumbContainer}
                      >
                        <Image source={{ uri: activeImageUrl }} style={styles.activityMealThumb} resizeMode="cover" />
                        <View style={styles.activityMealThumbBadge}>
                          <Text style={styles.activityMealThumbBadgeText}>VIEW</Text>
                        </View>
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.activityIconBox}>
                        <Text style={styles.activityIconText}>{getMealLetter(m.meal_type)}</Text>
                      </View>
                    )}
                    <View style={styles.activityDetails}>
                      <View style={styles.activityTopRow}>
                        <Text style={styles.activityTime}>{timeStr}</Text>
                        <Text style={styles.activityChevron}>{isExpanded ? '▲' : '▼'}</Text>
                      </View>
                      <Text style={styles.activityName}>{m.raw_input || m.meal_type}</Text>
                      <Text style={styles.activityMeta}>
                        {m.total_calories} kcal eaten • P: {m.total_protein || 0}g | C: {m.total_carbs || 0}g | F: {m.total_fat || 0}g
                      </Text>
                    </View>
                  </View>

                  {/* Expanded Details Section */}
                  {isExpanded && (
                    <View style={styles.expandedDetailsContainer}>
                      {/* Photo banner if meal image exists */}
                      {activeImageUrl ? (
                        <TouchableOpacity
                          onPress={() => setPreviewImage(activeImageUrl)}
                          activeOpacity={0.88}
                          style={styles.expandedImageBannerContainer}
                        >
                          <Image source={{ uri: activeImageUrl }} style={styles.expandedImageBanner} resizeMode="cover" />
                          <View style={styles.expandedImageOverlay}>
                            <Text style={styles.expandedImageOverlayText}>Tap to enlarge photo</Text>
                          </View>
                        </TouchableOpacity>
                      ) : null}

                      {/* Macro Breakdown Pills */}
                      <View style={styles.expandedMacroRow}>
                        <View style={[styles.expandedMacroPill, { borderColor: 'rgba(59, 130, 246, 0.4)' }]}>
                          <Text style={styles.expandedMacroLabel}>PROTEIN</Text>
                          <Text style={[styles.expandedMacroVal, { color: '#60A5FA' }]}>
                            {m.total_protein || 0}g
                          </Text>
                        </View>
                        <View style={[styles.expandedMacroPill, { borderColor: 'rgba(16, 185, 129, 0.4)' }]}>
                          <Text style={styles.expandedMacroLabel}>CARBS</Text>
                          <Text style={[styles.expandedMacroVal, { color: '#34D399' }]}>
                            {m.total_carbs || 0}g
                          </Text>
                        </View>
                        <View style={[styles.expandedMacroPill, { borderColor: 'rgba(245, 158, 11, 0.4)' }]}>
                          <Text style={styles.expandedMacroLabel}>FAT</Text>
                          <Text style={[styles.expandedMacroVal, { color: '#FBBF24' }]}>
                            {m.total_fat || 0}g
                          </Text>
                        </View>
                      </View>

                      {/* Itemized Food Breakdown */}
                      {hasItems ? (
                        <View style={styles.expandedFoodItemsBox}>
                          <View style={styles.expandedFoodItemsHeader}>
                            <Text style={styles.expandedFoodItemsTitle}>ITEMS IN THIS MEAL</Text>
                            <Text style={styles.expandedFoodItemsCount}>
                              {m.food_items.length} {m.food_items.length === 1 ? 'item' : 'items'}
                            </Text>
                          </View>
                          {m.food_items.map((item, idx) => {
                            const portionLabel = formatPortion(item.quantity, item.unit);
                            return (
                              <View key={item.id || idx} style={styles.expandedFoodItemRow}>
                                <View style={styles.expandedFoodItemLeft}>
                                  <View style={styles.expandedFoodItemNameRow}>
                                    <Text style={styles.expandedFoodItemName} numberOfLines={1}>
                                      {item.name}
                                    </Text>
                                    {portionLabel ? (
                                      item.id ? (
                                        <TouchableOpacity
                                          onPress={() => setEditingPortion({ mealId: m.id, item })}
                                          activeOpacity={0.7}
                                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                          accessibilityRole="button"
                                          accessibilityLabel={`Edit portion for ${item.name}`}
                                        >
                                          <Text style={[styles.expandedFoodItemPortion, styles.expandedFoodItemPortionEditable]} numberOfLines={1}>
                                            {portionLabel} ✎
                                          </Text>
                                        </TouchableOpacity>
                                      ) : (
                                        <Text style={styles.expandedFoodItemPortion} numberOfLines={1}>
                                          {portionLabel}
                                        </Text>
                                      )
                                    ) : null}
                                  </View>
                                  <Text style={styles.expandedFoodItemMacros}>
                                    P: {item.protein || 0}g · C: {item.carbs || 0}g · F: {item.fat || 0}g
                                  </Text>
                                </View>
                                <Text style={styles.expandedFoodItemCals}>{item.calories} kcal</Text>
                              </View>
                            );
                          })}
                        </View>
                      ) : (
                        <View style={styles.singleItemNote}>
                          <Text style={styles.singleItemNoteText}>Logged description: &ldquo;{m.raw_input}&rdquo;</Text>
                        </View>
                      )}
                    </View>
                  )}
                </TouchableOpacity>
              );
            })
          )}
        </>
      );
  };

  const renderWeekActivities = () => (
    <>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Daily Intake Breakdown</Text>
      </View>
      {weeklyData.map((w, idx) => {
        const isExpanded = selectedWeekDate === w.dateStr;
        const pct = w.goal > 0 ? Math.round((w.cals / w.goal) * 100) : 0;
        const isCurrent = w.dateStr === dateStr;
        const cached = dayMacroCache[w.dateStr];
        const pVal = isCurrent
          ? Math.round(Number(summary?.total_protein) || 0)
          : (w.protein || cached?.protein || 0);
        const cVal = isCurrent
          ? Math.round(Number(summary?.total_carbs) || 0)
          : (w.carbs || cached?.carbs || 0);
        const fVal = isCurrent
          ? Math.round(Number(summary?.total_fat) || 0)
          : (w.fat || cached?.fat || 0);
        return (
          <TouchableOpacity
            key={w.dateStr || idx}
            style={styles.activityCard}
            activeOpacity={0.78}
            onPress={() => {
              const next = isExpanded ? null : w.dateStr;
              setSelectedWeekDate(next);
              if (next && w.cals > 0 && !w.protein && !w.carbs && !w.fat) {
                ensureDayMacros(next);
              }
            }}
          >
            <View style={styles.activityIconBox}>
              <Text style={styles.activityIconText}>{w.cals > 0 ? 'CAL' : '—'}</Text>
            </View>
            <View style={styles.activityDetails}>
              <Text style={styles.activityTime}>{w.dayName}, {w.dayNum}</Text>
              <Text style={[styles.activityName, font.tabular]}>
                {w.cals > 0 ? `${w.cals.toLocaleString()} kcal eaten` : 'No meals logged'}
              </Text>
              <Text style={[styles.activityMeta, font.tabular]}>
                Goal: {w.goal.toLocaleString()} kcal{w.cals > 0 && w.goal > 0 ? ` • ${pct}%` : ''}
              </Text>
              {isExpanded && (
                <View style={styles.inlineMacroSummary}>
                  <Text style={[styles.inlineMacroSummaryText, font.tabular]}>
                    P: {pVal}g · C: {cVal}g · F: {fVal}g
                  </Text>
                  <TouchableOpacity
                    style={styles.openDayPill}
                    onPress={() => {
                      const d = new Date(w.date);
                      d.setHours(12, 0, 0, 0);
                      setCurrentDate(d);
                      handleTabPress('day', 0);
                    }}
                  >
                    <Text style={styles.openDayPillText}>Open Day →</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </TouchableOpacity>
        );
      })}
    </>
  );

  const renderMonthActivities = () => {
    const monthNameShort = currentDate.toLocaleDateString('en-US', { month: 'short' });
    const hasAnyData = monthlyData.some((w) => w.val > 0);
    return (
      <>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Weekly Breakdown</Text>
        </View>
        {!hasAnyData ? (
          <View style={styles.emptyMealBox}>
            <Text style={styles.emptyMealText}>No meals logged this month</Text>
          </View>
        ) : (
          monthlyData.map((w, idx) => {
            const weekKey = `${curYear}-${curMonth}-${w.startDay}`;
            const isExpanded = selectedMonthDate === weekKey;
            const pct = w.max > 0 ? Math.round((w.val / w.max) * 100) : 0;
            const rangeText =
              w.startDay === w.endDay
                ? `${monthNameShort} ${w.startDay}`
                : `${monthNameShort} ${w.startDay}–${w.endDay}`;
            return (
              <TouchableOpacity
                key={weekKey || idx}
                style={[styles.activityCard, styles.activityHistoryCard]}
                onPress={() => setSelectedMonthDate(isExpanded ? null : weekKey)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={`Toggle weekly summary for ${rangeText}`}
              >
                <View style={styles.activityIconBox}>
                  <Text style={styles.activityIconText}>W{idx + 1}</Text>
                </View>
                <View style={styles.activityDetails}>
                  <Text style={styles.activityTime}>{rangeText} · {w.activeDays}/{w.numDays} days</Text>
                  <Text style={[styles.activityName, font.tabular]}>
                    {w.val > 0 ? `${w.val.toLocaleString()} kcal eaten` : 'No meals logged'}
                  </Text>
                  <Text style={[styles.activityMeta, font.tabular]}>
                    Goal: {w.max.toLocaleString()} kcal{w.val > 0 ? ` • ${pct}%` : ''}
                  </Text>
                  {isExpanded && (
                    <View style={styles.inlineMacroSummary}>
                      <Text style={[styles.inlineMacroSummaryText, font.tabular]}>
                        P: {w.protein || 0}g · C: {w.carbs || 0}g · F: {w.fat || 0}g
                      </Text>
                      <TouchableOpacity
                        style={styles.openDayPill}
                        onPress={() => {
                          if (w.startDate) {
                            const target = new Date(w.startDate);
                            target.setHours(12, 0, 0, 0);
                            setCurrentDate(target);
                          }
                          handleTabPress('week', 1);
                        }}
                      >
                        <Text style={styles.openDayPillText}>Open Week →</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
                <View style={styles.activityArrowBox}>
                  <ChevronRightIcon size={16} color={colors.textSecondary} />
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Top App Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Text style={styles.backArrow}>←</Text>
        </TouchableOpacity>

        <Text style={styles.topTitle}>My activity</Text>

        <View style={styles.topRightActions} />
      </View>

      {/* Locked Header: Tab Switcher + Date Navigation */}
      <View style={styles.lockedHeaderContainer}>
        {!hasAccess && (
          <View style={styles.upgradeBanner}>
            <View style={{ flex: 1 }}>
              <Text style={styles.upgradeBannerTitle}>CoreControl Pro</Text>
              <Text style={styles.upgradeBannerSub}>
                Upgrade to unlock full meal logging and nutrition insights.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.upgradeBannerBtn}
              onPress={() =>
                openUpgradeModal(
                  'Upgrade to CoreControl Pro to unlock full meal logging and nutrition insights.'
                )
              }
              activeOpacity={0.85}
            >
              <Text style={styles.upgradeBannerBtnText}>Upgrade to Pro</Text>
            </TouchableOpacity>
          </View>
        )}
        {/* Day / Week / Month Tab Switcher */}
        <View style={styles.tabBar}>
          {periodOrder.map((p, idx) => {
            const isActive = period === p;
            return (
              <TouchableOpacity
                key={p}
                style={[styles.tabItem, isActive && styles.tabItemActive]}
                onPress={() => handleTabPress(p, idx)}
                activeOpacity={0.7}
              >
                <Text style={[styles.tabText, isActive && styles.tabTextActive]}>
                  {p.charAt(0).toUpperCase() + p.slice(1)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Locked Date Selector Row with Left / Right Navigation */}
        <View style={styles.dateSelectorRow}>
          <TouchableOpacity
            style={styles.dateNavBtn}
            onPress={prevPeriod}
            activeOpacity={0.7}
            hitSlop={{ top: 14, bottom: 14, left: 14, right: 10 }}
          >
            <Text style={styles.dateNavText}>‹</Text>
          </TouchableOpacity>

          <View style={styles.dateCenterInfo}>
            <Text style={styles.dateTitle}>{periodLabel}</Text>
            <View style={styles.dateSubRow}>
              <Text style={[styles.subMetricVal, { color: colors.primary }]}>
                {periodStats.subMetricVal}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.dateNavBtn}
            onPress={nextPeriod}
            activeOpacity={0.7}
            hitSlop={{ top: 14, bottom: 14, left: 10, right: 14 }}
          >
            <Text style={styles.dateNavText}>›</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Horizontal Paging Carousel for Day / Week / Month (Smooth native sliding, zero jerk) */}
      <ScrollView
        ref={horizontalScrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        nestedScrollEnabled={true}
        onMomentumScrollEnd={onMomentumScrollEnd}
        scrollEventThrottle={16}
        style={{ flex: 1 }}
      >
        {/* Page 1: Day */}
        <View style={{ width: windowWidth }}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled={true}
          >
            {renderStatsBanner(dayStats)}
            {renderDayChart()}
            {renderDayMacroBreakdown()}
            {renderDayActivities()}
          </ScrollView>
        </View>

        {/* Page 2: Week */}
        <View style={{ width: windowWidth }}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled={true}
          >
            {renderStatsBanner(weekStats)}
            {renderWeekChart()}
            {renderWeekActivities()}
          </ScrollView>
        </View>

        {/* Page 3: Month */}
        <View style={{ width: windowWidth }}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            nestedScrollEnabled={true}
          >
            {renderStatsBanner(monthStats)}
            {renderMonthChart()}
            {renderMonthActivities()}
          </ScrollView>
        </View>
      </ScrollView>

      {/* Full Screen Image Preview Modal */}
      <Modal
        visible={!!previewImage}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setPreviewImage(null)}
      >
        <View style={styles.imageModalBg}>
          <TouchableOpacity
            style={styles.imageModalClose}
            onPress={() => setPreviewImage(null)}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Text style={styles.imageModalCloseText}>Close</Text>
          </TouchableOpacity>
          {previewImage && (
            <Image
              source={{ uri: previewImage }}
              style={styles.imageModalImg}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>
      <PortionEditModal
        visible={!!editingPortion}
        mealId={editingPortion?.mealId}
        item={editingPortion?.item}
        onClose={() => setEditingPortion(null)}
        onSave={handleUpdateItemPortion}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  backBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderHover || colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#1A241A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },
  backArrow: {
    fontSize: 24,
    color: colors.textPrimary,
    fontWeight: '700',
    lineHeight: 26,
  },
  topTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  topRightActions: {
    width: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  actionBtn: {
    padding: 4,
  },
  actionIcon: {
    fontSize: 22,
    color: colors.textPrimary,
    fontWeight: 'bold',
  },
  lockedHeaderContainer: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: 8,
    zIndex: 10,
  },
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabItemActive: {
    borderBottomColor: colors.primary,
  },
  tabText: {
    fontSize: 14,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  tabTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 40,
  },
  dateSelectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dateNavBtn: {
    width: 42,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dateNavText: {
    fontSize: 24,
    color: colors.primary,
    fontWeight: '700',
    lineHeight: 26,
  },
  inlineMacroSummary: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inlineMacroSummaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  openDayPill: {
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  openDayPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  dateCenterInfo: {
    alignItems: 'center',
  },
  dateTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  dateSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  subMetricIcon: {
    fontSize: 13,
  },
  subMetricVal: {
    fontSize: 13,
    color: colors.hydrationSky,
    fontWeight: '600',
  },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 18,
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  statBox: {
    alignItems: 'center',
  },
  statVal: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.hydrationSky,
    marginBottom: 2,
  },
  statLbl: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  statDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.border,
  },
  chartContainer: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 16,
  },
  chartTooltip: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignSelf: 'center',
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chartTooltipText: {
    fontSize: 12,
    color: colors.textPrimary,
    fontWeight: '500',
  },
  gridLinesContainer: {
    height: 120,
    justifyContent: 'space-between',
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
  },
  gridLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  gridLabel: {
    width: 36,
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'right',
  },
  gridLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginLeft: 8,
  },
  gridLineBase: {
    backgroundColor: colors.border,
  },
  barsArea: {
    height: 120,
    marginLeft: 44,
    marginRight: 4,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingBottom: 2,
  },
  barCol: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  barTrack: {
    width: 7,
    height: '100%',
    justifyContent: 'flex-end',
    backgroundColor: colors.gaugeTrack,
    borderRadius: 3.5,
    overflow: 'hidden',
  },
  barTrackSelected: {
    backgroundColor: colors.primaryLight,
  },
  barFill: {
    width: '100%',
    borderTopLeftRadius: 3.5,
    borderTopRightRadius: 3.5,
  },
  xAxisRow: {
    flexDirection: 'row',
    marginLeft: 44,
    marginRight: 4,
    marginTop: 8,
  },
  xLabelCol: {
    flex: 1,
    alignItems: 'center',
  },
  xLabel: {
    fontSize: 9,
    color: colors.textTertiary,
    textAlign: 'center',
    width: 26,
  },
  weeklyChartArea: {
    height: 140,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingTop: 10,
  },
  weeklyCol: {
    flex: 1,
    alignItems: 'center',
  },
  weeklyVal: {
    fontSize: 10,
    color: colors.textTertiary,
    marginBottom: 4,
  },
  weeklyTrack: {
    width: 14,
    height: 80,
    backgroundColor: colors.gaugeTrack,
    borderRadius: 6,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  weeklyFill: {
    width: '100%',
    borderRadius: 6,
  },
  weeklyDayName: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 6,
  },
  weeklyDayNum: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  swipeContainer: {
    flex: 1,
  },
  monthSectionContainer: {
    width: '100%',
  },
  monthHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  monthHeaderTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  compactToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceElevated,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  compactToggleIcon: {
    fontSize: 11,
  },
  compactToggleText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '700',
  },
  calendarGridWrapper: {
    marginTop: 2,
  },
  monthlyChartArea: {
    height: 140,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    paddingTop: 10,
  },
  monthlyCol: {
    width: 50,
    alignItems: 'center',
  },
  monthlyVal: {
    fontSize: 11,
    color: colors.textTertiary,
    marginBottom: 4,
  },
  monthlyTrack: {
    width: 20,
    height: 80,
    backgroundColor: colors.gaugeTrack,
    borderRadius: 8,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  monthlyFill: {
    width: '100%',
    borderRadius: 8,
  },
  monthlyLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 8,
  },
  infoBanner: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: 12,
    marginBottom: 20,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
  },
  infoText: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  sectionHeader: {
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  // R2: Interactive Nutrient Filter Pills Styles
  mealFilterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  mealFilterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  mealFilterPillActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  mealFilterPillText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  mealFilterPillTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  activityCard: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  activityHistoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activityArrowBox: {
    marginLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // R3: Primary rounded border for meal cards in Activity Screen
  activityMealCard: {
    borderColor: colors.primaryBorder,
    borderWidth: 1.5,
    borderRadius: 12,
  },
  activityCardExpanded: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceElevated,
  },
  activityCardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activityTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  activityChevron: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: '700',
    marginLeft: 6,
  },
  activityMealThumbContainer: {
    width: 44,
    height: 44,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: colors.surfaceElevated,
    marginRight: 12,
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
  },
  activityMealThumb: {
    width: '100%',
    height: '100%',
  },
  activityMealThumbBadge: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    backgroundColor: colors.surfaceOverlay,
    borderRadius: 4,
    paddingHorizontal: 2,
  },
  activityMealThumbBadgeText: {
    fontSize: 8,
  },
  expandedDetailsContainer: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  expandedImageBannerContainer: {
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: colors.surfaceElevated,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
  },
  expandedImageBanner: {
    width: '100%',
    height: 140,
  },
  expandedImageOverlay: {
    position: 'absolute',
    bottom: 6,
    right: 8,
    backgroundColor: 'rgba(24, 38, 25, 0.7)',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  expandedImageOverlayText: {
    color: colors.textOnPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  expandedMacroRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  expandedMacroPill: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderWidth: 1,
  },
  expandedMacroLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  expandedMacroVal: {
    fontSize: 13,
    fontWeight: '700',
  },
  expandedFoodItemsBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  expandedFoodItemsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  expandedFoodItemsTitle: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  expandedFoodItemsCount: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: '600',
  },
  expandedFoodItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  expandedFoodItemLeft: {
    flex: 1,
    marginRight: 8,
  },
  expandedFoodItemNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  expandedFoodItemName: {
    flexShrink: 1,
    color: colors.textPrimary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  expandedFoodItemPortion: {
    flexShrink: 0,
    color: colors.textSecondary,
    fontSize: 10.5,
    fontWeight: '600',
    backgroundColor: 'rgba(148, 163, 184, 0.14)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    overflow: 'hidden',
  },
  expandedFoodItemPortionEditable: {
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    color: colors.primary || '#10B981',
  },
  expandedFoodItemMacros: {
    color: colors.textSecondary,
    fontSize: 10.5,
    marginTop: 1,
  },
  expandedFoodItemCals: {
    color: colors.success,
    fontSize: 12,
    fontWeight: '700',
  },
  singleItemNote: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    padding: 8,
  },
  singleItemNoteText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontStyle: 'italic',
  },
  imageModalBg: {
    flex: 1,
    backgroundColor: 'rgba(24, 38, 25, 0.90)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  imageModalClose: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 54 : 32,
    right: 20,
    zIndex: 10,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  imageModalCloseText: {
    color: colors.textPrimary,
    fontWeight: 'bold',
    fontSize: 14,
  },
  imageModalImg: {
    width: '100%',
    height: '80%',
    borderRadius: 12,
  },
  activityIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  activityIcon: {
    fontSize: 20,
  },
  activityIconText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary,
  },
  activityDetails: {
    flex: 1,
  },
  activityTime: {
    fontSize: 11,
    color: colors.textTertiary,
  },
  activityName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 1,
  },
  activityMeta: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  emptyMealBox: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 12,
  },
  emptyMealIcon: {
    fontSize: 28,
    marginBottom: 6,
  },
  emptyMealText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  macroBreakdownCard: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  macroCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  macroCardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  macroCardSubTitle: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  macroRatioBadge: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  macroRatioBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  stackedMacroBar: {
    height: 8,
    borderRadius: 4,
    flexDirection: 'row',
    overflow: 'hidden',
    backgroundColor: colors.gaugeTrack,
    marginBottom: 14,
  },
  stackedMacroSegment: {
    height: '100%',
  },
  macroRowsContainer: {
    gap: 10,
  },
  macroDetailRow: {
    marginBottom: 2,
  },
  macroDetailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
  },
  macroLabelWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  macroDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  macroDetailName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  macroDetailCalSub: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  macroDetailValues: {
    fontSize: 12,
  },
  macroDetailCurrent: {
    fontWeight: '700',
  },
  macroDetailGoal: {
    color: colors.textSecondary,
  },
  macroBarTrack: {
    height: 6,
    backgroundColor: colors.gaugeTrack,
    borderRadius: 3,
    overflow: 'hidden',
  },
  macroBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  upgradeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.primaryLight,
    borderBottomWidth: 1,
    borderBottomColor: colors.primaryBorder,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  upgradeBannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  upgradeBannerSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  upgradeBannerBtn: {
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  upgradeBannerBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textOnPrimary,
  },
});
