import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Animated,
  Image,
  Platform,
  KeyboardAvoidingView,
  Alert,
  BackHandler,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Path, Circle } from 'react-native-svg';
import { colors, radius, shadows, typography } from '../theme';
import { font } from '../theme/tokens';
import { spring, clamp01 } from '../motion/spring';
import CalorieRing from '../components/CalorieRing';
import {
  clampWeight,
  convertWeightUnit,
  calculateStepWeight,
  sanitizeWeightInput,
  convertCmToFtIn,
  calculateNutritionPlan,
} from '../components/OnboardingModal';

export const PENDING_ONBOARDING_KEY = 'pending_onboarding_goals';

const TOTAL_QUESTION_STEPS = 5; // Steps 1..5 (Step 0 = Welcome, Step 6 = Plan Reveal)

const GOALS = [
  {
    id: 'fat_loss',
    label: 'Fat Loss & Conditioning',
    tag: '20% Deficit • High Protein',
    desc: 'Burn body fat while preserving lean muscle mass and optimizing definition.',
  },
  {
    id: 'muscle_building',
    label: 'Muscle Building & Hypertrophy',
    tag: '12% Surplus • High Protein',
    desc: 'Build lean muscle mass and increase recovery capacity with surplus protein.',
  },
  {
    id: 'weight_loss',
    label: 'Steady Weight Loss',
    tag: '15% Deficit • Moderate Protein',
    desc: 'Consistent caloric deficit designed for sustainable weekly scale reduction.',
  },
  {
    id: 'muscle_maintain',
    label: 'Maintenance & Athletic Tone',
    tag: 'Energy Balance • Balanced Macros',
    desc: 'Maintain current body weight, improve stamina, and boost daily energy.',
  },
];

const DIETS = [
  {
    id: 'veg',
    label: 'Vegetarian',
    desc: 'Plant foods, lentils, dairy, and legumes.',
  },
  {
    id: 'non_veg',
    label: 'Non-Vegetarian',
    desc: 'Chicken, fish, eggs, dairy, and wholesome plant staples.',
  },
  {
    id: 'eggetarian',
    label: 'Eggetarian',
    desc: 'Vegetarian meals supplemented with whole eggs.',
  },
  {
    id: 'vegan',
    label: 'Vegan',
    desc: '100% plant-based with zero animal products or dairy.',
  },
];

const BUDGETS = [
  {
    id: 'low_budget',
    label: 'Pocket Friendly',
    cost: '₹100–140 / day',
    desc: 'Affordable staples: Chana, rajma, eggs, rice, and seasonal produce.',
  },
  {
    id: 'moderate',
    label: 'Balanced Moderate',
    cost: '₹180–250 / day',
    desc: 'Everyday variety: Paneer, oats, milk, tofu, and fresh chicken.',
  },
  {
    id: 'flexible',
    label: 'Performance & Gourmet',
    cost: '₹300+ / day',
    desc: 'Premium selection: Whey isolate, salmon, nuts, seeds, and avocados.',
  },
];

const ACTIVITIES = [
  {
    id: 'sedentary',
    title: 'Sedentary',
    schedule: '0–1 workouts/wk',
    desc: 'Desk job, little to no structured exercise.',
  },
  {
    id: 'light',
    title: 'Lightly Active',
    schedule: '1–2 workouts/wk',
    desc: 'Light weekly workouts or daily brisk walking.',
  },
  {
    id: 'moderate',
    title: 'Moderately Active',
    schedule: '3–5 workouts/wk',
    desc: 'Regular gym sessions, running, or sport activities.',
  },
  {
    id: 'very_active',
    title: 'Very Active',
    schedule: '6+ workouts/wk',
    desc: 'Daily intense training, heavy lifting, or athlete workload.',
  },
];

function BackArrowIcon({ size = 18, color = colors.textPrimary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18l-6-6 6-6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CheckIcon({ size = 16, color = colors.primary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" fill={color} />
      <Path
        d="M8.5 12.5l2.5 2.5 4.5-5"
        stroke={colors.textOnPrimary}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SparkIcon({ size = 18, color = colors.primary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
        fill={color}
      />
    </Svg>
  );
}

function FeatureIcon({ type }) {
  if (type === 'coach') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path
          d="M21 12c0 4.418-4.03 8-9 8a9.86 9.86 0 0 1-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8Z"
          stroke={colors.primary}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  if (type === 'meal') {
    return (
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12 2v20M5 6h14M7 10h10M9 14h6"
          stroke={colors.primary}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 7V4h3M20 7V4h-3M4 17v3h3M20 17v3h-3M8 12h8"
        stroke={colors.primary}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export default function WelcomeOnboardingScreen({ navigation }) {
  const [step, setStep] = useState(0); // 0=Welcome, 1..5=Questions, 6=Plan Reveal
  const [goalType, setGoalType] = useState('fat_loss');
  const [dietType, setDietType] = useState('veg');
  const [budgetTier, setBudgetTier] = useState('moderate');
  const [activityLevel, setActivityLevel] = useState('moderate');
  const [gender, setGender] = useState('male');
  const [age, setAge] = useState(25);
  const [heightCm, setHeightCm] = useState(172);
  const [weightKg, setWeightKg] = useState(72);
  const [weightUnit, setWeightUnit] = useState('kg');
  const [weightInput, setWeightInput] = useState('72');
  const [heightUnit, setHeightUnit] = useState('cm');
  const [calculating, setCalculating] = useState(false);
  const [calcStage, setCalcStage] = useState(0);
  const [saving, setSaving] = useState(false);

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const slideAnim = useRef(new Animated.Value(0)).current;
  const autoAdvanceTimer = useRef(null);
  const calcTimer = useRef(null);
  const scrollViewRef = useRef(null);
  const isTransitioning = useRef(false);
  const [welcomeT, setWelcomeT] = useState(0);

  useEffect(() => {
    if (step !== 0) return undefined;
    let current = 0;
    const dt = 1 / 60;
    const id = setInterval(() => {
      current = (current + dt * 0.55) % 3.6;
      setWelcomeT(current);
    }, 1000 / 60);
    return () => clearInterval(id);
  }, [step]);

  const welcomeProgress = clamp01(spring(Math.max(0, welcomeT - 0.15), 'soft', 0, 1));
  const scanEnvelope = clamp01(spring(Math.max(0, welcomeT - 0.15), 'soft', 0, 1));
  const ringPulse = scanEnvelope * (0.14 + 0.16 * Math.sin(welcomeT * Math.PI * 0.9));
  const scanSweep = scanEnvelope * (0.5 + 0.5 * Math.sin(welcomeT * Math.PI * 1.1));

  useEffect(() => {
    return () => {
      if (autoAdvanceTimer.current) {
        clearTimeout(autoAdvanceTimer.current);
      }
      if (calcTimer.current) {
        clearTimeout(calcTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    if (step <= 0) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (calculating) return true;
      animateToStep(step - 1);
      return true;
    });
    return () => subscription.remove();
  }, [step, calculating]);

  const animateToStep = (nextStep) => {
    if (autoAdvanceTimer.current) {
      clearTimeout(autoAdvanceTimer.current);
      autoAdvanceTimer.current = null;
    }
    if (isTransitioning.current || nextStep === step) return;
    isTransitioning.current = true;
    const direction = nextStep >= step ? 1 : -1;

    scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    slideAnim.setValue(direction * 18);
    fadeAnim.setValue(0.88);
    setStep(nextStep);
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 160,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start(() => {
      isTransitioning.current = false;
    });
  };

  const handleCalculatePlan = () => {
    if (calculating) return;
    setCalculating(true);
    setCalcStage(0);
    if (calcTimer.current) clearTimeout(calcTimer.current);
    calcTimer.current = setTimeout(() => {
      setCalcStage(1);
      calcTimer.current = setTimeout(() => {
        setCalcStage(2);
        calcTimer.current = setTimeout(() => {
          setCalculating(false);
          animateToStep(6);
        }, 420);
      }, 420);
    }, 380);
  };

  const selectAndAdvance = (setter, value, nextStep) => {
    setter(value);
    if (autoAdvanceTimer.current) {
      clearTimeout(autoAdvanceTimer.current);
    }
    autoAdvanceTimer.current = setTimeout(() => {
      animateToStep(nextStep);
    }, 200);
  };

  // Weight helpers
  const handleWeightTextChange = (text) => {
    const cleaned = sanitizeWeightInput(text);
    setWeightInput(cleaned);
    const num = parseFloat(cleaned);
    if (!isNaN(num) && num > 0) {
      const kgVal = weightUnit === 'kg' ? num : convertWeightUnit(num, 'lbs', 'kg');
      setWeightKg(clampWeight(kgVal, 'kg'));
    }
  };

  const handleWeightBlur = () => {
    const num = parseFloat(weightInput);
    if (weightUnit === 'kg') {
      const clamped = clampWeight(isNaN(num) || num <= 0 ? weightKg : num, 'kg');
      setWeightKg(clamped);
      setWeightInput(String(clamped));
    } else {
      const fallbackLbs = convertWeightUnit(weightKg, 'kg', 'lbs');
      const clamped = clampWeight(isNaN(num) || num <= 0 ? fallbackLbs : num, 'lbs');
      setWeightKg(convertWeightUnit(clamped, 'lbs', 'kg'));
      setWeightInput(String(clamped));
    }
  };

  const stepWeight = (delta = 0.5) => {
    const current = parseFloat(weightInput);
    const effective =
      !isNaN(current) && current > 0
        ? current
        : weightUnit === 'kg'
          ? weightKg
          : convertWeightUnit(weightKg, 'kg', 'lbs');
    const stepped = calculateStepWeight(effective, delta, weightUnit);
    if (weightUnit === 'kg') {
      setWeightKg(stepped);
      setWeightInput(String(stepped));
    } else {
      setWeightKg(convertWeightUnit(stepped, 'lbs', 'kg'));
      setWeightInput(String(stepped));
    }
  };

  const handleUnitToggle = (targetUnit) => {
    if (targetUnit === weightUnit) return;
    const parsed = parseFloat(weightInput);
    if (targetUnit === 'lbs') {
      const currentKg = !isNaN(parsed) && parsed > 0 ? clampWeight(parsed, 'kg') : weightKg;
      setWeightKg(currentKg);
      setWeightInput(String(convertWeightUnit(currentKg, 'kg', 'lbs')));
      setWeightUnit('lbs');
    } else {
      const currentLbs =
        !isNaN(parsed) && parsed > 0
          ? clampWeight(parsed, 'lbs')
          : convertWeightUnit(weightKg, 'kg', 'lbs');
      const kgVal = clampWeight(convertWeightUnit(currentLbs, 'lbs', 'kg'), 'kg');
      setWeightKg(kgVal);
      setWeightInput(String(kgVal));
      setWeightUnit('kg');
    }
  };

  // Height helpers
  const { feet, inches } = convertCmToFtIn(heightCm);

  const handleHeightFtChange = (newFt, newIn) => {
    const ft = Math.max(3, Math.min(7, parseInt(newFt, 10) || 0));
    const inc = Math.max(0, Math.min(11, parseInt(newIn, 10) || 0));
    setHeightCm(Math.max(100, Math.min(240, Math.round(ft * 30.48 + inc * 2.54))));
  };

  const stepHeight = (delta) => {
    setHeightCm((prev) => Math.max(100, Math.min(240, Number(prev) + delta)));
  };

  const stepFeet = (delta) => {
    handleHeightFtChange(Math.max(3, Math.min(7, feet + delta)), inches);
  };

  const stepInches = (delta) => {
    const clamped = Math.max(36, Math.min(95, feet * 12 + inches + delta));
    handleHeightFtChange(Math.floor(clamped / 12), clamped % 12);
  };

  const stepAge = (delta) => {
    setAge((prev) => Math.max(12, Math.min(99, Number(prev) + delta)));
  };

  // Live Nutrition Projection (matches backend calculate_user_goals)
  const calcResults = useMemo(
    () =>
      calculateNutritionPlan({
        goalType,
        weightKg,
        heightCm,
        age,
        gender,
        activityLevel,
      }),
    [weightKg, heightCm, age, gender, activityLevel, goalType]
  );

  const handleSavePlanAndContinue = async (initialSignUp = true) => {
    if (saving) return;
    setSaving(true);
    try {
      const parsedInput = parseFloat(weightInput);
      const finalKg =
        weightUnit === 'kg'
          ? !isNaN(parsedInput) && parsedInput > 0
            ? parsedInput
            : weightKg
          : !isNaN(parsedInput) && parsedInput > 0
            ? convertWeightUnit(parsedInput, 'lbs', 'kg')
            : weightKg;
      const clampedKg = clampWeight(finalKg, 'kg');

      const payload = {
        goal_type: goalType,
        diet_type: dietType,
        budget_tier: budgetTier,
        activity_level: activityLevel,
        age: parseInt(age, 10) || 25,
        gender,
        height_cm: parseFloat(heightCm) || 170,
        weight_kg: clampedKg,
      };

      await AsyncStorage.setItem(PENDING_ONBOARDING_KEY, JSON.stringify(payload));
      navigation.navigate('Login', {
        initialSignUp,
        pendingPlanSummary: {
          target: calcResults.target,
          proteinG: calcResults.proteinG,
          carbsG: calcResults.carbsG,
          fatG: calcResults.fatG,
          goalLabel: calcResults.goalLabel,
        },
      });
    } catch (err) {
      console.warn('Failed to persist onboarding plan:', err);
      Alert.alert(
        'Could Not Save Plan',
        'We had trouble saving your onboarding plan locally. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const progressPct =
    step === 0
      ? 0
      : step >= 6
        ? 100
        : Math.round((step / TOTAL_QUESTION_STEPS) * 100);

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Navigation & Progress Bar (hidden on Welcome Step 0) */}
        {step > 0 && (
          <View style={styles.topHeader}>
            <TouchableOpacity
              style={styles.backIconBtn}
              onPress={() => animateToStep(step - 1)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Previous step"
            >
              <BackArrowIcon size={20} color={colors.textPrimary} />
            </TouchableOpacity>

            <View style={styles.progressTrackWrap}>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
              </View>
            </View>

            <Text style={styles.stepCounterText}>
              {step <= TOTAL_QUESTION_STEPS ? `${step}/${TOTAL_QUESTION_STEPS}` : 'Plan'}
            </Text>
          </View>
        )}

        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={[
            styles.scrollContent,
            step === 0 && styles.scrollContentWelcome,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Animated.View
            style={{
              opacity: fadeAnim,
              transform: [{ translateX: slideAnim }],
              flex: 1,
            }}
          >
            {/* STEP 0: WELCOME HERO */}
            {step === 0 && (
              <View style={styles.welcomeContainer}>
                <View style={styles.welcomeHero}>
                  <View style={styles.logoFrame}>
                    <Image
                      source={require('../../assets/corecontrol_logo.png')}
                      style={styles.logoImg}
                      resizeMode="contain"
                    />
                  </View>
                  <View style={styles.eyebrowPill}>
                    <SparkIcon size={13} color={colors.primary} />
                    <Text style={styles.eyebrowText}>KINETIC NUTRITION</Text>
                  </View>
                  <Text style={styles.welcomeTitle}>Snap. Track. Thrive.</Text>
                </View>

                {/* Immersive Motion-UI Hero Ring + Macro Bars + Scan Strip */}
                <View style={styles.showcaseCard}>
                  <View style={styles.heroRingTop}>
                    <View style={styles.showcaseRingBox}>
                      <View
                        pointerEvents="none"
                        style={[
                          styles.showcaseRingHalo,
                          { opacity: ringPulse },
                        ]}
                      />
                      <Svg width={124} height={124} viewBox="0 0 124 124">
                        <Circle
                          cx="62"
                          cy="62"
                          r="50"
                          fill="none"
                          stroke={colors.surfaceElevated}
                          strokeWidth="10"
                        />
                        <Circle
                          cx="62"
                          cy="62"
                          r="50"
                          fill="none"
                          stroke={colors.primary}
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeDasharray={2 * Math.PI * 50}
                          strokeDashoffset={
                            2 * Math.PI * 50 * (1 - 0.84 * welcomeProgress)
                          }
                          transform="rotate(-90 62 62)"
                        />
                      </Svg>
                      <View style={styles.showcaseRingCenter}>
                        <Text style={[styles.showcaseRingNum, font.tabular]}>
                          {Math.round(1840 * welcomeProgress).toLocaleString()}
                        </Text>
                        <Text style={styles.showcaseRingUnit}>kcal</Text>
                      </View>
                    </View>
                    <View style={styles.heroRightCol}>
                      <View style={styles.heroScoreBadge}>
                        <Text style={[styles.heroScoreNum, font.tabular]}>
                          {Math.round(88 * welcomeProgress)}
                        </Text>
                        <Text style={styles.heroScoreLabel}>HEALTH PTS</Text>
                      </View>
                      <View style={styles.macroBarsStack}>
                        {[
                          { label: 'Protein', val: 138, pct: 92, color: colors.protein },
                          { label: 'Carbs', val: 192, pct: 80, color: colors.carbs },
                          { label: 'Fat', val: 54, pct: 74, color: colors.fat },
                        ].map((m) => (
                          <View key={m.label} style={styles.macroBarRow}>
                            <View style={styles.macroBarLabelRow}>
                              <Text style={styles.macroBarName}>{m.label}</Text>
                              <Text style={[styles.macroBarVal, font.tabular]}>
                                {Math.round(m.val * welcomeProgress)}g
                              </Text>
                            </View>
                            <View style={styles.macroBarTrack}>
                              <View
                                style={[
                                  styles.macroBarFill,
                                  {
                                    width: `${Math.round(m.pct * welcomeProgress)}%`,
                                    backgroundColor: m.color,
                                  },
                                ]}
                              />
                            </View>
                          </View>
                        ))}
                      </View>
                    </View>
                  </View>
                </View>

                {/* Compact Animated Scan Strip */}
                <View style={styles.scanStripCard}>
                  <View style={styles.scanPlateMini}>
                    <Svg width={36} height={36} viewBox="0 0 48 48" fill="none">
                      <Circle cx="24" cy="24" r="18" stroke={colors.borderHover || colors.border} strokeWidth="2" />
                      <Circle cx="24" cy="24" r="11" fill={colors.primaryLight} stroke={colors.primary} strokeWidth="1.5" />
                    </Svg>
                    <View
                      style={[
                        styles.scanLaserLine,
                        { top: `${14 + scanSweep * 64}%` },
                      ]}
                    />
                  </View>
                  <View style={styles.scanStripInfo}>
                    <Text style={styles.scanFrameTag}>AI MEAL SCAN</Text>
                    <Text style={[styles.scanStripVal, font.tabular]}>
                      {Math.round(520 * welcomeProgress)} kcal · {Math.round(42 * welcomeProgress)}g P
                    </Text>
                  </View>
                </View>

                <View style={styles.welcomeActions}>
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={() => animateToStep(1)}
                    activeOpacity={0.88}
                    accessibilityRole="button"
                    accessibilityLabel="Get Started"
                  >
                    <Text style={styles.primaryBtnText}>Get Started</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.secondaryLinkBtn}
                    onPress={async () => {
                      try {
                        await AsyncStorage.removeItem(PENDING_ONBOARDING_KEY);
                      } catch (e) {
                        // Ignore stale draft cleanup errors
                      }
                      navigation.navigate('Login', { initialSignUp: false });
                    }}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel="Already have an account? Sign in"
                  >
                    <Text style={styles.secondaryLinkText}>
                      Already have an account?{' '}
                      <Text style={styles.secondaryLinkHighlight}>Sign in</Text>
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* STEP 1: PRIMARY GOAL */}
            {step === 1 && (
              <View style={styles.questionWrap}>
                <Text style={styles.questionTitle}>What is your primary goal?</Text>
                <Text style={styles.questionSubtitle}>
                  We will calibrate your daily calories and protein around this target.
                </Text>

                <View style={styles.optionsList}>
                  {GOALS.map((g) => {
                    const active = goalType === g.id;
                    return (
                      <TouchableOpacity
                        key={g.id}
                        style={[styles.optionCard, active && styles.optionCardActive]}
                        onPress={() => selectAndAdvance(setGoalType, g.id, 2)}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel={`${g.label}. ${g.tag}`}
                        accessibilityState={{ selected: active }}
                      >
                        <View style={styles.optionTopRow}>
                          <Text style={[styles.optionTitle, active && styles.optionTitleActive]}>
                            {g.label}
                          </Text>
                          {active && <CheckIcon size={18} color={colors.primary} />}
                        </View>
                        <View style={[styles.tagPill, active && styles.tagPillActive]}>
                          <Text style={[styles.tagPillText, active && styles.tagPillTextActive]}>
                            {g.tag}
                          </Text>
                        </View>
                        <Text style={styles.optionDesc}>{g.desc}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* STEP 2: DIET PREFERENCE */}
            {step === 2 && (
              <View style={styles.questionWrap}>
                <Text style={styles.questionTitle}>How do you prefer to eat?</Text>
                <Text style={styles.questionSubtitle}>
                  Every meal suggestion and AI recipe will respect your dietary preference.
                </Text>

                <View style={styles.optionsList}>
                  {DIETS.map((d) => {
                    const active = dietType === d.id;
                    return (
                      <TouchableOpacity
                        key={d.id}
                        style={[styles.optionCard, active && styles.optionCardActive]}
                        onPress={() => selectAndAdvance(setDietType, d.id, 3)}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel={`${d.label}. ${d.desc}`}
                        accessibilityState={{ selected: active }}
                      >
                        <View style={styles.optionTopRow}>
                          <Text style={[styles.optionTitle, active && styles.optionTitleActive]}>
                            {d.label}
                          </Text>
                          {active && <CheckIcon size={18} color={colors.primary} />}
                        </View>
                        <Text style={styles.optionDesc}>{d.desc}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* STEP 3: DAILY BUDGET */}
            {step === 3 && (
              <View style={styles.questionWrap}>
                <Text style={styles.questionTitle}>What is your daily meal budget?</Text>
                <Text style={styles.questionSubtitle}>
                  We tailor ingredient choices to fit your everyday food spending.
                </Text>

                <View style={styles.optionsList}>
                  {BUDGETS.map((b) => {
                    const active = budgetTier === b.id;
                    return (
                      <TouchableOpacity
                        key={b.id}
                        style={[styles.optionCard, active && styles.optionCardActive]}
                        onPress={() => selectAndAdvance(setBudgetTier, b.id, 4)}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel={`${b.label}, ${b.cost}`}
                        accessibilityState={{ selected: active }}
                      >
                        <View style={styles.optionTopRow}>
                          <Text style={[styles.optionTitle, active && styles.optionTitleActive]}>
                            {b.label}
                          </Text>
                          <View style={styles.optionTopRight}>
                            <View style={[styles.tagPill, styles.tagPillInline, active && styles.tagPillActive]}>
                              <Text style={[styles.tagPillText, active && styles.tagPillTextActive]}>
                                {b.cost}
                              </Text>
                            </View>
                            {active && <CheckIcon size={18} color={colors.primary} />}
                          </View>
                        </View>
                        <Text style={styles.optionDesc}>{b.desc}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* STEP 4: ACTIVITY LEVEL */}
            {step === 4 && (
              <View style={styles.questionWrap}>
                <Text style={styles.questionTitle}>How active is your typical week?</Text>
                <Text style={styles.questionSubtitle}>
                  This helps estimate your daily energy burn accurately.
                </Text>

                <View style={styles.optionsList}>
                  {ACTIVITIES.map((a) => {
                    const active = activityLevel === a.id;
                    return (
                      <TouchableOpacity
                        key={a.id}
                        style={[styles.optionCard, active && styles.optionCardActive]}
                        onPress={() => selectAndAdvance(setActivityLevel, a.id, 5)}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel={`${a.title}, ${a.schedule}`}
                        accessibilityState={{ selected: active }}
                      >
                        <View style={styles.optionTopRow}>
                          <Text style={[styles.optionTitle, active && styles.optionTitleActive]}>
                            {a.title}
                          </Text>
                          <View style={styles.optionTopRight}>
                            <View style={[styles.tagPill, styles.tagPillInline, active && styles.tagPillActive]}>
                              <Text style={[styles.tagPillText, active && styles.tagPillTextActive]}>
                                {a.schedule}
                              </Text>
                            </View>
                            {active && <CheckIcon size={18} color={colors.primary} />}
                          </View>
                        </View>
                        <Text style={styles.optionDesc}>{a.desc}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* STEP 5: BODY PROFILE */}
            {step === 5 && (
              <View style={styles.questionWrap}>
                <Text style={styles.questionTitle}>Tell us about yourself</Text>
                <Text style={styles.questionSubtitle}>
                  Used solely to compute your personalized calorie & macro targets.
                </Text>

                <View style={styles.metricsCard}>
                  {/* Gender */}
                  <Text style={styles.fieldLabel}>Biological Sex</Text>
                  <View style={styles.genderRow}>
                    {['male', 'female'].map((g) => {
                      const active = gender === g;
                      const genderLabel = g === 'male' ? 'Male' : 'Female';
                      return (
                        <TouchableOpacity
                          key={g}
                          style={[styles.genderBtn, active && styles.genderBtnActive]}
                          onPress={() => setGender(g)}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityLabel={genderLabel}
                          accessibilityState={{ selected: active }}
                        >
                          <Text style={[styles.genderBtnText, active && styles.genderBtnTextActive]}>
                            {genderLabel}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Age */}
                  <View style={styles.metricBlock}>
                    <Text style={styles.fieldLabel}>Age</Text>
                    <View style={styles.stepperControl}>
                      <TouchableOpacity
                        style={styles.stepperBtn}
                        onPress={() => stepAge(-1)}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel="Decrease age"
                      >
                        <Text style={styles.stepperBtnText}>-</Text>
                      </TouchableOpacity>
                      <View style={styles.stepperValWrap}>
                        <Text style={styles.stepperValText}>{age}</Text>
                        <Text style={styles.stepperUnit}>yrs</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.stepperBtn}
                        onPress={() => stepAge(1)}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel="Increase age"
                      >
                        <Text style={styles.stepperBtnText}>+</Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Height */}
                  <View style={styles.metricBlock}>
                    <View style={styles.metricHeaderRow}>
                      <Text style={styles.fieldLabel}>Height</Text>
                      <View style={styles.unitToggleGroup}>
                        {['cm', 'ft'].map((u) => (
                          <TouchableOpacity
                            key={u}
                            style={[styles.unitBtn, heightUnit === u && styles.unitBtnActive]}
                            onPress={() => setHeightUnit(u)}
                            hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                            accessibilityRole="button"
                            accessibilityLabel={u === 'cm' ? 'Height in centimeters' : 'Height in feet and inches'}
                            accessibilityState={{ selected: heightUnit === u }}
                          >
                            <Text style={[styles.unitBtnText, heightUnit === u && styles.unitBtnTextActive]}>
                              {u === 'cm' ? 'cm' : 'ft / in'}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>

                    {heightUnit === 'cm' ? (
                      <View style={styles.stepperControl}>
                        <TouchableOpacity
                          style={styles.stepperBtn}
                          onPress={() => stepHeight(-1)}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          accessibilityRole="button"
                          accessibilityLabel="Decrease height"
                        >
                          <Text style={styles.stepperBtnText}>-</Text>
                        </TouchableOpacity>
                        <View style={styles.stepperValWrap}>
                          <Text style={styles.stepperValText}>{heightCm}</Text>
                          <Text style={styles.stepperUnit}>cm</Text>
                        </View>
                        <TouchableOpacity
                          style={styles.stepperBtn}
                          onPress={() => stepHeight(1)}
                          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          accessibilityRole="button"
                          accessibilityLabel="Increase height"
                        >
                          <Text style={styles.stepperBtnText}>+</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <View style={styles.ftInRow}>
                        <View style={styles.ftInCol}>
                          <TouchableOpacity
                            style={styles.miniBtn}
                            onPress={() => stepFeet(-1)}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            accessibilityRole="button"
                            accessibilityLabel="Decrease feet"
                          >
                            <Text style={styles.stepperBtnText}>-</Text>
                          </TouchableOpacity>
                          <Text style={styles.stepperValText}>{feet} ft</Text>
                          <TouchableOpacity
                            style={styles.miniBtn}
                            onPress={() => stepFeet(1)}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            accessibilityRole="button"
                            accessibilityLabel="Increase feet"
                          >
                            <Text style={styles.stepperBtnText}>+</Text>
                          </TouchableOpacity>
                        </View>
                        <View style={styles.ftInCol}>
                          <TouchableOpacity
                            style={styles.miniBtn}
                            onPress={() => stepInches(-1)}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            accessibilityRole="button"
                            accessibilityLabel="Decrease inches"
                          >
                            <Text style={styles.stepperBtnText}>-</Text>
                          </TouchableOpacity>
                          <Text style={styles.stepperValText}>{inches} in</Text>
                          <TouchableOpacity
                            style={styles.miniBtn}
                            onPress={() => stepInches(1)}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                            accessibilityRole="button"
                            accessibilityLabel="Increase inches"
                          >
                            <Text style={styles.stepperBtnText}>+</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>

                  {/* Weight */}
                  <View style={styles.metricBlock}>
                    <View style={styles.metricHeaderRow}>
                      <Text style={styles.fieldLabel}>Current Weight</Text>
                      <View style={styles.unitToggleGroup}>
                        {['kg', 'lbs'].map((u) => (
                          <TouchableOpacity
                            key={u}
                            style={[styles.unitBtn, weightUnit === u && styles.unitBtnActive]}
                            onPress={() => handleUnitToggle(u)}
                            hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
                            accessibilityRole="button"
                            accessibilityLabel={`Weight in ${u}`}
                            accessibilityState={{ selected: weightUnit === u }}
                          >
                            <Text style={[styles.unitBtnText, weightUnit === u && styles.unitBtnTextActive]}>
                              {u}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                    <View style={styles.stepperControl}>
                      <TouchableOpacity
                        style={styles.stepperBtn}
                        onPress={() => stepWeight(-0.5)}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel="Decrease weight"
                      >
                        <Text style={styles.stepperBtnText}>-</Text>
                      </TouchableOpacity>
                      <View style={styles.stepperValWrap}>
                        <TextInput
                          style={styles.weightInput}
                          value={weightInput}
                          onChangeText={handleWeightTextChange}
                          onBlur={handleWeightBlur}
                          keyboardType="decimal-pad"
                          returnKeyType="done"
                          maxLength={5}
                          accessibilityLabel={`Current weight in ${weightUnit}`}
                        />
                        <Text style={styles.stepperUnit}>{weightUnit}</Text>
                      </View>
                      <TouchableOpacity
                        style={styles.stepperBtn}
                        onPress={() => stepWeight(0.5)}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel="Increase weight"
                      >
                        <Text style={styles.stepperBtnText}>+</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={handleCalculatePlan}
                  disabled={calculating}
                  activeOpacity={0.88}
                  accessibilityRole="button"
                  accessibilityLabel="Calculate My Plan"
                >
                  <Text style={styles.primaryBtnText}>
                    {calculating ? 'Preparing Your Plan...' : 'Calculate My Plan'}
                  </Text>
                </TouchableOpacity>

                {calculating && (
                  <View style={styles.calcProcessingCard}>
                    {[
                      'Analyzing your body metrics',
                      'Calibrating daily calorie & macro targets',
                      'Preparing your custom meal plan',
                    ].map((label, idx) => {
                      const done = idx < calcStage;
                      const active = idx === calcStage;
                      return (
                        <View key={label} style={styles.calcStageRow}>
                          <View
                            style={[
                              styles.calcDot,
                              done && styles.calcDotDone,
                              active && styles.calcDotActive,
                            ]}
                          />
                          <Text
                            style={[
                              styles.calcStageText,
                              (done || active) && styles.calcStageTextActive,
                            ]}
                          >
                            {label}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            )}

            {/* STEP 6: PERSONALIZED PLAN REVEAL */}
            {step === 6 && (
              <View style={styles.revealWrap}>
                <View style={styles.revealHeader}>
                  <View style={styles.eyebrowPill}>
                    <SparkIcon size={13} color={colors.primary} />
                    <Text style={styles.eyebrowText}>{calcResults.goalLabel.toUpperCase()}</Text>
                  </View>
                  <Text style={styles.revealTitle}>Your Custom Daily Plan</Text>
                  <Text style={styles.revealSubtitle}>
                    Calibrated for your body metrics, {DIETS.find((d) => d.id === dietType)?.label.toLowerCase()} diet, and daily routine.
                  </Text>
                </View>

                <View style={styles.planHeroCard}>
                  <CalorieRing
                    consumed={calcResults.target}
                    goal={calcResults.target}
                    size={150}
                    centerLabel="KCAL / DAY"
                    hideStatusPill
                    accessibilityLabel={`Daily calorie target: ${calcResults.target} kcal`}
                  />
                  <Text style={styles.planTargetCaption}>DAILY CALORIE TARGET</Text>

                  <View style={styles.macroCardsRow}>
                    <View style={[styles.macroBox, { backgroundColor: colors.proteinSubtle }]}>
                      <Text style={[styles.macroBoxVal, { color: colors.proteinText }]}>
                        {calcResults.proteinG}g
                      </Text>
                      <Text style={styles.macroBoxLabel}>Protein</Text>
                    </View>
                    <View style={[styles.macroBox, { backgroundColor: colors.carbsSubtle }]}>
                      <Text style={[styles.macroBoxVal, { color: colors.carbsText }]}>
                        {calcResults.carbsG}g
                      </Text>
                      <Text style={styles.macroBoxLabel}>Carbs</Text>
                    </View>
                    <View style={[styles.macroBox, { backgroundColor: colors.fatSubtle }]}>
                      <Text style={[styles.macroBoxVal, { color: colors.fatText }]}>
                        {calcResults.fatG}g
                      </Text>
                      <Text style={styles.macroBoxLabel}>Fat</Text>
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => handleSavePlanAndContinue(true)}
                  disabled={saving}
                  activeOpacity={0.88}
                  accessibilityRole="button"
                  accessibilityLabel="Save My Plan and Create Account"
                  accessibilityState={{ disabled: saving, busy: saving }}
                >
                  <Text style={styles.primaryBtnText}>
                    {saving ? 'Preparing...' : 'Save My Plan & Create Account'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.secondaryLinkBtn}
                  onPress={() => handleSavePlanAndContinue(false)}
                  disabled={saving}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Already have an account? Sign in"
                  accessibilityState={{ disabled: saving }}
                >
                  <Text style={styles.secondaryLinkText}>
                    Already have an account?{' '}
                    <Text style={styles.secondaryLinkHighlight}>Sign in</Text>
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  showcaseCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  showcaseSplit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  showcaseRingBox: {
    width: 124,
    height: 124,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  showcaseRingHalo: {
    position: 'absolute',
    width: 136,
    height: 136,
    borderRadius: 68,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: 'rgba(46, 107, 52, 0.06)',
  },
  showcaseRingCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  showcaseRingNum: {
    fontSize: 21,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  showcaseRingUnit: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  heroRingTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  heroRightCol: {
    flex: 1,
    gap: 8,
  },
  heroScoreBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  heroScoreNum: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  heroScoreLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: colors.primary,
  },
  macroBarsStack: {
    gap: 8,
  },
  macroBarRow: {
    gap: 4,
  },
  macroBarLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  macroBarName: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  macroBarVal: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  macroBarTrack: {
    height: 7,
    borderRadius: 12,
    padding: 1.5,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  macroBarFill: {
    height: '100%',
    borderRadius: 10,
  },
  scanStripCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  scanPlateMini: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  scanStripInfo: {
    flex: 1,
    gap: 2,
  },
  scanStripVal: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  showcaseScanBox: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  scanFrameHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  scanFrameTag: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: colors.primary,
  },
  scanFrameScore: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  scanPlateStage: {
    height: 52,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  scanLaserLine: {
    position: 'absolute',
    left: 6,
    right: 6,
    height: 2,
    borderRadius: 2,
    backgroundColor: colors.primary,
  },
  scanMacroRow: {
    flexDirection: 'row',
    gap: 6,
  },
  scanMacroChip: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 4,
    alignItems: 'center',
  },
  scanMacroChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  pillGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  compactPill: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  flex: {
    flex: 1,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  backIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  progressTrackWrap: {
    flex: 1,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.gaugeTrack,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.primary,
    borderRadius: 3,
  },
  stepCounterText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    minWidth: 32,
    textAlign: 'right',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 32,
  },
  scrollContentWelcome: {
    justifyContent: 'space-between',
    paddingTop: 20,
  },

  // Welcome Hero
  welcomeContainer: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 24,
  },
  welcomeHero: {
    alignItems: 'center',
    marginTop: 12,
  },
  logoFrame: {
    width: 76,
    height: 76,
    borderRadius: 22,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    ...shadows.md,
  },
  logoImg: {
    width: 52,
    height: 52,
    borderRadius: 12,
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    marginBottom: 10,
  },
  eyebrowText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: colors.primary,
  },
  welcomeTitle: {
    fontSize: 32,
    fontWeight: '700',
    fontFamily: typography.fontFamilyDisplay,
    color: colors.textPrimary,
    marginBottom: 8,
  },
  welcomeSubtitle: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: 10,
  },
  featureList: {
    gap: 12,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 12,
    ...shadows.sm,
  },
  featureIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  featureTextCol: {
    flex: 1,
  },
  featureTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  featureDesc: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  welcomeActions: {
    gap: 10,
  },

  // Question Steps
  questionWrap: {
    flex: 1,
  },
  questionTitle: {
    fontSize: 24,
    fontWeight: '700',
    fontFamily: typography.fontFamilyDisplay,
    color: colors.textPrimary,
    marginBottom: 6,
  },
  questionSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
    marginBottom: 20,
  },
  optionsList: {
    gap: 12,
  },
  optionCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.border,
    padding: 16,
    ...shadows.sm,
  },
  optionCardActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  optionTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    gap: 8,
  },
  optionTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  optionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    flex: 1,
  },
  optionTitleActive: {
    color: colors.primary,
  },
  tagPill: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 6,
  },
  tagPillInline: {
    marginBottom: 0,
  },
  tagPillActive: {
    backgroundColor: colors.surface,
  },
  tagPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  tagPillTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  optionDesc: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },

  // Body Metrics Step 5
  metricsCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 16,
    marginBottom: 20,
    ...shadows.sm,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 8,
  },
  genderRow: {
    flexDirection: 'row',
    gap: 10,
  },
  genderBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  genderBtnActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  genderBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  genderBtnTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  metricBlock: {},
  metricHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  unitToggleGroup: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    padding: 2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  unitBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  unitBtnActive: {
    backgroundColor: colors.primary,
  },
  unitBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  unitBtnTextActive: {
    color: colors.textOnPrimary,
    fontWeight: '700',
  },
  stepperControl: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
  },
  stepperBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  miniBtn: {
    width: 34,
    height: 36,
    borderRadius: 8,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperBtnText: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  stepperValWrap: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
  },
  stepperValText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  stepperUnit: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  weightInput: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
    minWidth: 46,
    paddingVertical: 4,
  },
  ftInRow: {
    flexDirection: 'row',
    gap: 10,
  },
  ftInCol: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
  },

  // Plan Reveal Step 6
  revealWrap: {
    flex: 1,
  },
  revealHeader: {
    alignItems: 'center',
    marginBottom: 18,
  },
  revealTitle: {
    fontSize: 24,
    fontWeight: '700',
    fontFamily: typography.fontFamilyDisplay,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 6,
  },
  revealSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: 10,
  },
  planHeroCard: {
    backgroundColor: colors.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    alignItems: 'center',
    marginBottom: 20,
    ...shadows.md,
  },
  planTargetCaption: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: colors.textSecondary,
    marginTop: 4,
    marginBottom: 16,
  },
  macroCardsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  macroBox: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  macroBoxVal: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 2,
  },
  macroBoxLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },

  // Buttons
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.primaryGlow,
  },
  primaryBtnText: {
    color: colors.textOnPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryLinkBtn: {
    paddingVertical: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryLinkText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  secondaryLinkHighlight: {
    color: colors.primary,
    fontWeight: '700',
  },
  calcProcessingCard: {
    marginTop: 14,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    padding: 14,
    gap: 10,
  },
  calcStageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  calcDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.border,
  },
  calcDotActive: {
    backgroundColor: colors.warning,
  },
  calcDotDone: {
    backgroundColor: colors.primary,
  },
  calcStageText: {
    fontSize: 13,
    color: colors.textTertiary,
    fontWeight: '500',
  },
  calcStageTextActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
});
