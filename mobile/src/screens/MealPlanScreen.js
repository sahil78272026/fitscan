import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  Animated,
  PanResponder,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { colors, typography, radius, spacing } from '../theme';
import { Card, Badge, Button, ScreenHeader } from '../components/ui';
import MealDetailModal from '../components/MealDetailModal';
import MealPlanSelectorModal from '../components/MealPlanSelectorModal';
import {
  useMealsMotionScene,
  MotionMasterPlanCard,
  MotionPlannedMealItem,
} from '../components/MotionMealsElements';
import { MotionLoadingOverlay } from '../components/MotionLoader';
import { getSettings, getDailySummary, getLoggedMealSuggestions, logMeal, selectMealPlan, swapMealPlan } from '../services/api';
import { estimateMealCost } from '../utils/mealCostEstimator';
import { getPlannedMealStatus } from '../utils/plannedMealStatus';
import { exportMealPlanPdf } from '../utils/mealPlanPdfGenerator';
import useSubscription from '../hooks/useSubscription';
import { useToast } from '../context/ToastContext';
import Svg, { Path } from 'react-native-svg';

function CheckIcon({ size = 12, color = '#10B981' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M20 6L9 17L4 12" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function SwapIcon({ size = 13, color = colors.textSecondary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M7 16V4M7 4L3 8M7 4L11 8M17 8V20M17 20L21 16M17 20L13 16" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ChevronRightIcon({ size = 13, color = colors.textMuted }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 18L15 12L9 6" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CloseIcon({ size = 14, color = colors.textSecondary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 6L6 18M6 6L18 18" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const MEAL_TYPE_ICONS = {
  breakfast: '',
  lunch: '',
  snack: '',
  dinner: '',
  Breakfast: '',
  Lunch: '',
  Snack: '',
  Dinner: '',
};

export default function MealPlanScreen({ navigation }) {
  const { showToast } = useToast();
  const {
    refreshSubscription,
    requireAccess,
    handleApiError,
  } = useSubscription();

  const [userSettings, setUserSettings] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [todayMeals, setTodayMeals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loggingMealType, setLoggingMealType] = useState(null);
  const [activeMeal, setActiveMeal] = useState(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [swapSourceIndex, setSwapSourceIndex] = useState(null);
  const [isSwapping, setIsSwapping] = useState(false);
  const [loggedSuggestionsData, setLoggedSuggestionsData] = useState(null);
  const [loggingSuggestionName, setLoggingSuggestionName] = useState(null);
  const [slotFilter, setSlotFilter] = useState('all');
  const [planSelectorOpen, setPlanSelectorOpen] = useState(false);

  // Gesture drag-and-drop state
  const [draggingIndex, setDraggingIndex] = useState(null);
  const [hoverTargetIndex, setHoverTargetIndex] = useState(null);
  const [scrollEnabled, setScrollEnabled] = useState(true);

  const draggingIndexRef = useRef(null);
  const hoverTargetIndexRef = useRef(null);
  const itemLayoutsRef = useRef({});
  const panY = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const mealsFrame = useMealsMotionScene();
  const hasLoadedOnceRef = useRef(false);
  const lastFetchedAtRef = useRef(0);

  const todayStr = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  const handleOpenPlanSelector = useCallback(() => {
    if (!requireAccess('Upgrade to CoreControl Pro to customize or generate meal plans.')) {
      return;
    }
    setPlanSelectorOpen(true);
  }, [requireAccess]);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    try {
      if (!silent && !hasLoadedOnceRef.current) {
        setLoading(true);
      }
      setLoadError(null);
      const [settings, summary, suggestionsRes] = await Promise.all([
        getSettings(),
        getDailySummary(todayStr).catch(() => null),
        getLoggedMealSuggestions().catch(() => null),
      ]);
      setUserSettings(settings);
      if (summary && Array.isArray(summary.meals)) {
        setTodayMeals(summary.meals);
      }
      if (suggestionsRes) {
        setLoggedSuggestionsData(suggestionsRes);
      }
      hasLoadedOnceRef.current = true;
      lastFetchedAtRef.current = Date.now();
    } catch (err) {
      handleApiError(err);
      if (__DEV__) {
        console.warn('Error fetching meal plan:', err);
      }
      setLoadError(err.message || 'Unable to connect to server. Please check your internet connection.');
    } finally {
      setLoading(false);
    }
  }, [todayStr, handleApiError]);

  useFocusEffect(
    useCallback(() => {
      refreshSubscription();
      const isFresh =
        hasLoadedOnceRef.current && Date.now() - lastFetchedAtRef.current < 15000;
      if (!isFresh) {
        loadData({ silent: hasLoadedOnceRef.current });
      }
    }, [loadData, refreshSubscription])
  );

  // Safely parse selected_meal_plan (handles JSON string or dict)
  const selectedPlan = useMemo(() => {
    const raw = userSettings?.selected_meal_plan;
    if (!raw) return null;
    if (typeof raw === 'object') return Object.keys(raw).length > 0 ? raw : null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0 ? parsed : null;
    } catch {
      return null;
    }
  }, [userSettings]);

  // Set of logged meal types / dishes today for quick check
  const loggedMealsSet = useMemo(() => {
    const set = new Set();
    todayMeals.forEach((m) => {
      const typeTrimmed = (m.meal_type || '').toLowerCase().trim();
      if (typeTrimmed) set.add(typeTrimmed);
      const rawTrimmed = (m.raw_input || '').toLowerCase().trim();
      if (rawTrimmed) set.add(rawTrimmed);
    });
    return set;
  }, [todayMeals]);

  const isMealLoggedToday = useCallback(
    (meal) => {
      if (!meal) return false;
      const typeKey = (meal.meal_type || '').toLowerCase().trim();
      const dishKey = (meal.dish_name || '').toLowerCase().trim();
      if (typeKey && loggedMealsSet.has(typeKey)) return true;
      for (const logged of loggedMealsSet) {
        if (logged && dishKey && (dishKey.includes(logged) || logged.includes(dishKey))) return true;
      }
      return false;
    },
    [loggedMealsSet]
  );

  // 1-Tap Log Meal Action
  const handleLogMeal = async (meal) => {
    if (!requireAccess('Upgrade to CoreControl Pro to log meals to your diary.')) {
      return false;
    }
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      Alert.alert(
        'Goal Required',
        'Please set your fitness and calorie goal before logging meals.',
        [
          { text: 'Set Goal', onPress: () => navigation.navigate('Profile') },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return false;
    }
    const mealTypeLower = (meal.meal_type || 'lunch').toLowerCase();
    try {
      setLoggingMealType(mealTypeLower);
      await logMeal(meal.dish_name, mealTypeLower, todayStr);

      // Refresh today's summary so diary and badges update
      const updatedSummary = await getDailySummary(todayStr).catch(() => null);
      if (updatedSummary && Array.isArray(updatedSummary.meals)) {
        setTodayMeals(updatedSummary.meals);
      }

      showToast({
        type: 'success',
        title: 'Meal Logged',
        message: `${meal.dish_name} logged to today's diary.`,
        badge: meal.meal_type || 'Meal',
        calories: meal.calories,
        macros: {
          protein: meal.protein,
          carbs: meal.carbs,
          fat: meal.fat,
        },
      });
      if (activeMeal) {
        setActiveMeal(null);
      }
      return true;
    } catch (err) {
      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to log meals.')) {
        return false;
      }
      Alert.alert('Logging Failed', err.message || 'Unable to log meal to diary.');
      return false;
    } finally {
      setLoggingMealType(null);
    }
  };

  const handleDownloadMealPlan = async () => {
    if (!requireAccess('Upgrade to CoreControl Pro to export meal plans as PDF.')) {
      return;
    }
    if (!selectedPlan) {
      Alert.alert('No Plan', 'No active meal plan found to export.');
      return;
    }

    setExportingPdf(true);
    try {
      await exportMealPlanPdf(selectedPlan, userSettings);
    } catch (error) {
      Alert.alert('Export Failed', error.message || 'Unable to generate meal plan PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const getMealPriority = (meal) => {
    if (meal?.criticality) {
      const c = String(meal.criticality).toLowerCase();
      if (c === 'high') return { level: 'high', label: 'Key Recovery' };
      if (c === 'low') return { level: 'low', label: 'Light Fuel' };
      return { level: 'medium', label: 'Core Staple' };
    }
    const type = (meal?.meal_type || '').toLowerCase();
    const protein = meal?.protein || 0;
    const calories = meal?.calories || 0;
    if (type === 'snack' || calories < 280) {
      return { level: 'low', label: 'Light Fuel' };
    }
    if (type === 'dinner' || protein >= 35 || calories >= 580) {
      return { level: 'high', label: 'Key Recovery' };
    }
    return { level: 'medium', label: 'Core Staple' };
  };

  const handleSwapMeals = useCallback(
    async (sourceIdx, targetIdx, { isDrag = false } = {}) => {
      if (!requireAccess('Upgrade to CoreControl Pro to customize and swap meal slots.')) {
        return;
      }
      if (isSwapping || sourceIdx === targetIdx || !selectedPlan?.meals) return;
      if (sourceIdx < 0 || sourceIdx >= selectedPlan.meals.length) return;
      if (targetIdx < 0 || targetIdx >= selectedPlan.meals.length) return;

      const currentMeals = [...selectedPlan.meals];
      const sourceMeal = currentMeals[sourceIdx];
      const targetMeal = currentMeals[targetIdx];
      if (!sourceMeal || !targetMeal) return;

      // Swap meals between slots while preserving canonical slot names
      const updatedMeals = [...currentMeals];
      updatedMeals[sourceIdx] = {
        ...targetMeal,
        meal_type: sourceMeal.meal_type,
      };
      updatedMeals[targetIdx] = {
        ...sourceMeal,
        meal_type: targetMeal.meal_type,
      };

      const updatedPlan = {
        ...selectedPlan,
        meals: updatedMeals,
      };

      // Optimistic local state update
      const prevSettings = userSettings;
      setUserSettings((prev) => ({
        ...prev,
        selected_meal_plan: updatedPlan,
      }));
      setSwapSourceIndex(null);
      setIsSwapping(true);

      try {
        const res = await swapMealPlan(sourceIdx, targetIdx, updatedPlan);
        if (res && res.selected_meal_plan) {
          setUserSettings(res);
        }
        if (!isDrag) {
          Alert.alert(
            'Meals Swapped',
            `Swapped ${sourceMeal.dish_name} (${sourceMeal.meal_type}) with ${targetMeal.dish_name} (${targetMeal.meal_type}).`
          );
        }
      } catch (err) {
        console.warn('Meal swap API error:', err);
        setUserSettings(prevSettings);
        if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to swap meal slots.')) {
          return;
        }
        Alert.alert('Swap Error', err.message || 'Failed to persist swapped meal plan.');
      } finally {
        setIsSwapping(false);
      }
    },
    [requireAccess, handleApiError, isSwapping, selectedPlan, userSettings]
  );

  const updateHoverTarget = useCallback(
    (sourceIdx, dy) => {
      const layouts = itemLayoutsRef.current;
      const numMeals = selectedPlan?.meals?.length || 0;
      if (numMeals <= 1) return;

      const sourceLayout = layouts[sourceIdx];
      const sourceHeight = sourceLayout?.height || 135;
      const sourceY = sourceLayout?.y ?? sourceIdx * 135;
      const currentCenterY = sourceY + sourceHeight / 2 + dy;

      let closestIndex = sourceIdx;
      let minDistance = Infinity;

      for (let i = 0; i < numMeals; i++) {
        const layout = layouts[i];
        const itemHeight = layout?.height || 135;
        const itemY = layout?.y ?? i * 135;
        const itemCenterY = itemY + itemHeight / 2;

        const dist = Math.abs(currentCenterY - itemCenterY);
        if (dist < minDistance) {
          minDistance = dist;
          closestIndex = i;
        }
      }

      closestIndex = Math.max(0, Math.min(numMeals - 1, closestIndex));

      if (closestIndex !== hoverTargetIndexRef.current) {
        hoverTargetIndexRef.current = closestIndex;
        setHoverTargetIndex(closestIndex);
      }
    },
    [selectedPlan?.meals?.length]
  );

  const handleDropRelease = useCallback(() => {
    const sourceIdx = draggingIndexRef.current;
    const targetIdx = hoverTargetIndexRef.current;

    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: false,
    }).start();
    panY.setValue(0);

    setDraggingIndex(null);
    setHoverTargetIndex(null);
    setScrollEnabled(true);
    draggingIndexRef.current = null;
    hoverTargetIndexRef.current = null;

    if (sourceIdx !== null && targetIdx !== null && sourceIdx !== targetIdx) {
      handleSwapMeals(sourceIdx, targetIdx, { isDrag: true });
    }
  }, [handleSwapMeals, panY, scaleAnim]);

  const handleDropCancel = useCallback(() => {
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: false,
    }).start();
    panY.setValue(0);
    setDraggingIndex(null);
    setHoverTargetIndex(null);
    setScrollEnabled(true);
    draggingIndexRef.current = null;
    hoverTargetIndexRef.current = null;
  }, [panY, scaleAnim]);

  const panResponders = useMemo(() => {
    const mealsList = selectedPlan?.meals || [];
    return mealsList.map((_, idx) =>
      PanResponder.create({
        // Allow inner TouchableOpacity (recipe modal, swap button, log button) to receive initial touch
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        // Do not intercept or capture vertical scroll gestures to ensure standard ScrollView scrolling is never locked
        onMoveShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: () => false,
        onPanResponderGrant: () => {
          if (isSwapping || mealsList.length <= 1) return;
          draggingIndexRef.current = idx;
          hoverTargetIndexRef.current = idx;
          setDraggingIndex(idx);
          setHoverTargetIndex(idx);
          setScrollEnabled(false);
          panY.setValue(0);
          Animated.spring(scaleAnim, {
            toValue: 1.03,
            friction: 7,
            useNativeDriver: false,
          }).start();
        },
        onPanResponderMove: (_, gestureState) => {
          if (draggingIndexRef.current !== idx) return;
          panY.setValue(gestureState.dy);
          updateHoverTarget(idx, gestureState.dy);
        },
        onPanResponderRelease: () => {
          handleDropRelease();
        },
        onPanResponderTerminate: () => {
          handleDropCancel();
        },
        onPanResponderTerminationRequest: () => false,
      })
    );
  }, [selectedPlan?.meals, isSwapping, updateHoverTarget, handleDropRelease, handleDropCancel, panY, scaleAnim]);

  const downloadAction = (
    <TouchableOpacity
      style={styles.headerDownloadBtn}
      onPress={handleDownloadMealPlan}
      disabled={exportingPdf}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel="Export Meal Plan as PDF"
    >
      {exportingPdf ? (
        <ActivityIndicator size="small" color={colors.primary} />
      ) : (
        <Text style={styles.headerDownloadBtnText}>PDF</Text>
      )}
    </TouchableOpacity>
  );

  const totalLoggedCount = Number(loggedSuggestionsData?.total_logged_meals || 0);
  const allSuggestions = Array.isArray(loggedSuggestionsData?.suggestions)
    ? loggedSuggestionsData.suggestions
    : [];
  const filteredSuggestions =
    slotFilter === 'all'
      ? allSuggestions
      : allSuggestions.filter(
          (item) => (item.meal_type || 'lunch').toLowerCase() === slotFilter
        );
  const unlockPct = Math.min(100, Math.round((totalLoggedCount / 3) * 100));

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      {/* Normalized Header without Android double status bar padding */}
      <ScreenHeader
        title="Meals"
        rightAction={selectedPlan ? downloadAction : null}
      />
      <MotionLoadingOverlay visible={loading} seed={0} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEnabled={scrollEnabled}
      >
        {loadError ? (
          <Card variant="default" style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Failed to Load Meals</Text>
            <Text style={styles.emptySubtext}>
              {loadError}
            </Text>
            <Button
              variant="primary"
              size="md"
              title="Tap to Retry"
              onPress={loadData}
              fullWidth
            />
          </Card>
        ) : (
          <>
          <View style={styles.suggestionsWrap}>
            {totalLoggedCount >= 3 && allSuggestions.length > 0 ? (
              <>
                <View style={styles.suggestionsHeader}>
                  <Text style={styles.suggestionsTitle}>Suggested from Your Meals</Text>
                  <Text style={styles.suggestionsSub}>
                    {loggedSuggestionsData.remaining_calories} kcal left · {Math.round(loggedSuggestionsData.remaining_protein || 0)}g protein left
                  </Text>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.slotFilterRow}
                >
                  {['all', 'breakfast', 'lunch', 'snack', 'dinner'].map((slot) => {
                    const active = slotFilter === slot;
                    const label = slot === 'all' ? 'All' : slot.charAt(0).toUpperCase() + slot.slice(1);
                    return (
                      <TouchableOpacity
                        key={slot}
                        style={[styles.slotFilterChip, active && styles.slotFilterChipActive]}
                        onPress={() => setSlotFilter(slot)}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.slotFilterChipText, active && styles.slotFilterChipTextActive]}>
                          {label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {filteredSuggestions.length > 0 ? (
                  filteredSuggestions.map((item, idx) => {
                    const isLoggingThis = loggingSuggestionName === item.name;
                    return (
                      <Card key={`${item.name}-${idx}`} variant="default" style={styles.suggestionCard}>
                        <View style={styles.suggestionRow}>
                          <View style={styles.suggestionInfo}>
                            <Text style={styles.suggestionReason}>{item.reason}</Text>
                            <Text style={styles.suggestionName} numberOfLines={2}>{item.name}</Text>
                            <Text style={styles.suggestionMacros}>
                              {item.calories} kcal · P: {Math.round(item.protein || 0)}g · C: {Math.round(item.carbs || 0)}g · F: {Math.round(item.fat || 0)}g
                            </Text>
                          </View>
                          <TouchableOpacity
                            style={[styles.suggestionLogBtn, isLoggingThis && styles.suggestionLogBtnDisabled]}
                            disabled={isLoggingThis}
                            activeOpacity={0.82}
                            onPress={async () => {
                              if (!requireAccess('Upgrade to CoreControl Pro to log meals.')) return;
                              try {
                                setLoggingSuggestionName(item.name);
                                await logMeal(item.name, item.meal_type || 'lunch', todayStr);
                                showToast({
                                  type: 'success',
                                  title: 'Meal Logged',
                                  message: `${item.name} added to today's diary.`,
                                  badge: item.meal_type || 'lunch',
                                });
                                await loadData({ silent: true });
                              } catch (err) {
                                if (!handleApiError(err)) {
                                  Alert.alert('Logging Failed', err.message || 'Could not log meal.');
                                }
                              } finally {
                                setLoggingSuggestionName(null);
                              }
                            }}
                          >
                            <Text style={styles.suggestionLogBtnText}>
                              {isLoggingThis ? '...' : '+ Log'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </Card>
                    );
                  })
                ) : (
                  <Card variant="default" style={styles.emptyCard}>
                    <Text style={styles.emptySubtext}>
                      No logged {slotFilter} meals yet. Try another slot or log one from Today.
                    </Text>
                  </Card>
                )}

                <Button
                  variant="outline"
                  size="md"
                  title="Log Another Meal"
                  onPress={() => navigation.navigate('Today')}
                  fullWidth
                />
              </>
            ) : (
              <Card variant="default" style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>Build Suggestions from Your Meals</Text>
                <Text style={styles.emptySubtext}>
                  Log 3 meals and we&apos;ll suggest your go-to dishes matched to your remaining calories &amp; protein.
                </Text>
                <View style={styles.unlockProgressWrap}>
                  <View style={styles.unlockProgressTrack}>
                    <View style={[styles.unlockProgressFill, { width: `${unlockPct}%` }]} />
                  </View>
                  <Text style={styles.unlockProgressLabel}>
                    {Math.min(totalLoggedCount, 3)}/3 meals logged
                  </Text>
                </View>
                <Button
                  variant="primary"
                  size="md"
                  title="Log Your First Meal"
                  onPress={() => navigation.navigate('Today')}
                  fullWidth
                />
              </Card>
            )}
          </View>

          {selectedPlan ? (
          <>
            {/* Redesigned Motion-UI Master Meal Plan Overview */}
            <MotionMasterPlanCard
              title={selectedPlan.title || 'Daily Meal Plan'}
              goalType={userSettings?.goal_type || 'fat_loss'}
              dietType={userSettings?.diet_type || 'veg'}
              estimatedCost={selectedPlan.estimated_cost}
              hoursUntilNextChange={
                userSettings?.can_change_plan === false
                  ? userSettings.hours_until_next_plan_change || 1
                  : null
              }
              calories={selectedPlan.daily_calories || userSettings?.calorie_goal || 2000}
              protein={selectedPlan.protein_g || userSettings?.protein_goal || 150}
              carbs={selectedPlan.carbs_g || userSettings?.carbs_goal || 200}
              fat={selectedPlan.fat_g || userSettings?.fat_goal || 65}
              frame={mealsFrame}
            />

            {/* Daily Meal Schedule Section Header */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Daily Schedule</Text>
              <Badge variant="neutral" label={`${selectedPlan.meals?.length || 0} Meals`} size="sm" />
            </View>

            {/* Redesigned Motion-UI Planned Meal Cards */}
            {selectedPlan.meals && selectedPlan.meals.length > 0 ? (
              selectedPlan.meals.map((m, idx) => {
                const typeLower = (m.meal_type || 'lunch').toLowerCase();
                const costInfo = estimateMealCost(m, selectedPlan, userSettings);
                const mealStatus = getPlannedMealStatus(m, todayMeals);
                const logged = mealStatus.status !== 'unlogged';
                const isLoggingThis = loggingMealType === typeLower;

                return (
                  <MotionPlannedMealItem
                    key={idx}
                    index={idx}
                    mealType={m.meal_type || 'Meal'}
                    dishName={m.dish_name}
                    calories={m.calories}
                    protein={m.protein}
                    carbs={m.carbs}
                    fat={m.fat}
                    costFormatted={costInfo?.formatted}
                    logged={logged}
                    mealStatus={mealStatus.status}
                    substitutionSummary={mealStatus.summaryLabel}
                    loading={isLoggingThis}
                    frame={mealsFrame}
                    onPressCard={() => setActiveMeal(m)}
                    onPressSwap={() => {
                      if (!requireAccess('Upgrade to CoreControl Pro to customize and swap meal slots.')) {
                        return;
                      }
                      setSwapSourceIndex(idx);
                    }}
                    onPressLog={() => handleLogMeal(m)}
                  />
                );
              })
            ) : (
              <Text style={styles.emptySubtext}>No meal items listed in this plan.</Text>
            )}

            {/* Bottom Actions */}
            <View style={styles.bottomActions}>
              <Button
                variant="secondary"
                size="md"
                title={exportingPdf ? 'Exporting PDF...' : 'Export Meal Plan (PDF)'}
                onPress={handleDownloadMealPlan}
                disabled={exportingPdf}
                loading={exportingPdf}
                fullWidth
              />
            </View>
          </>
          ) : null}
          </>
        )}
      </ScrollView>

      {/* Rich Meal Detail Modal */}
      <MealDetailModal
        visible={Boolean(activeMeal)}
        meal={activeMeal}
        selectedPlan={selectedPlan}
        userSettings={userSettings}
        isAlreadyLogged={isMealLoggedToday(activeMeal)}
        isLogging={loggingMealType === (activeMeal?.meal_type || '').toLowerCase()}
        onLogMeal={handleLogMeal}
        onClose={() => setActiveMeal(null)}
      />

      {/* AI Meal Plan Generator Modal */}
      <MealPlanSelectorModal
        visible={planSelectorOpen}
        onClose={() => setPlanSelectorOpen(false)}
        onPlanSelected={(updatedSettings) => {
          setPlanSelectorOpen(false);
          if (updatedSettings) {
            setUserSettings(updatedSettings);
          } else {
            loadData({ silent: true });
          }
        }}
        onBackToWizard={() => {
          setPlanSelectorOpen(false);
          navigation.navigate('Profile');
        }}
      />

      {/* Quick Meal Swapping Slot Selector Modal (Follow-up 1) */}
      <Modal
        visible={swapSourceIndex !== null}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setSwapSourceIndex(null)}
      >
        <View style={styles.swapModalOverlay}>
          <View style={styles.swapModalContent}>
            <View style={styles.swapModalHeader}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={styles.swapModalTitle}>⇅ Swap Meal Slot</Text>
                <Text style={styles.swapModalSub} numberOfLines={1}>
                  Move {selectedPlan?.meals?.[swapSourceIndex]?.dish_name} to:
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setSwapSourceIndex(null)}
                style={styles.swapModalCloseBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close swap modal"
              >
                <CloseIcon size={14} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.swapSlotsList} showsVerticalScrollIndicator={false}>
              {selectedPlan?.meals?.map((targetMeal, targetIdx) => {
                const isCurrent = targetIdx === swapSourceIndex;
                const slotNum = `0${targetIdx + 1}`.slice(-2);
                return (
                  <TouchableOpacity
                    key={targetIdx}
                    style={[
                      styles.swapSlotItem,
                      isCurrent && styles.swapSlotItemCurrent,
                    ]}
                    disabled={isCurrent || isSwapping}
                    onPress={() => handleSwapMeals(swapSourceIndex, targetIdx)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Swap with ${targetMeal.meal_type}: ${targetMeal.dish_name}`}
                  >
                    <View style={styles.swapSlotLeft}>
                      <View style={styles.swapSlotBadge}>
                        <Text style={styles.swapSlotBadgeText}>{slotNum}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={styles.swapSlotType}>{targetMeal.meal_type}</Text>
                          {isCurrent && (
                            <View style={styles.currentSlotBadge}>
                              <Text style={styles.currentSlotText}>Current Slot</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.swapSlotDish} numberOfLines={1}>
                          {targetMeal.dish_name}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.swapSlotRight}>
                      <Text style={styles.swapSlotCals}>{targetMeal.calories} kcal</Text>
                      {!isCurrent && (
                        <Text style={styles.swapActionArrow}>Swap ⇅</Text>
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loaderText: {
    color: colors.textSecondary,
    fontSize: typography?.sizes?.sm || 13,
    marginTop: 10,
  },
  headerDownloadBtn: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  headerDownloadBtnText: {
    color: colors.primary,
    fontSize: typography?.sizes?.sm || 13,
    fontWeight: '700',
  },
  scroll: {
    padding: spacing.screenPadding || 16,
    paddingBottom: 140,
  },
  emptyCard: {
    alignItems: 'center',
    padding: 24,
    marginTop: 30,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: typography?.sizes?.lg || 20,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: typography?.sizes?.sm || 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 18,
  },
  // Master Plan Overview Container Styles
  masterPlanContainer: {
    backgroundColor: colors.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 20,
  },
  masterHeaderBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  masterHeaderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  masterHeaderBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.8,
  },
  masterStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.successSubtle,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.success,
  },
  masterStatusText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.success,
  },
  masterPlanTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  masterPlanTagline: {
    fontSize: 12,
    color: colors.textSecondary,
    marginBottom: 12,
    lineHeight: 17,
  },
  masterBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  masterMacroTrack: {
    height: 4,
    backgroundColor: colors.gaugeTrack,
    borderRadius: 2,
    overflow: 'hidden',
    flexDirection: 'row',
    marginVertical: 12,
  },
  masterBarSeg: {
    height: '100%',
  },
  masterMacroStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  masterStatItem: {
    alignItems: 'center',
  },
  masterStatVal: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  masterStatLabel: {
    fontSize: 10,
    fontWeight: '500',
    color: colors.textMuted,
    marginTop: 2,
    textTransform: 'uppercase',
  },
  statDivider: {
    width: 1,
    height: 20,
    backgroundColor: colors.border,
  },

  // Section Header
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  sectionSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },

  // Warm Botanical Linen Meal Cards
  conciseMealCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 0,
    justifyContent: 'space-between',
  },

  // Card Internal Rows
  conciseTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  mealSlotPill: {
    backgroundColor: colors.primaryLight,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  mealSlotPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  conciseRightPills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  loggedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.successSubtle,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  loggedPillText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.success,
  },
  conciseCalText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },

  conciseTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    gap: 8,
  },
  conciseDishTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    flex: 1,
  },
  conciseCostText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textMuted,
  },

  glanceableMacroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  glanceableMacroText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  macroSep: {
    color: colors.border,
  },
  tapRecipeHintGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  tapRecipeHint: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '500',
  },

  conciseActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: 10,
    marginTop: 4,
  },
  swapAffordanceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  swapAffordanceText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  actionLoggedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.successSubtle,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  actionLoggedText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.success,
  },
  quickMarkEatenBtn: {
    backgroundColor: colors.primaryLight,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  quickMarkEatenText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },

  // Meal Swapping Modal Styles
  swapModalOverlay: {
    flex: 1,
    backgroundColor: colors.surfaceOverlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  swapModalContent: {
    width: '100%',
    maxHeight: '82%',
    backgroundColor: colors.surfaceModal || colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    shadowColor: '#1A241A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 6,
  },
  swapModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingBottom: 12,
    marginBottom: 12,
  },
  swapModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  swapModalSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  swapModalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  swapModalCloseText: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  swapSlotsList: {
    maxHeight: 340,
  },
  swapSlotItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  swapSlotItemCurrent: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
    opacity: 0.75,
  },
  swapSlotLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginRight: 8,
  },
  swapSlotBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapSlotBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  swapSlotType: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
    textTransform: 'uppercase',
  },
  currentSlotBadge: {
    backgroundColor: colors.primaryLight,
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  currentSlotText: {
    fontSize: 9,
    color: colors.primary,
    fontWeight: '700',
  },
  swapSlotDish: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    marginTop: 2,
  },
  swapSlotRight: {
    alignItems: 'flex-end',
    gap: 3,
  },
  swapSlotCals: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  swapActionArrow: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },

  // Drag & Drop Reordering Styles
  cardWrapper: {
    marginBottom: 10,
    borderRadius: 12,
  },
  cardWrapperDragging: {
    zIndex: 9999,
    elevation: 12,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
  },
  cardWrapperHoverTarget: {
    borderWidth: 2,
    borderColor: colors.primary,
    borderStyle: 'dashed',
    borderRadius: 12,
    backgroundColor: colors.primarySubtle,
  },
  dropPreviewBanner: {
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 10,
    alignItems: 'center',
    marginBottom: 6,
  },
  dropPreviewText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 0.5,
  },
  dragHandleGrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 3,
    height: 22,
  },
  dragHandleGripActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  dragHandleIcon: {
    fontSize: 12,
    lineHeight: 14,
    color: colors.textSecondary,
    fontWeight: '800',
    includeFontPadding: false,
  },
  dragHandleIconActive: {
    color: colors.primary,
  },
  dragHandleLabel: {
    fontSize: 9,
    lineHeight: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  dragHandleLabelActive: {
    color: colors.primary,
  },
  reorderActionsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickStepArrows: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  microArrowBtn: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  microArrowText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
  },

  bottomActions: {
    gap: 12,
    marginTop: 16,
  },
  suggestionsWrap: {
    gap: 12,
    marginBottom: 20,
  },
  slotFilterRow: {
    gap: 8,
    paddingBottom: 2,
  },
  slotFilterChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  slotFilterChipActive: {
    backgroundColor: colors.textPrimary,
    borderColor: colors.textPrimary,
  },
  slotFilterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  slotFilterChipTextActive: {
    color: colors.textOnPrimary,
  },
  unlockProgressWrap: {
    width: '100%',
    maxWidth: 240,
    gap: 6,
    marginVertical: 6,
    alignItems: 'center',
  },
  unlockProgressTrack: {
    width: '100%',
    height: 6,
    borderRadius: 999,
    backgroundColor: colors.surfaceElevated || colors.border,
    overflow: 'hidden',
  },
  unlockProgressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: colors.primary,
  },
  unlockProgressLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  suggestionsHeader: {
    gap: 3,
    paddingHorizontal: 2,
  },
  suggestionsTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  suggestionsSub: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  suggestionCard: {
    padding: 14,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  suggestionInfo: {
    flex: 1,
    gap: 3,
  },
  suggestionReason: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  suggestionName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  suggestionMacros: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  suggestionLogBtn: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minWidth: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionLogBtnDisabled: {
    opacity: 0.6,
  },
  suggestionLogBtnText: {
    color: colors.textOnPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
});
