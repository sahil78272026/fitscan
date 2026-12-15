import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, TouchableOpacity } from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import { colors } from '../theme';
import { radii, innerRadius, spacing, font } from '../theme/tokens';
import { spring, clamp01 } from '../motion/spring';

const CARD_OUTER_R = radii.xl; // 24
const CARD_PAD = spacing.md; // 12
// inner = 24 - 12 = 12
const CARD_INNER_R = innerRadius(CARD_OUTER_R, CARD_PAD);

function extractDayNumber(dateStr, fallbackIdx) {
  if (!dateStr) return String(fallbackIdx + 1);
  const str = String(dateStr).trim();
  const match = str.match(/(\d{1,2})$/);
  if (match) return String(parseInt(match[1], 10));
  return str.slice(0, 2);
}

function getStatusMeta(status) {
  switch (status) {
    case 'on_target':
      return {
        label: 'On Target',
        ratio: 1,
        ringColor: colors.primary || '#2E6B34',
        coreBg: colors.primary || '#2E6B34',
        textColor: '#FFFFFF',
        haloOpacity: 0.32,
      };
    case 'close':
      return {
        label: 'Close to Target',
        ratio: 0.72,
        ringColor: colors.primary || '#2E6B34',
        coreBg: colors.primaryLight || '#EDF4E8',
        textColor: colors.primary || '#2E6B34',
        haloOpacity: 0.16,
      };
    case 'off_target':
      return {
        label: 'Off Target',
        ratio: 0.35,
        ringColor: colors.textTertiary || '#8E9E8E',
        coreBg: colors.surfaceElevated || '#F4EFEA',
        textColor: colors.textSecondary || '#667766',
        haloOpacity: 0.08,
      };
    default:
      return {
        label: 'Not Logged',
        ratio: 0,
        ringColor: colors.surfaceActive || '#EAE3D9',
        coreBg: colors.background || '#FAF7F2',
        textColor: colors.textTertiary || '#8E9E8E',
        haloOpacity: 0,
      };
  }
}

export function computeAdherenceFrame(t) {
  const safeT = Math.max(0, t);
  const dayProgress = Array.from({ length: 7 }, (_, i) =>
    clamp01(spring(Math.max(0, safeT - i * 0.05), 'settle', 0, 1))
  );
  // Subtle deterministic halo breathe driven by soft spring settle
  const haloEnvelope = clamp01(spring(safeT, 'soft', 0, 1));
  const haloPulse = 0.78 + 0.22 * Math.sin(safeT * Math.PI * 1.4);
  return {
    t: safeT,
    dayProgress,
    haloFactor: haloEnvelope * haloPulse,
  };
}

function FlameIcon({ size = 20, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2C10.5 4.5 8 7 8 11a4 4 0 008 0c0-2-1-3.5-2-4.5.5 2.5-1 3.5-2 3.5s-1.5-1-1-2.5c.5-1.5 1-3.5-1-5.5z"
        fill={color}
      />
      <Path
        d="M12 22c-4.4 0-8-3.6-8-8 0-4.1 3.1-7.4 7-7.9-.6 1-.9 2.4-.9 3.9 0 2.2 1.8 4 4 4 .5 0 1-.1 1.5-.3 1.5 2.5 1.1 5.9-1.1 7.2A7.95 7.95 0 0112 22z"
        fill={color}
        opacity={0.8}
      />
    </Svg>
  );
}

function ZapIcon({ size = 18, color = colors.fat || '#DFA035' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
    </Svg>
  );
}

function TargetIcon({ size = 18, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="12" cy="12" r="10" />
      <Circle cx="12" cy="12" r="6" />
      <Circle cx="12" cy="12" r="2" />
    </Svg>
  );
}

function CheckIcon({ size = 13, color = '#FFFFFF' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M20 6L9 17l-5-5" />
    </Svg>
  );
}

function TrophyIcon({ size = 18, color = colors.fat || '#DFA035' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M6 9H4.5a2.5 2.5 0 010-5H6" />
      <Path d="M18 9h1.5a2.5 2.5 0 000-5H18" />
      <Path d="M4 22h16" />
      <Path d="M10 14.66V17c0 .55-.45 1-1 1H8v4h8v-4h-1c-.55 0-1-.45-1-1v-2.34" />
      <Path d="M6 4h12v5c0 3.31-2.69 6-6 6s-6-2.69-6-6V4z" />
    </Svg>
  );
}

function renderBadgeIcon(badge) {
  const color = badge.unlocked ? (colors.primary || '#2E6B34') : (colors.textMuted || '#8E9E8E');
  if (badge.id === 'streak_3' || (typeof badge.icon === 'string' && badge.icon.includes('\uD83D\uDD25'))) {
    return <FlameIcon size={18} color={color} />;
  }
  if (badge.id === 'streak_7' || (typeof badge.icon === 'string' && badge.icon.includes('\u26A1'))) {
    return <ZapIcon size={18} color={color} />;
  }
  if (badge.id === 'macro_master' || (typeof badge.icon === 'string' && badge.icon.includes('\uD83C\uDFAF'))) {
    return <TargetIcon size={18} color={badge.unlocked ? (colors.primary || '#2E6B34') : (colors.textMuted || '#8E9E8E')} />;
  }
  return <TrophyIcon size={18} color={color} />;
}

export default function AdherenceCard({ stats }) {
  const {
    current_streak = 0,
    weekly_adherence_score = 0,
    seven_day_grid = [
      { day_name: 'Mon', status: 'no_log', date: '1' },
      { day_name: 'Tue', status: 'no_log', date: '2' },
      { day_name: 'Wed', status: 'no_log', date: '3' },
      { day_name: 'Thu', status: 'no_log', date: '4' },
      { day_name: 'Fri', status: 'no_log', date: '5' },
      { day_name: 'Sat', status: 'no_log', date: '6' },
      { day_name: 'Sun', status: 'no_log', date: '7' },
    ],
    badges = [],
  } = stats || {};

  const [t, setT] = useState(0);
  const [selectedIdx, setSelectedIdx] = useState(Math.max(0, seven_day_grid.length - 1));
  const [tapT, setTapT] = useState(1);
  const stepRef = useRef(null);

  useEffect(() => {
    const dt = 1 / 60;
    let current = 0;

    const renderAt = (targetT) => {
      const clamped = Math.max(0, targetT);
      setT(clamped);
      return computeAdherenceFrame(clamped);
    };

    const g = globalThis;
    if (!g.d3Motion) {
      g.d3Motion = { renderAt };
    }
    if (typeof window !== 'undefined' && !window.d3Motion) {
      window.d3Motion = { renderAt };
    }

    stepRef.current = setInterval(() => {
      current = Math.min(1.6, current + dt);
      setT(current);
      if (current >= 1.6 && stepRef.current) {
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
  }, [stats]);

  const handleSelectDay = (idx) => {
    setSelectedIdx(idx);
    setTapT(0);
    let cur = 0;
    const id = setInterval(() => {
      cur = Math.min(1, cur + 1 / 20);
      setTapT(cur);
      if (cur >= 1) clearInterval(id);
    }, 1000 / 60);
  };

  const frame = computeAdherenceFrame(t);
  const tapScale = spring(tapT, 'settle', 0.88, 1);
  const selectedDay = seven_day_grid[selectedIdx] || seven_day_grid[0];
  const selectedMeta = getStatusMeta(selectedDay?.status);
  const selectedDayNum = extractDayNumber(selectedDay?.date, selectedIdx);

  return (
    <View style={styles.card}>
      {/* Top Row: Streak & Adherence Score */}
      <View style={styles.topRow}>
        {/* Streak Pill */}
        <View style={styles.streakBadge}>
          <FlameIcon size={20} color={colors.primary || '#2E6B34'} />
          <View>
            <Text style={[styles.streakNumber, font.tabular]}>{current_streak} Day Streak</Text>
            <Text style={styles.streakSub}>Keep logging daily</Text>
          </View>
        </View>

        {/* Adherence Score Box */}
        <View style={styles.scoreBox}>
          <Text style={[styles.scoreVal, font.tabular]}>{Math.round(weekly_adherence_score)}%</Text>
          <Text style={styles.scoreLbl}>7-Day Adherence</Text>
        </View>
      </View>

      {/* 7-Day Dynamic Performance Circles with Date Inside */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>7-Day Consistency</Text>
        <View style={styles.gridRow}>
          {seven_day_grid.map((d, idx) => {
            const meta = getStatusMeta(d.status);
            const dayNum = extractDayNumber(d.date, idx);
            const isSelected = idx === selectedIdx;
            const ringSize = 38;
            const strokeW = 2.5;
            const r = (ringSize - strokeW * 2) / 2;
            const circ = 2 * Math.PI * r;
            const progress = meta.ratio * (frame.dayProgress[idx] ?? 1);
            const dashOffset = circ * (1 - progress);
            const haloOp = meta.haloOpacity * frame.haloFactor;

            return (
              <TouchableOpacity
                key={d.date || idx}
                style={styles.dayCol}
                onPress={() => handleSelectDay(idx)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`${d.day_name} ${dayNum}: ${meta.label}`}
              >
                <Text style={[styles.dayName, isSelected && styles.dayNameSelected]}>
                  {d.day_name}
                </Text>

                <View
                  style={[
                    styles.dayRingOuter,
                    isSelected && { transform: [{ scale: tapScale }] },
                  ]}
                >
                  {/* Concentric Luminous Halo + Performance Arc */}
                  <Svg width={ringSize} height={ringSize} style={StyleSheet.absoluteFill}>
                    {haloOp > 0 && (
                      <Circle
                        cx={ringSize / 2}
                        cy={ringSize / 2}
                        r={r + 2}
                        stroke={meta.ringColor}
                        strokeWidth={1.5}
                        strokeOpacity={haloOp}
                        fill="none"
                      />
                    )}
                    <Circle
                      cx={ringSize / 2}
                      cy={ringSize / 2}
                      r={r}
                      stroke={colors.surfaceActive || '#EAE3D9'}
                      strokeWidth={strokeW}
                      fill="none"
                    />
                    {progress > 0 && (
                      <Circle
                        cx={ringSize / 2}
                        cy={ringSize / 2}
                        r={r}
                        stroke={meta.ringColor}
                        strokeWidth={strokeW}
                        strokeDasharray={circ}
                        strokeDashoffset={dashOffset}
                        strokeLinecap="round"
                        fill="none"
                        transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
                      />
                    )}
                  </Svg>

                  {/* Concentric Inner Date Circle: outer 38, pad 4 => inner 30 */}
                  <View
                    style={[
                      styles.dayCore,
                      { backgroundColor: meta.coreBg },
                      isSelected && styles.dayCoreSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayDateText,
                        font.tabular,
                        { color: meta.textColor },
                      ]}
                    >
                      {dayNum}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Interactive Day Performance Pill */}
        <View style={styles.selectedDayPill}>
          <View style={[styles.selectedDot, { backgroundColor: selectedMeta.ringColor }]} />
          <Text style={[styles.selectedDayText, font.tabular]}>
            {selectedDay?.day_name} {selectedDayNum} • {selectedMeta.label}
          </Text>
        </View>
      </View>

      {/* Badges & Achievements */}
      {badges.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Badges & Achievements</Text>
          <View style={styles.badgesGrid}>
            {badges.map((b) => (
              <View
                key={b.id}
                style={[styles.badgeCard, b.unlocked ? styles.badgeUnlocked : styles.badgeLocked]}
              >
                <View style={styles.badgeIconBox}>{renderBadgeIcon(b)}</View>
                <View style={styles.badgeInfo}>
                  <Text
                    style={[styles.badgeTitle, !b.unlocked && styles.textMuted]}
                    numberOfLines={2}
                    maxFontSizeMultiplier={1.2}
                  >
                    {b.title}
                  </Text>
                  <Text style={styles.badgeDesc} numberOfLines={1}>
                    {b.unlocked ? 'Unlocked' : 'Locked'}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: CARD_OUTER_R, // 24
    padding: CARD_PAD, // 12
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  streakBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  fireIcon: {
    fontSize: 24,
  },
  streakNumber: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.primary || '#2E6B34',
  },
  streakSub: {
    fontSize: 10,
    color: colors.textSecondary || '#667766',
  },
  scoreBox: {
    alignItems: 'flex-end',
  },
  scoreVal: {
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.primary || '#2E6B34',
  },
  scoreLbl: {
    fontSize: 11,
    color: colors.textSecondary || '#667766',
  },
  section: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border || '#E8E2D8',
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 10,
  },
  gridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dayCol: {
    alignItems: 'center',
    gap: 6,
  },
  dayName: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary || '#667766',
  },
  dayNameSelected: {
    color: colors.primary || '#2E6B34',
    fontWeight: '700',
  },
  dayRingOuter: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCore: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dayCoreSelected: {
    borderWidth: 1.5,
    borderColor: colors.primary || '#2E6B34',
  },
  dayDateText: {
    fontSize: 12,
    fontWeight: '700',
  },
  selectedDayPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  selectedDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  selectedDayText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary || '#1A241A',
  },
  badgesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  badgeCard: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  badgeUnlocked: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.25)',
  },
  badgeLocked: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderColor: colors.border || '#E8E2D8',
    opacity: 0.65,
  },
  badgeIconBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.surface || '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeIcon: {
    fontSize: 20,
  },
  badgeInfo: {
    flex: 1,
  },
  badgeTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
  },
  badgeDesc: {
    fontSize: 10,
    color: colors.textSecondary || '#667766',
  },
  textMuted: {
    color: colors.textMuted || '#8E9E8E',
  },
});
