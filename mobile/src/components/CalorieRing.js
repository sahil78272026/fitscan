import React from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { colors, radius as themeRadius, shadows, typography } from '../theme';

/**
 * Resolves dynamic target color and status tokens according to Warm Botanical Linen spec.
 * - In Progress (< 90%): #4A7C3D (Soft Botanical Green / Vibrant Sage)
 * - On Target / Goal Achieved (90% - 105%): #2E6B34 (Deep Rich Botanical Green)
 * - Exceeded / Over Budget (> 105%): #D95D4E (Terracotta Coral / Warm Warning)
 */
export function getCalorieTargetStatus(consumed, goal) {
  const goalCals = Number(goal) > 0 ? Number(goal) : 2000;
  const consumedCals = Math.max(0, Number(consumed) || 0);
  const ratio = consumedCals / goalCals;
  const percent = Math.round(ratio * 100);
  const remaining = Math.max(0, goalCals - consumedCals);
  const surplus = consumedCals > goalCals ? consumedCals - goalCals : 0;

  if (ratio < 0.90) {
    return {
      status: 'in_progress',
      color: '#4A7C3D', // Soft botanical green
      trackColor: colors.primaryLight || '#EDF4E8',
      pillBg: colors.primaryLight || '#EDF4E8',
      pillBorder: 'rgba(74, 124, 61, 0.25)',
      pillText: '#4A7C3D',
      shadowColor: '#4A7C3D',
      badgeVariant: 'primary',
      badgeLabel: `${percent}% Goal`,
      statusText: `${remaining.toLocaleString()} kcal left`,
      ratio,
      percent,
      surplus,
      remaining,
      consumedCals,
      goalCals,
    };
  } else if (ratio <= 1.05) {
    return {
      status: 'on_target',
      color: '#2E6B34', // Deep rich botanical green
      trackColor: colors.primaryLight || '#EDF4E8',
      pillBg: colors.primaryLight || '#EDF4E8',
      pillBorder: 'rgba(46, 107, 52, 0.30)',
      pillText: '#2E6B34',
      shadowColor: '#2E6B34',
      badgeVariant: 'primary',
      badgeLabel: percent === 100 ? 'Goal Achieved' : `${percent}% Goal`,
      statusText: surplus > 0 ? `+${surplus.toLocaleString()} kcal (On Target)` : `${remaining.toLocaleString()} kcal left (On Target)`,
      ratio,
      percent,
      surplus,
      remaining,
      consumedCals,
      goalCals,
    };
  } else {
    return {
      status: 'exceeded',
      color: '#D95D4E', // Terracotta coral
      trackColor: colors.primaryLight || '#EDF4E8',
      pillBg: colors.dangerSubtle || '#FCEBE8',
      pillBorder: 'rgba(217, 93, 78, 0.35)',
      pillText: '#D95D4E',
      shadowColor: '#D95D4E',
      badgeVariant: 'danger',
      badgeLabel: `+${surplus.toLocaleString()} Over`,
      statusText: `+${surplus.toLocaleString()} kcal surplus`,
      ratio,
      percent,
      surplus,
      remaining,
      consumedCals,
      goalCals,
    };
  }
}

export default function CalorieRing({
  consumed = 0,
  goal = 2000,
  size = 156,
  strokeWidth = 9,
  onPress,
  accessibilityLabel,
  centerLabel = 'KCAL CONSUMED',
  statusLabel = null,
  hideStatusPill = false,
}) {
  const target = getCalorieTargetStatus(consumed, goal);
  const ringRadius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * ringRadius;
  // Progress clamped to 1.0 for the circle arc stroke, but color reflects true target status
  const progressRatio = Math.min(target.ratio, 1);
  const strokeDashoffset = circumference * (1 - progressRatio);
  const resolvedStatusText = statusLabel || target.statusText;

  const content = (
    <View style={[styles.casing, { width: size, height: size, borderRadius: size / 2, shadowColor: target.shadowColor }]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        {/* Track Circle */}
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={ringRadius}
          stroke={target.trackColor}
          strokeWidth={strokeWidth}
          fill="none"
        />
        {/* Progress Arc */}
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={ringRadius}
          stroke={target.color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      {/* Inner Ceramic Well */}
      <View style={[styles.innerWell, { width: size - strokeWidth * 3.5, height: size - strokeWidth * 3.5, borderRadius: (size - strokeWidth * 3.5) / 2 }]}>
        <Text style={styles.valueText}>{Math.round(target.consumedCals).toLocaleString()}</Text>
        <Text style={styles.subText}>{centerLabel}</Text>
        {!hideStatusPill && (
          <View style={[styles.statusPill, { backgroundColor: target.pillBg, borderColor: target.pillBorder }]}>
            <Text style={[styles.statusPillText, { color: target.pillText }]}>
              {resolvedStatusText}
            </Text>
          </View>
        )}
      </View>
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity
        style={styles.container}
        onPress={onPress}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || `Calorie progress: ${Math.round(target.consumedCals)} of ${Math.round(target.goalCals)} kcal eaten.`}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return (
    <View
      style={styles.container}
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel}
    >
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 12,
  },
  casing: {
    backgroundColor: colors.surface || '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.border || '#E8E2D8',
    elevation: 3,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
  innerWell: {
    backgroundColor: colors.surface || '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  valueText: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.textPrimary || '#1A241A',
    letterSpacing: -0.5,
  },
  subText: {
    fontSize: typography.minFontSize,
    color: colors.textSecondary || '#667766',
    marginTop: 2,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  statusPill: {
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  statusPillText: {
    fontSize: typography.minFontSize,
    fontWeight: '700',
  },
});
