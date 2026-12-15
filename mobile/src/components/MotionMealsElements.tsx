import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, ActivityIndicator } from 'react-native';
import { radii, innerRadius, spacing, font } from '../theme/tokens';
import { colors as appColors } from '../theme/colors';
import { spring, clamp01 } from '../motion/spring';

const colors = {
  bg: appColors.background,
  surface: appColors.surface,
  raised: appColors.surfaceElevated,
  raised2: appColors.surfaceActive,
  border: appColors.border,
  text: appColors.textPrimary,
  text2: appColors.textSecondary,
  text3: appColors.textTertiary,
  accent: appColors.primary,
  accentText: appColors.textOnPrimary,
};

const CARD_OUTER_R = radii.xl; // 24
const CARD_PAD = spacing.md; // 12
// inner = 24 - 12 = 12
const CARD_INNER_R = innerRadius(CARD_OUTER_R, CARD_PAD);

const TILE_OUTER_R = CARD_INNER_R; // 12
const TILE_PAD = spacing.sm; // 8
// inner = 12 - 8 = 4
const TILE_INNER_R = innerRadius(TILE_OUTER_R, TILE_PAD);

export interface MealsMotionFrame {
  t: number;
  heroOpacity: number;
  heroTranslateY: number;
  barProgress: number;
  cardProgress: (idx: number) => { opacity: number; translateY: number };
}

export function computeMealsFrame(t: number): MealsMotionFrame {
  const safeT = Math.max(0, t);
  const heroOpacity = clamp01(spring(safeT, 'soft', 0, 1));
  const heroTranslateY = spring(safeT, 'settle', 14, 0);
  const barProgress = clamp01(spring(Math.max(0, safeT - 0.1), 'settle', 0, 1));

  return {
    t: safeT,
    heroOpacity,
    heroTranslateY,
    barProgress,
    cardProgress: (idx: number) => {
      const ct = Math.max(0, safeT - 0.08 - idx * 0.05);
      return {
        opacity: clamp01(spring(ct, 'soft', 0, 1)),
        translateY: spring(ct, 'settle', 14, 0),
      };
    },
  };
}

export function useMealsMotionScene(durationSeconds = 1.4): MealsMotionFrame {
  const [t, setT] = useState(0);
  const stepRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const dt = 1 / 60;
    let current = 0;

    const renderAt = (targetT: number) => {
      const clamped = Math.max(0, targetT);
      setT(clamped);
      return computeMealsFrame(clamped);
    };

    const g = globalThis as unknown as {
      d3Motion?: { renderAt: (targetT: number) => MealsMotionFrame };
    };
    g.d3Motion = { renderAt };

    if (typeof window !== 'undefined') {
      (window as unknown as { d3Motion?: { renderAt: (targetT: number) => MealsMotionFrame } }).d3Motion = {
        renderAt,
      };
    }

    stepRef.current = setInterval(() => {
      current = Math.min(durationSeconds, current + dt);
      setT(current);
      if (current >= durationSeconds && stepRef.current) {
        clearInterval(stepRef.current);
        stepRef.current = null;
      }
    }, 1000 / 60);

    return () => {
      if (stepRef.current) {
        clearInterval(stepRef.current);
        stepRef.current = null;
      }
    };
  }, [durationSeconds]);

  return computeMealsFrame(t);
}

interface MotionMasterPlanCardProps {
  title: string;
  goalType: string;
  dietType: string;
  estimatedCost?: string | null;
  hoursUntilNextChange?: number | null;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  frame: MealsMotionFrame;
}

export function MotionMasterPlanCard({
  title,
  goalType,
  dietType,
  estimatedCost,
  hoursUntilNextChange,
  calories,
  protein,
  carbs,
  fat,
  frame,
}: MotionMasterPlanCardProps) {
  const totalMacroCals = protein * 4 + carbs * 4 + fat * 9 || 1;
  const proteinPct = Math.round(((protein * 4) / totalMacroCals) * 100);
  const carbsPct = Math.round(((carbs * 4) / totalMacroCals) * 100);
  const fatPct = Math.max(0, 100 - proteinPct - carbsPct);

  const tiles = [
    { key: 'kcal', label: 'Daily', value: `${calories}`, unit: 'kcal', pct: 100 },
    { key: 'p', label: 'Protein', value: `${protein}g`, unit: `${proteinPct}%`, pct: proteinPct },
    { key: 'c', label: 'Carbs', value: `${carbs}g`, unit: `${carbsPct}%`, pct: carbsPct },
    { key: 'f', label: 'Fat', value: `${fat}g`, unit: `${fatPct}%`, pct: fatPct },
  ];

  return (
    <View
      style={[
        styles.heroCard,
        {
          opacity: frame.heroOpacity,
          transform: [{ translateY: frame.heroTranslateY }],
        },
      ]}
    >
      <View style={styles.heroTopRow}>
        <View style={styles.planTag}>
          <Text style={styles.planTagText}>DAILY PLAN</Text>
        </View>
        <View style={styles.activePill}>
          <View style={styles.activeDot} />
          <Text style={styles.activePillText}>Active</Text>
        </View>
      </View>

      <Text style={styles.heroTitle}>{title}</Text>

      <View style={styles.metaRow}>
        <View style={styles.metaChip}>
          <Text style={styles.metaChipText}>{goalType.replace('_', ' ').toUpperCase()}</Text>
        </View>
        <View style={styles.metaChip}>
          <Text style={styles.metaChipText}>{dietType.toUpperCase()}</Text>
        </View>
        {estimatedCost ? (
          <View style={styles.metaChip}>
            <Text style={styles.metaChipText}>{estimatedCost}</Text>
          </View>
        ) : null}
        {hoursUntilNextChange != null ? (
          <View style={styles.metaChip}>
            <Text style={[styles.metaChipText, font.tabular]}>
              Change in {hoursUntilNextChange}h
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.macroGrid}>
        {tiles.map((tile) => (
          <View key={tile.key} style={styles.macroTile}>
            <Text style={styles.macroLabel}>{tile.label}</Text>
            <Text style={[styles.macroVal, font.tabular]}>{tile.value}</Text>
            <Text style={[styles.macroUnit, font.tabular]}>{tile.unit}</Text>
            <View style={styles.macroTrack}>
              <View
                style={[
                  styles.macroFill,
                  { width: `${Math.round(tile.pct * frame.barProgress)}%` },
                ]}
              />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

interface MotionPlannedMealItemProps {
  index: number;
  mealType: string;
  dishName: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  costFormatted?: string;
  logged: boolean;
  mealStatus?: 'unlogged' | 'on_plan' | 'substituted';
  substitutionSummary?: string | null;
  loading: boolean;
  frame: MealsMotionFrame;
  onPressCard: () => void;
  onPressSwap: () => void;
  onPressLog: () => void;
}

export function MotionPlannedMealItem({
  index,
  mealType,
  dishName,
  calories,
  protein,
  carbs,
  fat,
  costFormatted,
  logged,
  mealStatus,
  substitutionSummary,
  loading,
  frame,
  onPressCard,
  onPressSwap,
  onPressLog,
}: MotionPlannedMealItemProps) {
  const resolvedStatus = mealStatus || (logged ? 'on_plan' : 'unlogged');
  const anim = frame.cardProgress(index);
  const [pressed, setPressed] = useState(false);
  const [tapT, setTapT] = useState(1);

  const triggerScale = () => {
    setTapT(0);
    let cur = 0;
    const id = setInterval(() => {
      cur = Math.min(1, cur + 1 / 14);
      setTapT(cur);
      if (cur >= 1) clearInterval(id);
    }, 1000 / 60);
  };

  const scale = pressed
    ? spring(tapT, 'settle', 1, 0.97)
    : spring(tapT, 'settle', 0.97, 1);

  return (
    <View
      style={{
        opacity: anim.opacity,
        transform: [{ translateY: anim.translateY }, { scale }],
        marginBottom: spacing.md,
      }}
    >
      <TouchableOpacity
        style={styles.mealCard}
        activeOpacity={0.92}
        onPress={onPressCard}
        onPressIn={() => {
          setPressed(true);
          triggerScale();
        }}
        onPressOut={() => {
          setPressed(false);
          triggerScale();
        }}
        accessibilityRole="button"
        accessibilityLabel={`${mealType}: ${dishName}, ${calories} calories.`}
      >
        <View style={styles.mealTopRow}>
          <View style={styles.slotPill}>
            <Text style={styles.slotPillText}>{mealType.toUpperCase()}</Text>
          </View>
          <View style={styles.mealTopRight}>
            {resolvedStatus === 'on_plan' ? (
              <View style={styles.loggedPill}>
                <Text style={styles.loggedPillText}>Logged</Text>
              </View>
            ) : resolvedStatus === 'substituted' ? (
              <View style={styles.loggedPill}>
                <Text style={styles.loggedPillText}>Substituted</Text>
              </View>
            ) : null}
            <Text style={[styles.calText, font.tabular]}>{calories} kcal</Text>
          </View>
        </View>

        <View style={styles.titleRow}>
          <Text style={styles.dishTitle} numberOfLines={2}>
            {dishName}
          </Text>
          {costFormatted ? (
            <Text style={[styles.costText, font.tabular]}>{costFormatted}</Text>
          ) : null}
        </View>

        <View style={styles.macroStrip}>
          <Text style={[styles.macroStripText, font.tabular]}>
            P {protein}g  ·  C {carbs}g  ·  F {fat}g
          </Text>
          <Text style={styles.recipeCue}>Recipe →</Text>
        </View>

        {resolvedStatus === 'substituted' && substitutionSummary ? (
          <View style={styles.substitutedStrip}>
            <Text style={[styles.substitutedStripText, font.tabular]} numberOfLines={2}>
              {substitutionSummary}
            </Text>
          </View>
        ) : null}

        <View style={styles.actionRow}>
          <TouchableOpacity
            style={styles.swapBtn}
            onPress={(e) => {
              e.stopPropagation?.();
              onPressSwap();
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.swapBtnText}>Swap Slot</Text>
          </TouchableOpacity>

          {resolvedStatus === 'on_plan' ? (
            <View style={styles.completedPill}>
              <Text style={styles.completedPillText}>Completed</Text>
            </View>
          ) : resolvedStatus === 'substituted' ? (
            <View style={styles.completedPill}>
              <Text style={styles.completedPillText}>Substituted</Text>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.logBtn}
              onPress={(e) => {
                e.stopPropagation?.();
                onPressLog();
              }}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator size="small" color={colors.accentText} />
              ) : (
                <Text style={styles.logBtnText}>Log Meal</Text>
              )}
            </TouchableOpacity>
          )}
        </View>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_OUTER_R, // 24
    padding: CARD_PAD, // 12
    marginBottom: spacing.lg,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  planTag: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  planTagText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  activePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 12
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  activePillText: {
    color: colors.text,
    fontSize: 11,
    fontWeight: '700',
  },
  heroTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: spacing.sm,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: spacing.md,
  },
  metaChip: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 12
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  metaChipText: {
    color: colors.text2,
    fontSize: 10,
    fontWeight: '700',
  },
  macroGrid: {
    flexDirection: 'row',
    gap: 6,
  },
  macroTile: {
    flex: 1,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: TILE_OUTER_R, // 12
    padding: TILE_PAD, // 8
  },
  macroLabel: {
    color: colors.text2,
    fontSize: 10,
    fontWeight: '600',
  },
  macroVal: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2,
  },
  macroUnit: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 6,
  },
  macroTrack: {
    height: 4,
    backgroundColor: colors.raised2,
    borderRadius: TILE_INNER_R, // 12 - 8 = 4
    overflow: 'hidden',
  },
  macroFill: {
    height: '100%',
    backgroundColor: colors.accent,
    borderRadius: TILE_INNER_R,
  },

  // Meal Card
  mealCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_OUTER_R, // 24
    padding: CARD_PAD, // 12
  },
  mealTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  slotPill: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 12
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  slotPillText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  mealTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  loggedPill: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 12
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  loggedPillText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '700',
  },
  calText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  dishTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  costText: {
    color: colors.text2,
    fontSize: 12,
    fontWeight: '600',
  },
  macroStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 12
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
  },
  macroStripText: {
    color: colors.text2,
    fontSize: 12,
    fontWeight: '600',
  },
  recipeCue: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  swapBtn: {
    flex: 1,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 12
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapBtnText: {
    color: colors.text2,
    fontSize: 12,
    fontWeight: '700',
  },
  logBtn: {
    flex: 1,
    backgroundColor: colors.accent,
    borderRadius: CARD_INNER_R, // 12
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logBtnText: {
    color: colors.accentText,
    fontSize: 12,
    fontWeight: '800',
  },
  completedPill: {
    flex: 1,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 12
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completedPillText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  substitutedStrip: {
    backgroundColor: appColors.primaryLight || '#EDF4E8',
    borderWidth: 1,
    borderColor: appColors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
    borderRadius: CARD_INNER_R, // 12
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    marginBottom: spacing.sm,
  },
  substitutedStripText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
});
