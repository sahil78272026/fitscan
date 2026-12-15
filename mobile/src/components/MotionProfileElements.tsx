import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, Image, TouchableOpacity } from 'react-native';
import { radii, innerRadius, spacing, font } from '../theme/tokens';
import { colors as appColors } from '../theme/colors';
import { spring, clamp01 } from '../motion/spring';
import MotionProBadge from './MotionProBadge';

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

export interface ProfileMotionFrame {
  t: number;
  userOpacity: number;
  userTranslateY: number;
  tileAnim: (idx: number) => { opacity: number; translateY: number };
}

export function computeProfileFrame(t: number): ProfileMotionFrame {
  const safeT = Math.max(0, t);
  return {
    t: safeT,
    userOpacity: clamp01(spring(safeT, 'soft', 0, 1)),
    userTranslateY: spring(safeT, 'settle', 14, 0),
    tileAnim: (idx: number) => {
      const mt = Math.max(0, safeT - 0.08 - idx * 0.04);
      return {
        opacity: clamp01(spring(mt, 'soft', 0, 1)),
        translateY: spring(mt, 'settle', 12, 0),
      };
    },
  };
}

export function useProfileMotionScene(durationSeconds = 1.2): ProfileMotionFrame {
  const [t, setT] = useState(0);
  const stepRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const dt = 1 / 60;
    let current = 0;

    const renderAt = (targetT: number) => {
      const clamped = Math.max(0, targetT);
      setT(clamped);
      return computeProfileFrame(clamped);
    };

    const g = globalThis as unknown as {
      d3Motion?: { renderAt: (targetT: number) => ProfileMotionFrame };
    };
    g.d3Motion = { renderAt };

    if (typeof window !== 'undefined') {
      (window as unknown as { d3Motion?: { renderAt: (targetT: number) => ProfileMotionFrame } }).d3Motion = {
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

  return computeProfileFrame(t);
}

interface MotionProfileUserCardProps {
  name: string;
  contact: string;
  avatarUrl?: string | null;
  isPro: boolean;
  isTrialActive: boolean;
  trialLabel: string;
  onPressUpgrade: () => void;
  frame: ProfileMotionFrame;
}

export function MotionProfileUserCard({
  name,
  contact,
  avatarUrl,
  isPro,
  isTrialActive,
  trialLabel,
  onPressUpgrade,
  frame,
}: MotionProfileUserCardProps) {
  const initial = (name || contact || 'U')[0].toUpperCase();

  return (
    <View
      style={[
        styles.userCard,
        {
          opacity: frame.userOpacity,
          transform: [{ translateY: frame.userTranslateY }],
        },
      ]}
    >
      <View style={styles.avatarRing}>
        {avatarUrl ? (
          <Image
            source={{ uri: avatarUrl }}
            style={styles.avatarImage}
            resizeMode="cover"
          />
        ) : (
          <Text style={styles.avatarText}>{initial}</Text>
        )}
      </View>

      <View style={styles.userInfo}>
        <View style={styles.userHeaderRow}>
          <Text style={styles.userName} numberOfLines={1}>
            {name || 'CoreControl User'}
          </Text>
          {isPro && <MotionProBadge />}
        </View>
        <Text style={styles.userContact} numberOfLines={1}>
          {contact || 'Account Active'}
        </Text>

        {!isPro && (
          <View style={styles.subStatusRow}>
            <View style={styles.trialPill}>
              <Text style={styles.trialPillText}>
                {isTrialActive ? trialLabel : 'Trial Expired'}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.upgradeBtn}
              onPress={onPressUpgrade}
              activeOpacity={0.85}
            >
              <Text style={styles.upgradeBtnText}>Upgrade →</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}

interface MetricItem {
  label: string;
  value: string;
  tabular?: boolean;
}

interface MotionProfileMetricsGridProps {
  metrics: MetricItem[];
  frame: ProfileMotionFrame;
}

export function MotionProfileMetricsGrid({
  metrics,
  frame,
}: MotionProfileMetricsGridProps) {
  return (
    <View style={styles.metricsCard}>
      <View style={styles.metricsGrid}>
        {metrics.map((m, idx) => {
          const anim = frame.tileAnim(idx);
          return (
            <View
              key={m.label}
              style={[
                styles.metricTile,
                {
                  opacity: anim.opacity,
                  transform: [{ translateY: anim.translateY }],
                },
              ]}
            >
              <Text style={styles.metricLabel}>{m.label}</Text>
              <Text
                style={[styles.metricValue, m.tabular && font.tabular]}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.2}
              >
                {m.value}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_OUTER_R, // 24
    padding: CARD_PAD, // 12
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  avatarRing: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 3,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  avatarText: {
    color: colors.accent,
    fontSize: 22,
    fontWeight: '800',
  },
  userInfo: {
    flex: 1,
  },
  userHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  userName: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
    flexShrink: 1,
  },
  userContact: {
    fontSize: 12,
    color: colors.text2,
    marginTop: 2,
  },
  subStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  trialPill: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  trialPillText: {
    color: colors.text2,
    fontSize: 11,
    fontWeight: '700',
  },
  upgradeBtn: {
    backgroundColor: colors.accent,
    borderRadius: CARD_INNER_R, // 12
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  upgradeBtnText: {
    color: colors.accentText,
    fontSize: 11,
    fontWeight: '800',
  },

  // Metrics Grid
  metricsCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_OUTER_R, // 24
    padding: CARD_PAD, // 12
    marginBottom: spacing.lg,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  metricTile: {
    width: '48.5%',
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    padding: spacing.md,
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.text2,
    marginBottom: 4,
  },
  metricValue: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
  },
});
