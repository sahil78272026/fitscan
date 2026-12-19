import React, { useState, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Platform,
} from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors, radius, shadows } from '../theme';
import { spring, clamp01 } from '../motion/spring';

function SunriseIcon({ size = 13, color = colors.fat || '#DFA035' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2v6M4.93 10.93l1.41 1.41M19.07 10.93l-1.41 1.41M2 18h20M12 11a4 4 0 00-4 4h8a4 4 0 00-4-4zM8 6l4-4 4 4"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SunIcon({ size = 13, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="4" stroke={color} strokeWidth="2" />
      <Path
        d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </Svg>
  );
}

function MoonIcon({ size = 13, color = colors.carbs || '#3B82C4' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CloseIcon({ size = 12, color = colors.textSecondary || '#667766' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 6L6 18M6 6l12 12"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function renderMealIcon(mealType, size = 13) {
  switch (mealType) {
    case 'breakfast':
      return <SunriseIcon size={size} color={colors.fat || '#DFA035'} />;
    case 'lunch':
      return <SunIcon size={size} color={colors.primary || '#2E6B34'} />;
    case 'dinner':
      return <MoonIcon size={size} color={colors.carbs || '#3B82C4'} />;
    default:
      return <SunIcon size={size} color={colors.primary || '#2E6B34'} />;
  }
}

const MEAL_CONFIG = {
  breakfast: {
    label: 'Breakfast',
    ratio: 0.25,
    tag: 'Missed Breakfast',
  },
  lunch: {
    label: 'Lunch',
    ratio: 0.35,
    tag: 'Missed Lunch',
  },
  dinner: {
    label: 'Dinner',
    ratio: 0.3,
    tag: 'Missed Dinner',
  },
};

const SNOOZE_DURATION_MS = 45 * 60 * 1000; // 45 minutes

export default function MissedMealBanner({
  user,
  userSettings,
  summary,
  isToday,
  onLogMeal,
  scrollSignal = 0,
}) {
  const [selectedMealType, setSelectedMealType] = useState(null);
  const [dismissedMeals, setDismissedMeals] = useState({});
  const [shakeT, setShakeT] = useState(0.65);

  useEffect(() => {
    if (!scrollSignal) return;
    let current = 0;
    const dt = 1 / 60;
    setShakeT(0);
    const id = setInterval(() => {
      current = Math.min(0.65, current + dt);
      setShakeT(current);
      if (current >= 0.65) {
        clearInterval(id);
      }
    }, 1000 / 60);
    return () => clearInterval(id);
  }, [scrollSignal]);

  const shakeEnvelope = 1 - clamp01(spring(shakeT, 'settle', 0, 1));
  const shakeX = shakeT > 0 && shakeT < 0.65
    ? Math.sin(shakeT * Math.PI * 10) * 6 * shakeEnvelope
    : 0;

  useEffect(() => {
    async function loadDismissals() {
      try {
        const raw = await AsyncStorage.getItem('fitscan_missed_meals_dismissed');
        if (raw) {
          setDismissedMeals(JSON.parse(raw));
        }
      } catch (e) {
        // ignore
      }
    }
    loadDismissals();
  }, []);

  // Do not show banner if not today or no active meal plan
  const activePlan = useMemo(() => {
    const raw = userSettings?.selected_meal_plan;
    if (!raw) return null;
    if (typeof raw === 'object') return Object.keys(raw).length > 0 ? raw : null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0 ? parsed : null;
    } catch {
      return null;
    }
  }, [userSettings?.selected_meal_plan]);

  if (!isToday || !activePlan) {
    return null;
  }

  const loggedMeals = summary?.meals || [];
  const now = new Date();
  const currentHour = now.getHours();
  const currentTime = now.getTime();

  const hasBreakfast = loggedMeals.some(
    (m) => m.meal_type?.toLowerCase() === 'breakfast'
  );
  const hasLunch = loggedMeals.some(
    (m) => m.meal_type?.toLowerCase() === 'lunch'
  );
  const hasDinner = loggedMeals.some(
    (m) => m.meal_type?.toLowerCase() === 'dinner'
  );

  const missedMeals = [];

  // Check breakfast: 11:00 AM or later, or if lunch/dinner already logged
  if (!hasBreakfast && (currentHour >= 11 || hasLunch || hasDinner)) {
    const dismissedAt = dismissedMeals['breakfast'];
    if (!dismissedAt || currentTime - dismissedAt > SNOOZE_DURATION_MS) {
      missedMeals.push('breakfast');
    }
  }

  // Check lunch: 3:00 PM (15:00) or later, or if dinner already logged
  if (!hasLunch && (currentHour >= 15 || hasDinner)) {
    const dismissedAt = dismissedMeals['lunch'];
    if (!dismissedAt || currentTime - dismissedAt > SNOOZE_DURATION_MS) {
      missedMeals.push('lunch');
    }
  }

  // Check dinner: 9:00 PM (21:00) or later
  if (!hasDinner && currentHour >= 21) {
    const dismissedAt = dismissedMeals['dinner'];
    if (!dismissedAt || currentTime - dismissedAt > SNOOZE_DURATION_MS) {
      missedMeals.push('dinner');
    }
  }

  if (missedMeals.length === 0) {
    return null;
  }

  // Active meal type (prefer explicitly selected tab if still missed, else latest missed)
  const activeMealType =
    selectedMealType && missedMeals.includes(selectedMealType)
      ? selectedMealType
      : missedMeals[missedMeals.length - 1];

  const config = MEAL_CONFIG[activeMealType];
  if (!config) return null;

  // User's first name for personalization
  const rawName = user?.name || userSettings?.name || '';
  const firstName = rawName.trim() ? rawName.trim().split(' ')[0] : 'there';

  // Macro & dish info from active plan
  const planMeals = activePlan?.meals || [];
  const planMeal = planMeals.find(
    (m) => m.meal_type?.toLowerCase() === activeMealType
  );

  let targetCalories, targetProtein, targetCarbs, targetFat, dishName;

  if (planMeal) {
    targetCalories = planMeal.calories;
    targetProtein = planMeal.protein;
    targetCarbs = planMeal.carbs;
    targetFat = planMeal.fat;
    dishName = planMeal.dish_name;
  } else {
    const calsGoal = summary?.calorie_goal || userSettings?.calorie_goal || 2000;
    const protGoal = summary?.protein_goal || userSettings?.protein_goal || 150;
    const carbsGoal = summary?.carbs_goal || userSettings?.carbs_goal || 200;
    const fatGoal = summary?.fat_goal || userSettings?.fat_goal || 65;

    targetCalories = Math.round(calsGoal * config.ratio);
    targetProtein = Math.round(protGoal * config.ratio);
    targetCarbs = Math.round(carbsGoal * config.ratio);
    targetFat = Math.round(fatGoal * config.ratio);
    dishName = null;
  }

  const handleDismiss = async () => {
    const updated = {
      ...dismissedMeals,
      [activeMealType]: Date.now(),
    };
    setDismissedMeals(updated);
    try {
      await AsyncStorage.setItem('fitscan_missed_meals_dismissed', JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const handleLogClick = () => {
    if (onLogMeal) {
      onLogMeal(activeMealType, dishName);
    }
  };

  return (
    <View style={[styles.bannerContainer, { transform: [{ translateX: shakeX }] }]}>
      <View style={styles.bannerHeaderRow}>
        <View style={styles.badgeRow}>
          <View style={styles.pulseDot} />
          {renderMealIcon(activeMealType, 12)}
          <Text style={styles.badgeText}>{config.tag}</Text>
        </View>

        {missedMeals.length > 1 && (
          <View style={styles.miniTabsRow}>
            {missedMeals.map((type) => {
              const isActive = activeMealType === type;
              return (
                <TouchableOpacity
                  key={type}
                  style={[styles.miniTab, isActive && styles.miniTabActive]}
                  onPress={() => setSelectedMealType(type)}
                  activeOpacity={0.7}
                >
                  {renderMealIcon(type, 12)}
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <TouchableOpacity
          style={styles.closeBtn}
          onPress={handleDismiss}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Dismiss missed meal reminder"
        >
          <CloseIcon size={16} color={colors.textPrimary || '#1A241A'} />
        </TouchableOpacity>
      </View>

      <Text style={styles.headline}>
        <Text style={styles.headlineBold}>{firstName}</Text>,{' '}
        {dishName ? `planned: ${dishName}` : `missing ~${targetCalories} kcal`}
      </Text>

      {/* Planned Macro Distribution */}
      <View style={styles.macroRow}>
        <View style={styles.macroPill}>
          <Text style={[styles.macroPillVal, { color: colors.primary || '#2E6B34' }]}>{targetCalories}</Text>
          <Text style={styles.macroPillLbl}> kcal</Text>
        </View>
        <Text style={styles.macroDot}>•</Text>
        <View style={styles.macroPill}>
          <Text style={[styles.macroPillVal, { color: colors.protein || '#D95D4E' }]}>{targetProtein}g</Text>
          <Text style={styles.macroPillLbl}> protein</Text>
        </View>
        <Text style={styles.macroDot}>•</Text>
        <View style={styles.macroPill}>
          <Text style={[styles.macroPillVal, { color: colors.carbs || '#3B82C4' }]}>{targetCarbs}g</Text>
          <Text style={styles.macroPillLbl}> carbs</Text>
        </View>
        <Text style={styles.macroDot}>•</Text>
        <View style={styles.macroPill}>
          <Text style={[styles.macroPillVal, { color: colors.fat || '#DFA035' }]}>{targetFat}g</Text>
          <Text style={styles.macroPillLbl}> fat</Text>
        </View>
      </View>

      {/* Log Now Action Button */}
      <TouchableOpacity
        style={styles.logActionBtn}
        onPress={handleLogClick}
        activeOpacity={0.8}
      >
        <Text style={styles.logActionBtnText}>
          {dishName ? `Log Planned ${config.label} (${dishName})` : `Log ${config.label} Now`}
        </Text>
        <Text style={styles.logActionArrow}>→</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bannerContainer: {
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    padding: 16,
    marginBottom: 16,
    gap: 12,
    ...(shadows.sm || {}),
  },
  bannerHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryLight || '#EDF4E8',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full || 999,
    gap: 6,
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  pulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary || '#2E6B34',
  },
  badgeText: {
    color: colors.primary || '#2E6B34',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  miniTabsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  miniTab: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  miniTabActive: {
    borderColor: colors.primary || '#2E6B34',
    backgroundColor: colors.primaryLight || '#EDF4E8',
  },
  miniTabIcon: {
    fontSize: 12,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: {
    fontSize: 15,
    fontFamily: Platform.select({ ios: 'Georgia', android: 'serif' }),
    color: colors.textSecondary || '#667766',
    lineHeight: 21,
  },
  headlineBold: {
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
  },
  macroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  macroPill: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  macroPillVal: {
    fontSize: 12,
    fontWeight: '700',
  },
  macroPillLbl: {
    fontSize: 11,
    color: colors.textSecondary || '#667766',
  },
  macroDot: {
    color: colors.border || '#E8E2D8',
    fontSize: 12,
  },
  logActionBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 14,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  logActionBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  logActionArrow: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
