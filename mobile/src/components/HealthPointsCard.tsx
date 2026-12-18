import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors as appColors } from '../theme/colors';
import { innerRadius, font } from '../theme/tokens';
import { spring, clamp01 } from '../motion/spring';

// Concentric radii math: outer 24 - pad 12 = inner 12
const CARD_OUTER_R = 24;
const CARD_PAD = 12;
const INNER_TILE_R = innerRadius(CARD_OUTER_R, CARD_PAD); // 12
// Track outer 12 - pad 2 = inner 10
const TRACK_OUTER_R = 12;
const TRACK_PAD = 2;
const TRACK_INNER_R = innerRadius(TRACK_OUTER_R, TRACK_PAD); // 10

export interface HealthPointsBreakdown {
  total: number;
  caloriePts: number;
  proteinPts: number;
  consistencyPts: number;
  vitalityPts: number;
  tier: string;
}

export function computeHealthPoints({
  eatenCals = 0,
  goalCals = 2000,
  protein = 0,
  proteinGoal = 150,
  mealCount = 0,
  waterMl = 0,
  waterGoal = 2500,
  steps = 0,
  stepsGoal = 8000,
}): HealthPointsBreakdown {
  let caloriePts = 0;
  if (eatenCals > 0 && goalCals > 0) {
    const diffRatio = Math.abs(eatenCals - goalCals) / goalCals;
    if (diffRatio <= 0.15) {
      caloriePts = 35;
    } else {
      caloriePts = Math.max(8, Math.round(35 * Math.max(0, 1 - (diffRatio - 0.15) * 1.4)));
    }
  }

  const proteinPts =
    proteinGoal > 0 ? Math.round(Math.min(1, Math.max(0, protein / proteinGoal)) * 30) : 0;

  const consistencyPts =
    mealCount >= 3 ? 20 : mealCount === 2 ? 15 : mealCount === 1 ? 10 : 0;

  const waterScore = waterGoal > 0 ? Math.min(1, Math.max(0, waterMl / waterGoal)) * 8 : 0;
  const stepsScore = stepsGoal > 0 ? Math.min(1, Math.max(0, steps / stepsGoal)) * 7 : 0;
  const vitalityPts = Math.round(waterScore + stepsScore);

  const total = Math.min(100, caloriePts + proteinPts + consistencyPts + vitalityPts);
  const tier =
    total >= 85 ? 'Optimal' : total >= 65 ? 'Strong' : total >= 40 ? 'Building' : 'Starting';

  return { total, caloriePts, proteinPts, consistencyPts, vitalityPts, tier };
}

interface HealthPointsCardProps {
  t?: number;
  eatenCals?: number;
  goalCals?: number;
  protein?: number;
  proteinGoal?: number;
  mealCount?: number;
  waterMl?: number;
  waterGoal?: number;
  steps?: number;
  stepsGoal?: number;
}

export default function HealthPointsCard({
  t = 1.4,
  eatenCals = 0,
  goalCals = 2000,
  protein = 0,
  proteinGoal = 150,
  mealCount = 0,
  waterMl = 0,
  waterGoal = 2500,
  steps = 0,
  stepsGoal = 8000,
}: HealthPointsCardProps) {
  const safeT = Math.max(0, t - 0.14);
  const progress = clamp01(spring(safeT, 'settle', 0, 1));
  const opacity = clamp01(spring(safeT, 'soft', 0, 1));
  const translateY = spring(safeT, 'settle', 14, 0);

  const hp = computeHealthPoints({
    eatenCals,
    goalCals,
    protein,
    proteinGoal,
    mealCount,
    waterMl,
    waterGoal,
    steps,
    stepsGoal,
  });

  const animatedTotal = Math.round(hp.total * progress);
  const animatedFillPct = Math.min(100, hp.total * progress);

  const pillars = [
    { label: 'Calories', pts: Math.round(hp.caloriePts * progress), max: 35 },
    { label: 'Protein', pts: Math.round(hp.proteinPts * progress), max: 30 },
    { label: 'Meals', pts: Math.round(hp.consistencyPts * progress), max: 20 },
    { label: 'Hydration & Steps', pts: Math.round(hp.vitalityPts * progress), max: 15 },
  ];

  return (
    <View
      style={[
        styles.card,
        {
          opacity,
          transform: [{ translateY }],
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.kicker}>DAILY SCORE</Text>
          <Text style={styles.title}>Health Points</Text>
        </View>
        <View style={styles.scoreWrap}>
          <Text style={[styles.scoreValue, font.tabular]}>
            {animatedTotal}
            <Text style={styles.scoreMax}> / 100</Text>
          </Text>
          <View style={styles.tierPill}>
            <Text style={styles.tierText}>{hp.tier}</Text>
          </View>
        </View>
      </View>

      <View style={styles.trackOuter}>
        <View style={[styles.trackFill, { width: `${animatedFillPct}%` }]} />
      </View>

      <View style={styles.pillarsGrid}>
        {pillars.map((p) => (
          <View key={p.label} style={styles.pillarTile}>
            <Text style={styles.pillarLabel}>{p.label}</Text>
            <Text style={[styles.pillarPts, font.tabular]}>
              {p.pts}
              <Text style={styles.pillarMax}>/{p.max}</Text>
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: appColors.surface,
    borderRadius: CARD_OUTER_R,
    padding: CARD_PAD,
    borderWidth: 1,
    borderColor: appColors.border,
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  kicker: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: appColors.textTertiary,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: appColors.textPrimary,
    marginTop: 1,
  },
  scoreWrap: {
    alignItems: 'flex-end',
    gap: 4,
  },
  scoreValue: {
    fontSize: 22,
    fontWeight: '800',
    color: appColors.primary,
  },
  scoreMax: {
    fontSize: 12,
    fontWeight: '600',
    color: appColors.textSecondary,
  },
  tierPill: {
    backgroundColor: appColors.primaryLight,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: appColors.primaryBorder,
  },
  tierText: {
    fontSize: 10,
    fontWeight: '700',
    color: appColors.primary,
  },
  trackOuter: {
    height: 10,
    borderRadius: TRACK_OUTER_R,
    padding: TRACK_PAD,
    backgroundColor: appColors.surfaceElevated,
    borderWidth: 1,
    borderColor: appColors.border,
    marginBottom: 10,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: TRACK_INNER_R,
    backgroundColor: appColors.primary,
  },
  pillarsGrid: {
    flexDirection: 'row',
    gap: 6,
  },
  pillarTile: {
    flex: 1,
    backgroundColor: appColors.surfaceElevated,
    borderRadius: INNER_TILE_R,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: appColors.border,
  },
  pillarLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: appColors.textSecondary,
    marginBottom: 2,
  },
  pillarPts: {
    fontSize: 13,
    fontWeight: '700',
    color: appColors.textPrimary,
  },
  pillarMax: {
    fontSize: 10,
    fontWeight: '500',
    color: appColors.textTertiary,
  },
});
