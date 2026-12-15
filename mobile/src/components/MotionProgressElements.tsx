import React, { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import {
  radii,
  innerRadius,
  spacing,
  font,
} from '../theme/tokens';
import { colors as appColors } from '../theme/colors';
import { spring, clamp01 } from '../motion/spring';
import { RecedeExit } from '../motion/RecedeExit';

// Warm Botanical Linen surfaces + single forest-green accent,
// preserving the stepped-surface & single-accent motion-ui structure.
const colors = {
  bg: appColors.background,          // #FAF7F2
  surface: appColors.surface,        // #FFFFFF
  raised: appColors.surfaceElevated, // #F4EFEA
  raised2: appColors.surfaceActive,  // #EAE3D9
  border: appColors.border,          // #E8E2D8
  text: appColors.textPrimary,       // #1A241A
  text2: appColors.textSecondary,    // #667766
  text3: appColors.textTertiary,     // #8E9E8E
  accent: appColors.primary,         // #2E6B34 (single accent)
  accentText: appColors.textOnPrimary, // #FFFFFF
};

// ============================================================================
// Pure Deterministic Scene Math — renderAt(t)
// No accumulated state, no Date.now() in animation logic.
// ============================================================================

export interface ProgressMotionFrame {
  t: number;
  heroOpacity: number;
  heroTranslateY: number;
  weightCountProgress: number;
  entryOpacity: number;
  entryTranslateY: number;
  historyOpacity: number;
  historyTranslateY: number;
}

export function computeProgressFrame(t: number): ProgressMotionFrame {
  const safeT = Math.max(0, t);

  const heroOpacity = clamp01(spring(safeT, 'soft', 0, 1));
  const heroTranslateY = spring(safeT, 'settle', 14, 0);
  const weightCountProgress = clamp01(spring(Math.max(0, safeT - 0.08), 'settle', 0, 1));

  const entryT = Math.max(0, safeT - 0.14);
  const entryOpacity = clamp01(spring(entryT, 'soft', 0, 1));
  const entryTranslateY = spring(entryT, 'settle', 14, 0);

  const historyT = Math.max(0, safeT - 0.22);
  const historyOpacity = clamp01(spring(historyT, 'soft', 0, 1));
  const historyTranslateY = spring(historyT, 'settle', 14, 0);

  return {
    t: safeT,
    heroOpacity,
    heroTranslateY,
    weightCountProgress,
    entryOpacity,
    entryTranslateY,
    historyOpacity,
    historyTranslateY,
  };
}

export function useProgressMotionScene(durationSeconds = 1.2): ProgressMotionFrame {
  const [t, setT] = useState(0);
  const stepRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const dt = 1 / 60;
    let current = 0;

    const renderAt = (targetT: number) => {
      const clamped = Math.max(0, targetT);
      setT(clamped);
      return computeProgressFrame(clamped);
    };

    const g = globalThis as unknown as {
      d3Motion?: { renderAt: (targetT: number) => ProgressMotionFrame };
    };
    g.d3Motion = { renderAt };

    if (typeof window !== 'undefined') {
      (window as unknown as { d3Motion?: { renderAt: (targetT: number) => ProgressMotionFrame } }).d3Motion = {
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

  return computeProgressFrame(t);
}

// ============================================================================
// Concentric Geometry Math (innerRadius = outerRadius - padding)
// ============================================================================
const CARD_OUTER_R = radii.xl; // 24
const CARD_PAD = spacing.md; // 12
// inner = 24 - 12 = 12
const CARD_INNER_R = innerRadius(CARD_OUTER_R, CARD_PAD);

// ============================================================================
// 1. Redesigned Weight Hero & Metrics Card
// ============================================================================
interface MotionProgressHeroCardProps {
  currentWeight: number;
  startWeight: number | null;
  netChange: number | null | undefined;
  goalType: string;
  frame: ProgressMotionFrame;
}

export function MotionProgressHeroCard({
  currentWeight,
  startWeight,
  netChange,
  goalType,
  frame,
}: MotionProgressHeroCardProps) {
  const numericWeight = Number(currentWeight) || 0;
  const animatedWeight = (numericWeight * frame.weightCountProgress).toFixed(1);

  const netLabel =
    netChange !== null && netChange !== undefined
      ? `${netChange > 0 ? '+' : ''}${netChange} kg`
      : '--';

  return (
    <View
      style={[
        styles.card,
        {
          opacity: frame.heroOpacity,
          transform: [{ translateY: frame.heroTranslateY }],
        },
      ]}
    >
      <View style={styles.heroTopRow}>
        <Text style={styles.heroLabel}>CURRENT WEIGHT</Text>
        <View style={styles.goalPill}>
          <Text style={styles.goalPillText}>
            {(goalType || 'fat_loss').replace('_', ' ').toUpperCase()}
          </Text>
        </View>
      </View>

      <View style={styles.weightDisplayRow}>
        <Text style={[styles.weightVal, font.tabular]}>{animatedWeight}</Text>
        <Text style={styles.weightUnit}>kg</Text>
      </View>

      <Text style={styles.heroSubtext}>Target pace ~0.4 kg / week</Text>

      {/* Concentric 3-tile metrics row: outer 24, pad 12 => inner 12 */}
      <View style={styles.statsGrid}>
        <View style={styles.statTile}>
          <Text style={styles.statLabel}>Start</Text>
          <Text style={[styles.statVal, font.tabular]}>
            {startWeight ? `${startWeight} kg` : '--'}
          </Text>
        </View>

        <View style={styles.statTile}>
          <Text style={styles.statLabel}>Current</Text>
          <Text style={[styles.statVal, font.tabular]}>
            {currentWeight ? `${currentWeight} kg` : '--'}
          </Text>
        </View>

        <View style={styles.statTile}>
          <Text style={styles.statLabel}>Net Change</Text>
          <Text style={[styles.statVal, styles.statAccentVal, font.tabular]}>
            {netLabel}
          </Text>
        </View>
      </View>
    </View>
  );
}

// ============================================================================
// 2. Redesigned Log Weight Entry Card
// ============================================================================
interface MotionWeightEntryCardProps {
  weightInput: string;
  onChangeWeight: (val: string) => void;
  weightError: string;
  submitting: boolean;
  onSave: () => void;
  frame: ProgressMotionFrame;
}

export function MotionWeightEntryCard({
  weightInput,
  onChangeWeight,
  weightError,
  submitting,
  onSave,
  frame,
}: MotionWeightEntryCardProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View
      style={[
        styles.card,
        {
          opacity: frame.entryOpacity,
          transform: [{ translateY: frame.entryTranslateY }],
        },
      ]}
    >
      <Text style={styles.cardSectionTitle}>Log Weight Entry</Text>
      <View style={styles.entryRow}>
        <TextInput
          style={[
            styles.entryInput,
            font.tabular,
            focused && styles.entryInputFocused,
          ]}
          placeholder="Enter weight in kg (e.g. 74.5)"
          placeholderTextColor={colors.text3}
          keyboardType="decimal-pad"
          value={weightInput}
          onChangeText={onChangeWeight}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          returnKeyType="done"
          onSubmitEditing={onSave}
        />
        <TouchableOpacity
          style={[styles.saveBtn, submitting && styles.btnDisabled]}
          onPress={onSave}
          disabled={submitting}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Save weight entry"
        >
          {submitting ? (
            <ActivityIndicator size="small" color={colors.accentText} />
          ) : (
            <Text style={styles.saveBtnText}>Save</Text>
          )}
        </TouchableOpacity>
      </View>
      {weightError ? (
        <Text style={styles.errorText}>{weightError}</Text>
      ) : null}
    </View>
  );
}

// ============================================================================
// 3. Redesigned Weight History Card
// ============================================================================
interface WeightLogItem {
  id: string | number;
  logged_date: string;
  weight_kg: number;
}

interface MotionWeightHistoryCardProps {
  logs: WeightLogItem[];
  timeframe: number;
  deletingIds?: (string | number)[];
  onDelete: (id: string | number) => void;
  frame: ProgressMotionFrame;
}

export function MotionWeightHistoryCard({
  logs,
  timeframe,
  deletingIds = [],
  onDelete,
  frame,
}: MotionWeightHistoryCardProps) {
  const reversed = logs.slice().reverse();

  return (
    <View
      style={[
        styles.card,
        {
          opacity: frame.historyOpacity,
          transform: [{ translateY: frame.historyTranslateY }],
        },
      ]}
    >
      <View style={styles.historyHeader}>
        <Text style={styles.cardSectionTitle}>History (Past {timeframe} Days)</Text>
        <View style={styles.countBadge}>
          <Text style={[styles.countBadgeText, font.tabular]}>
            {logs.length} {logs.length === 1 ? 'entry' : 'entries'}
          </Text>
        </View>
      </View>

      {reversed.length === 0 ? (
        <Text style={styles.emptyText}>
          No weight entries logged for this timeframe.
        </Text>
      ) : (
        <View style={styles.historyList}>
          {reversed.map((item) => (
            <RecedeExit key={item.id} exiting={deletingIds.includes(item.id)}>
              <View style={styles.historyRow}>
                <Text style={[styles.historyDate, font.tabular]}>
                  {item.logged_date}
                </Text>
                <View style={styles.historyRight}>
                  <Text style={[styles.historyVal, font.tabular]}>
                    {item.weight_kg} kg
                  </Text>
                  <TouchableOpacity
                    style={styles.deleteBtn}
                    onPress={() => onDelete(item.id)}
                    activeOpacity={0.75}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete weight entry ${item.weight_kg} kg on ${item.logged_date}`}
                  >
                    <Text style={styles.deleteBtnText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </RecedeExit>
          ))}
        </View>
      )}
    </View>
  );
}

// ============================================================================
// Styles — Stepped Warm Linen Surfaces + Single Forest Accent, Zero Shadows
// ============================================================================
const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_OUTER_R, // 24
    padding: CARD_PAD, // 12
    marginBottom: spacing.lg, // 16
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  heroLabel: {
    color: colors.text2,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  goalPill: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  goalPillText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  weightDisplayRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    paddingHorizontal: spacing.xs,
  },
  weightVal: {
    fontSize: 42,
    fontWeight: '800',
    color: colors.accent,
    letterSpacing: -1,
  },
  weightUnit: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text2,
  },
  heroSubtext: {
    fontSize: 12,
    color: colors.text2,
    marginTop: 2,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  statTile: {
    flex: 1,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    padding: spacing.sm,
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.text2,
    marginBottom: 2,
  },
  statVal: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  statAccentVal: {
    color: colors.accent,
  },

  // Entry card
  cardSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  entryRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  entryInput: {
    flex: 1,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    fontSize: 14,
  },
  entryInputFocused: {
    borderColor: colors.accent,
  },
  saveBtn: {
    backgroundColor: colors.accent,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: 20,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 78,
  },
  saveBtnText: {
    color: colors.accentText,
    fontSize: 14,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  errorText: {
    color: appColors.dangerText,
    fontSize: 12,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xs,
  },

  // History card
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  countBadge: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  countBadgeText: {
    color: colors.text2,
    fontSize: 11,
    fontWeight: '600',
  },
  emptyText: {
    color: colors.text2,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: spacing.md,
  },
  historyList: {
    gap: spacing.sm,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  historyDate: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.text2,
  },
  historyRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  historyVal: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  deleteBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  deleteBtnText: {
    color: colors.text2,
    fontSize: 12,
    fontWeight: '600',
  },
});
