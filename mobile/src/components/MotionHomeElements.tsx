import React, { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import {
  radii,
  innerRadius,
  spacing,
  font,
} from '../theme/tokens';
import { colors as appColors } from '../theme/colors';
import { spring, clamp01 } from '../motion/spring';

// Warm Botanical Linen surfaces + single forest-green accent,
// preserving the exact stepped-surface & single-accent motion-ui structure.
const colors = {
  bg: appColors.background,        // #FAF7F2
  surface: appColors.surface,      // #FFFFFF
  raised: appColors.surfaceElevated, // #F4EFEA
  raised2: appColors.surfaceActive,  // #EAE3D9
  border: appColors.border,        // #E8E2D8
  text: appColors.textPrimary,     // #1A241A
  text2: appColors.textSecondary,  // #667766
  text3: appColors.textTertiary,   // #8E9E8E
  accent: appColors.primary,       // #2E6B34 (single accent)
  accentText: appColors.textOnPrimary, // #FFFFFF
};

// ============================================================================
// Pure Deterministic Scene Math — renderAt(t)
// No accumulated state, no Date.now() in animation logic.
// Calling renderAt(1.2) always produces the exact same frame values.
// ============================================================================

export interface HomeMotionFrame {
  t: number;
  streakOpacity: number;
  streakTranslateY: number;
  heroOpacity: number;
  heroTranslateY: number;
  ringProgress: number;
  caloriesProgress: number;
  proteinProgress: number;
  carbsProgress: number;
  fatProgress: number;
  quickLogOpacity: number;
  quickLogTranslateY: number;
  ringHaloOpacity: number;
  scanGlowOpacity: number;
  scanGlowScale: number;
}

export function computeHomeFrame(t: number): HomeMotionFrame {
  const safeT = Math.max(0, t);

  // Soft fade-ins, Settle springs for entrance & progress fills
  const streakOpacity = clamp01(spring(safeT, 'soft', 0, 1));
  const streakTranslateY = spring(safeT, 'settle', 12, 0);

  const heroT = Math.max(0, safeT - 0.06);
  const heroOpacity = clamp01(spring(heroT, 'soft', 0, 1));
  const heroTranslateY = spring(heroT, 'settle', 16, 0);

  const ringT = Math.max(0, safeT - 0.12);
  const ringProgress = clamp01(spring(ringT, 'settle', 0, 1));
  const caloriesProgress = clamp01(spring(ringT, 'settle', 0, 1));

  const proteinProgress = clamp01(spring(Math.max(0, safeT - 0.18), 'settle', 0, 1));
  const carbsProgress = clamp01(spring(Math.max(0, safeT - 0.24), 'settle', 0, 1));
  const fatProgress = clamp01(spring(Math.max(0, safeT - 0.30), 'settle', 0, 1));

  const quickLogT = Math.max(0, safeT - 0.16);
  const quickLogOpacity = clamp01(spring(quickLogT, 'soft', 0, 1));
  const quickLogTranslateY = spring(quickLogT, 'settle', 16, 0);

  const haloEnvelope = clamp01(spring(ringT, 'soft', 0, 1));
  const ringHaloOpacity = haloEnvelope * (0.16 + 0.14 * Math.sin(safeT * Math.PI * 1.3));
  const scanGlowEnvelope = clamp01(spring(quickLogT, 'soft', 0, 1));
  const scanGlowPulse = 0.5 + 0.5 * Math.sin(safeT * Math.PI * 1.8);
  const scanGlowOpacity = scanGlowEnvelope * (0.22 + 0.38 * scanGlowPulse);
  const scanGlowScale = 1 + scanGlowEnvelope * (0.015 * scanGlowPulse);

  return {
    t: safeT,
    streakOpacity,
    streakTranslateY,
    heroOpacity,
    heroTranslateY,
    ringProgress,
    caloriesProgress,
    proteinProgress,
    carbsProgress,
    fatProgress,
    quickLogOpacity,
    quickLogTranslateY,
    ringHaloOpacity,
    scanGlowOpacity,
    scanGlowScale,
  };
}

/**
 * Deterministic timeline hook that exposes window.d3Motion.renderAt(t)
 * and plays the pure spring curve at 60fps on mount without Date.now() state.
 */
export function useHomeMotionScene(durationSeconds = 1.4): HomeMotionFrame {
  const [t, setT] = useState(0);
  const stepRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const dt = 1 / 60;
    let current = 0;

    const renderAt = (targetT: number) => {
      const clamped = Math.max(0, targetT);
      setT(clamped);
      return computeHomeFrame(clamped);
    };

    const g = globalThis as unknown as {
      d3Motion?: { renderAt: (targetT: number) => HomeMotionFrame };
    };
    g.d3Motion = { renderAt };

    if (typeof window !== 'undefined') {
      (window as unknown as { d3Motion?: { renderAt: (targetT: number) => HomeMotionFrame } }).d3Motion = {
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

  return computeHomeFrame(t);
}

// ============================================================================
// Concentric Geometry Math (innerRadius = outerRadius - padding)
// ============================================================================
const STREAK_OUTER_R = radii.lg; // 20
const STREAK_PAD = spacing.sm; // 8
// inner = 20 - 8 = 12
const STREAK_INNER_R = innerRadius(STREAK_OUTER_R, STREAK_PAD);

const CARD_OUTER_R = radii.xl; // 24
const CARD_PAD = spacing.md; // 12
// inner = 24 - 12 = 12
const CARD_INNER_R = innerRadius(CARD_OUTER_R, CARD_PAD);

const TILE_OUTER_R = CARD_INNER_R; // 12
const TILE_PAD = spacing.sm; // 8
// inner = 12 - 8 = 4
const TILE_INNER_R = innerRadius(TILE_OUTER_R, TILE_PAD);

const PILL_TRACK_OUTER_R = radii.md; // 16
const PILL_TRACK_PAD = spacing.xs; // 4
// inner = 16 - 4 = 12
const PILL_ITEM_INNER_R = innerRadius(PILL_TRACK_OUTER_R, PILL_TRACK_PAD);

// ============================================================================
// Neutral + Single Accent Vector Icons
// ============================================================================
function FlameAccentIcon({ size = 15, color = colors.accent }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M8.5 14.5A2.5 2.5 0 0011 17c1.38 0 2.5-1.12 2.5-2.5 0-1.63-1.07-2.91-1.5-3.5-.43.59-1.5 1.87-1.5 3.5zM12 2c-1.5 3-4.5 5.5-4.5 9.5a6.5 6.5 0 0013 0c0-4-3-6.5-4.5-9.5-1 2-2.5 3-4 0z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ZapAccentIcon({ size = 16, color = colors.accent }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SearchNeutralIcon({ size = 16, color = colors.text3 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="7" stroke={color} strokeWidth="2" />
      <Path d="M21 21l-4.35-4.35" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function CloseNeutralIcon({ size = 12, color = colors.text2 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 6L6 18M6 6l12 12" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

// ============================================================================
// 1. Redesigned Streak & Weekly Adherence Banner
// ============================================================================
interface MotionStreakBannerProps {
  streakDays: number;
  weeklyAdherence: number;
  frame: HomeMotionFrame;
  onPress: () => void;
}

export function MotionStreakBanner({
  streakDays,
  weeklyAdherence,
  frame,
  onPress,
}: MotionStreakBannerProps) {
  const pct = Math.round(weeklyAdherence || 0);
  return (
    <View
      style={{
        opacity: frame.streakOpacity,
        transform: [{ translateY: frame.streakTranslateY }],
      }}
    >
      <TouchableOpacity
        style={styles.streakBanner}
        onPress={onPress}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`Streak banner: ${streakDays} day streak, ${pct}% weekly adherence. Tap to view details.`}
      >
        <View style={styles.streakIconPill}>
          <FlameAccentIcon size={14} color={colors.accent} />
          <Text style={[styles.streakCountText, font.tabular]}>
            {streakDays}d
          </Text>
        </View>

        <Text style={styles.streakTitle} numberOfLines={1}>
          Active Streak
        </Text>

        <View style={styles.streakRight}>
          <View style={styles.streakPctBadge}>
            <Text style={[styles.streakPctText, font.tabular]}>
              {pct}% weekly
            </Text>
          </View>
          <Text style={styles.streakArrow}>→</Text>
        </View>
      </TouchableOpacity>
    </View>
  );
}

// ============================================================================
// 2. Redesigned Daily Calorie Budget & Macro Hero Card
// ============================================================================
interface MotionCalorieHeroCardProps {
  consumedCals: number;
  goalCals: number;
  protein: number;
  proteinGoal: number;
  carbs: number;
  carbsGoal: number;
  fat: number;
  fatGoal: number;
  mealCount: number;
  healthPoints?: number;
  frame: HomeMotionFrame;
  onPressRing: () => void;
  onPressFooter: () => void;
}

export function MotionCalorieHeroCard({
  consumedCals,
  goalCals,
  protein,
  proteinGoal,
  carbs,
  carbsGoal,
  fat,
  fatGoal,
  mealCount,
  healthPoints,
  frame,
  onPressRing,
  onPressFooter,
}: MotionCalorieHeroCardProps) {
  const safeGoal = goalCals > 0 ? goalCals : 2000;
  const safeConsumed = Math.max(0, consumedCals || 0);
  const ratio = Math.min(safeConsumed / safeGoal, 1);
  const animatedConsumed = Math.round(safeConsumed * frame.caloriesProgress);
  const animatedHealthPts =
    typeof healthPoints === 'number'
      ? Math.round(healthPoints * frame.caloriesProgress)
      : null;
  const animatedRatio = ratio * frame.ringProgress;
  const percent = Math.round((safeConsumed / safeGoal) * 100);
  const isOver = safeConsumed > safeGoal;
  const deltaCals = Math.abs(safeGoal - safeConsumed);

  const ringSize = 152;
  const bezelSize = ringSize + 14;
  const strokeWidth = 10;
  const ringRadius = (ringSize - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = circumference * (1 - animatedRatio);

  const [pressT, setPressT] = useState(1);
  const pressAnimRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const animateRingPress = (from: number, to: number) => {
    if (pressAnimRef.current) clearInterval(pressAnimRef.current);
    let cur = 0;
    setPressT(0);
    pressAnimRef.current = setInterval(() => {
      cur = Math.min(1, cur + 1 / 14);
      setPressT(cur);
      if (cur >= 1 && pressAnimRef.current) {
        clearInterval(pressAnimRef.current);
        pressAnimRef.current = null;
      }
    }, 1000 / 60);
    return { from, to };
  };

  const [ringPressed, setRingPressed] = useState(false);
  const ringScale = ringPressed
    ? spring(pressT, 'settle', 1, 0.95)
    : spring(pressT, 'settle', 0.95, 1);

  const macros = [
    {
      key: 'protein',
      label: 'Protein',
      val: protein || 0,
      goal: proteinGoal || 150,
      progress: frame.proteinProgress,
    },
    {
      key: 'carbs',
      label: 'Carbs',
      val: carbs || 0,
      goal: carbsGoal || 200,
      progress: frame.carbsProgress,
    },
    {
      key: 'fat',
      label: 'Fat',
      val: fat || 0,
      goal: fatGoal || 65,
      progress: frame.fatProgress,
    },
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
      {/* Header Row */}
      <View style={styles.heroHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.heroTitle}>Daily Calorie Budget</Text>
          <Text style={[styles.heroSubtitle, font.tabular]}>
            {isOver
              ? `+${deltaCals.toLocaleString()} kcal over ${safeGoal.toLocaleString()} target`
              : `${deltaCals.toLocaleString()} kcal left of ${safeGoal.toLocaleString()} kcal`}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {animatedHealthPts !== null && (
            <View style={[styles.heroStatusPill, { backgroundColor: appColors.primaryLight, borderColor: appColors.primaryBorder }]}>
              <Text style={[styles.heroStatusText, font.tabular]}>
                {animatedHealthPts} pts
              </Text>
            </View>
          )}
          <View style={styles.heroStatusPill}>
            <Text style={[styles.heroStatusText, font.tabular]}>
              {percent}%
            </Text>
          </View>
        </View>
      </View>

      {/* Immersive Clickable Concentric Ring Container */}
      <TouchableOpacity
        style={styles.ringWrap}
        onPress={onPressRing}
        onPressIn={() => {
          setRingPressed(true);
          animateRingPress(1, 0.95);
        }}
        onPressOut={() => {
          setRingPressed(false);
          animateRingPress(0.95, 1);
        }}
        activeOpacity={0.95}
        accessibilityRole="button"
        accessibilityLabel={`Calorie progress: ${safeConsumed} of ${safeGoal} kcal eaten. Tap to view activity details.`}
      >
        <View
          style={[
            styles.ringBezel,
            {
              width: bezelSize,
              height: bezelSize,
              borderRadius: bezelSize / 2,
              transform: [{ scale: ringScale }],
            },
          ]}
        >
          <View style={[styles.ringContainer, { width: ringSize, height: ringSize }]}>
            <Svg width={ringSize} height={ringSize} style={StyleSheet.absoluteFill}>
              {/* Luminous outer pulse ring */}
              <Circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius + 5}
                stroke={colors.accent}
                strokeWidth={1.5}
                strokeOpacity={frame.ringHaloOpacity}
                fill="none"
              />
              <Circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                stroke={colors.raised2}
                strokeWidth={strokeWidth}
                fill="none"
              />
              <Circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                stroke={colors.accent}
                strokeWidth={strokeWidth}
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                fill="none"
                transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
              />
            </Svg>
            <View style={styles.ringCenter}>
              <Text style={[styles.ringValue, font.tabular]}>
                {animatedConsumed.toLocaleString()}
              </Text>
              <Text style={styles.ringUnit}>KCAL EATEN</Text>
              <View style={styles.ringTapCue}>
                <Text style={styles.ringTapCueText}>Details →</Text>
              </View>
            </View>
          </View>
        </View>
      </TouchableOpacity>

      {/* Macro Tiles Row — Concentric inner = 12, bar = 4 */}
      <View style={styles.macroGrid}>
        {macros.map((m) => {
          const pct = Math.round((m.val / m.goal) * 100);
          const barRatio = Math.min(m.val / m.goal, 1) * m.progress;
          return (
            <View key={m.key} style={styles.macroTile}>
              <View style={styles.macroTileTop}>
                <Text style={styles.macroLabel}>{m.label}</Text>
                <Text style={[styles.macroPct, font.tabular]}>{pct}%</Text>
              </View>
              <Text style={[styles.macroVal, font.tabular]}>
                {m.val}g
                <Text style={styles.macroGoal}> / {m.goal}g</Text>
              </Text>
              <View style={styles.macroTrack}>
                <View
                  style={[
                    styles.macroFill,
                    { width: `${Math.round(barRatio * 100)}%` },
                  ]}
                />
              </View>
            </View>
          );
        })}
      </View>

      {/* Footer Strip */}
      <TouchableOpacity
        style={styles.heroFooter}
        onPress={onPressFooter}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="View full nutrition activity breakdown"
      >
        <View style={styles.heroFooterLeft}>
          <View style={styles.heroFooterDot} />
          <Text style={[styles.heroFooterText, font.tabular]}>
            {mealCount} {mealCount === 1 ? 'meal' : 'meals'} logged today • Analytics
          </Text>
        </View>
        <Text style={styles.heroFooterArrow}>→</Text>
      </TouchableOpacity>
    </View>
  );
}

// ============================================================================
// 3. Redesigned Quick Log Meal Card + Typewriter Placeholder + Floating Button
// ============================================================================
const MEAL_TYPES = ['breakfast', 'lunch', 'snack', 'dinner'] as const;

export const MEAL_PLACEHOLDER_PHRASES = [
  '2 eggs, 1 toast with butter',
  'grilled chicken bowl with rice',
  'oats with whey and banana',
  'paneer tikka with 2 rotis',
];

export function useTypewriterPlaceholder(active: boolean) {
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!active) return;
    const currentPhrase = MEAL_PLACEHOLDER_PHRASES[phraseIdx] || '';

    const delay = deleting
      ? 35
      : charCount >= currentPhrase.length
      ? 1400
      : 60;

    const timer = setTimeout(() => {
      if (!deleting) {
        if (charCount < currentPhrase.length) {
          setCharCount((c) => c + 1);
        } else {
          setDeleting(true);
        }
      } else {
        if (charCount > 0) {
          setCharCount((c) => c - 1);
        } else {
          setDeleting(false);
          setPhraseIdx((i) => (i + 1) % MEAL_PLACEHOLDER_PHRASES.length);
        }
      }
    }, delay);

    return () => clearTimeout(timer);
  }, [active, phraseIdx, charCount, deleting]);

  const phrase = MEAL_PLACEHOLDER_PHRASES[phraseIdx] || '';
  const slice = phrase.slice(0, charCount);
  return slice ? `e.g. ${slice}|` : 'e.g. |';
}

interface MotionQuickLogCardProps {
  mealType: string;
  onSelectMealType: (type: string) => void;
  rawInput: string;
  onChangeRawInput: (val: string) => void;
  isInputFocused: boolean;
  onFocusInput: () => void;
  onBlurInput: () => void;
  submitting: boolean;
  onSubmitMeal: () => void;
  onScanPhoto: () => void;
  frame: HomeMotionFrame;
  recentChips?: React.ReactNode;
  inputRef?: React.RefObject<TextInput | null>;
}

export function MotionQuickLogCard({
  mealType,
  onSelectMealType,
  rawInput,
  onChangeRawInput,
  isInputFocused,
  onFocusInput,
  onBlurInput,
  submitting,
  onSubmitMeal,
  onScanPhoto,
  frame,
  recentChips,
  inputRef,
}: MotionQuickLogCardProps) {
  const animatedPlaceholder = useTypewriterPlaceholder(
    rawInput.length === 0 && !isInputFocused
  );
  // Active pill toggle scale via settle spring
  const [toggleT, setToggleT] = useState(1);

  const handlePickType = (t: string) => {
    onSelectMealType(t);
    setToggleT(0);
    let cur = 0;
    const id = setInterval(() => {
      cur = Math.min(1, cur + 1 / 20);
      setToggleT(cur);
      if (cur >= 1) clearInterval(id);
    }, 1000 / 60);
  };

  const activeScale = spring(toggleT, 'settle', 0.94, 1);

  return (
    <View
      style={[
        styles.quickCard,
        {
          opacity: frame.quickLogOpacity,
          transform: [{ translateY: frame.quickLogTranslateY }],
        },
      ]}
    >
      {/* Header */}
      <View style={styles.quickHeader}>
        <View style={styles.quickTitleRow}>
          <ZapAccentIcon size={16} color={colors.accent} />
          <Text style={styles.quickTitle}>Quick Log Meal</Text>
        </View>
        <View style={styles.quickActiveTag}>
          <Text style={styles.quickActiveTagText}>{mealType.toUpperCase()}</Text>
        </View>
      </View>

      {/* Input Box with Typewriter Placeholder */}
      <View
        style={[
          styles.quickInputWrap,
          isInputFocused && styles.quickInputWrapFocused,
        ]}
      >
        <SearchNeutralIcon size={16} color={colors.text3} />
        <TextInput
          ref={inputRef}
          style={styles.quickInput}
          placeholder={animatedPlaceholder}
          placeholderTextColor={colors.text3}
          value={rawInput}
          onChangeText={onChangeRawInput}
          onFocus={onFocusInput}
          onBlur={onBlurInput}
          returnKeyType="done"
          onSubmitEditing={onSubmitMeal}
          blurOnSubmit
        />
        {rawInput.length > 0 && (
          <TouchableOpacity
            style={styles.quickClearBtn}
            onPress={() => onChangeRawInput('')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Clear meal description"
          >
            <CloseNeutralIcon size={12} color={colors.text2} />
          </TouchableOpacity>
        )}
      </View>

      {/* Meal Type Segmented Strip — outer 16, pad 4 => inner 12 */}
      <View style={styles.pillTrack}>
        {MEAL_TYPES.map((t) => {
          const isSelected = mealType === t;
          const label = t.charAt(0).toUpperCase() + t.slice(1);
          return (
            <TouchableOpacity
              key={t}
              style={[
                styles.pillItem,
                isSelected && [
                  styles.pillItemActive,
                  { transform: [{ scale: activeScale }] },
                ],
              ]}
              onPress={() => handlePickType(t)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${label} meal`}
            >
              <Text
                style={[
                  styles.pillText,
                  isSelected && styles.pillTextActive,
                ]}
                numberOfLines={1}
              >
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Recent Meal Suggestions */}
      {recentChips}

      {/* Symmetrical Action Buttons */}
      <View style={styles.quickActionRow}>
        <TouchableOpacity
          style={[styles.primaryBtn, submitting && styles.btnDisabled]}
          onPress={onSubmitMeal}
          disabled={submitting}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Log Meal"
        >
          {submitting ? (
            <ActivityIndicator size="small" color={colors.accentText} />
          ) : (
            <Text style={styles.primaryBtnText}>Log Meal</Text>
          )}
        </TouchableOpacity>

        <View style={styles.scanGlowWrap}>
          <View
            pointerEvents="none"
            style={[
              styles.scanGlowRing,
              {
                opacity: frame.scanGlowOpacity,
                transform: [{ scale: frame.scanGlowScale }],
              },
            ]}
          />
          <TouchableOpacity
            style={[styles.secondaryBtn, styles.scanPhotoBtn, submitting && styles.btnDisabled]}
            onPress={onScanPhoto}
            disabled={submitting}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Scan Photo"
          >
            <Text style={styles.scanPhotoBtnText}>Scan Photo</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

// ============================================================================
// 4. Floating Bottom-Right Log Meal Button (FAB)
// ============================================================================
function PlusAccentIcon({ size = 16, color = colors.accentText }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 5v14M5 12h14"
        stroke={color}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </Svg>
  );
}

interface MotionFloatingLogButtonProps {
  frame: HomeMotionFrame;
  onPress: () => void;
  bottomInset?: number;
}

export function MotionFloatingLogButton({
  frame,
  onPress,
  bottomInset = 0,
}: MotionFloatingLogButtonProps) {
  const [pressed, setPressed] = useState(false);
  const [tapT, setTapT] = useState(1);

  const triggerSpring = () => {
    setTapT(0);
    let cur = 0;
    const id = setInterval(() => {
      cur = Math.min(1, cur + 1 / 14);
      setTapT(cur);
      if (cur >= 1) clearInterval(id);
    }, 1000 / 60);
  };

  const scale = pressed
    ? spring(tapT, 'settle', 1, 0.93)
    : spring(tapT, 'settle', 0.93, 1);

  const safeBottom = Math.max(bottomInset, 12) + 82;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.fabWrap,
        {
          bottom: safeBottom,
          opacity: frame.quickLogOpacity,
          transform: [
            { translateY: frame.quickLogTranslateY },
            { scale },
          ],
        },
      ]}
    >
      <TouchableOpacity
        style={styles.fabBtn}
        onPress={onPress}
        onPressIn={() => {
          setPressed(true);
          triggerSpring();
        }}
        onPressOut={() => {
          setPressed(false);
          triggerSpring();
        }}
        activeOpacity={0.92}
        accessibilityRole="button"
        accessibilityLabel="Log meal"
      >
        <View style={styles.fabIconPill}>
          <PlusAccentIcon size={14} color={colors.accent} />
        </View>
        <Text style={styles.fabText}>Log Meal</Text>
      </TouchableOpacity>
    </View>
  );
}

// ============================================================================
// Styles — Strictly Neutral Surfaces + Single Accent #D9FF3D, Zero Shadows
// ============================================================================
const styles = StyleSheet.create({
  // 1. Streak Banner
  streakBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: STREAK_OUTER_R, // 20
    padding: STREAK_PAD, // 8
    marginBottom: spacing.lg, // 16
    gap: spacing.sm, // 8
  },
  streakIconPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: STREAK_INNER_R, // 20 - 8 = 12
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    gap: 5,
  },
  streakCountText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '800',
  },
  streakTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  streakRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  streakPctBadge: {
    backgroundColor: colors.raised,
    borderRadius: STREAK_INNER_R, // 20 - 8 = 12
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  streakPctText: {
    color: colors.text2,
    fontSize: 11,
    fontWeight: '600',
  },
  streakArrow: {
    color: colors.accent,
    fontSize: 15,
    fontWeight: '700',
    paddingRight: spacing.xs,
  },

  // 2. Calorie & Macro Hero Card
  heroCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_OUTER_R, // 24
    padding: CARD_PAD, // 12
    marginBottom: spacing.lg, // 16
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  heroTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  heroSubtitle: {
    color: colors.text2,
    fontSize: 12,
    marginTop: 3,
  },
  heroStatusPill: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  heroStatusText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '800',
  },
  ringWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: spacing.sm,
  },
  ringBezel: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringValue: {
    color: colors.text,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  ringUnit: {
    color: colors.text3,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 2,
  },
  ringTapCue: {
    marginTop: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm, // 12
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  ringTapCueText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '700',
  },
  macroGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  macroTile: {
    flex: 1,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: TILE_OUTER_R, // 12
    padding: TILE_PAD, // 8
  },
  macroTileTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  macroLabel: {
    color: colors.text2,
    fontSize: 11,
    fontWeight: '600',
  },
  macroPct: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: '700',
  },
  macroVal: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 6,
  },
  macroGoal: {
    color: colors.text3,
    fontSize: 11,
    fontWeight: '500',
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
    borderRadius: TILE_INNER_R, // 4
  },
  heroFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginTop: spacing.sm,
  },
  heroFooterLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  heroFooterDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  heroFooterText: {
    color: colors.text2,
    fontSize: 12,
    fontWeight: '500',
  },
  heroFooterArrow: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: '700',
  },

  // 3. Quick Log Meal Card
  quickCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_OUTER_R, // 24
    padding: CARD_PAD, // 12
    marginBottom: spacing.lg, // 16
    gap: spacing.md,
  },
  quickHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  quickTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  quickSubtitle: {
    color: colors.text2,
    fontSize: 12,
    marginTop: 2,
  },
  quickActiveTag: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  quickActiveTagText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  quickInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  quickInputWrapFocused: {
    borderColor: colors.accent,
  },
  quickInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    paddingVertical: 4,
  },
  quickClearBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.raised2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillTrack: {
    flexDirection: 'row',
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: PILL_TRACK_OUTER_R, // 16
    padding: PILL_TRACK_PAD, // 4
    gap: PILL_TRACK_PAD,
  },
  pillItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    borderRadius: PILL_ITEM_INNER_R, // 16 - 4 = 12
  },
  pillItemActive: {
    backgroundColor: colors.text,
  },
  pillText: {
    color: colors.text2,
    fontSize: 12,
    fontWeight: '600',
  },
  pillTextActive: {
    color: colors.surface,
    fontWeight: '800',
  },
  quickActionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: colors.accent,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: colors.accentText,
    fontSize: 14,
    fontWeight: '800',
  },
  scanGlowWrap: {
    flex: 1,
    position: 'relative',
  },
  scanGlowRing: {
    position: 'absolute',
    top: -3,
    left: -3,
    right: -3,
    bottom: -3,
    borderRadius: CARD_INNER_R + 3, // outer 15 = inner 12 + pad 3
    borderWidth: 1.5,
    borderColor: colors.accent,
    backgroundColor: 'rgba(46, 107, 52, 0.08)',
  },
  secondaryBtn: {
    flex: 1,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 12 = 12
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanPhotoBtn: {
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  scanPhotoBtnText: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryBtnText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.6,
  },

  // 4. Floating Log Meal Button (FAB)
  // outer = 20 (radii.lg), pad = 4 (spacing.xs) => inner = 16 (radii.md)
  fabWrap: {
    position: 'absolute',
    right: spacing.lg,
    zIndex: 30,
  },
  fabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 9999,
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.28)',
    elevation: 6,
    shadowColor: '#17361A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
  },
  fabIconPill: {
    width: 28,
    height: 28,
    borderRadius: innerRadius(radii.lg, spacing.xs), // 20 - 4 = 16
    backgroundColor: colors.accentText,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabText: {
    color: colors.accentText,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
});
