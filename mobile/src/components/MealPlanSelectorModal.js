import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  Alert,
  Platform,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { getSuggestedMealPlans, selectMealPlan } from '../services/api';
import useSubscription from '../hooks/useSubscription';
import { colors } from '../theme';

function CloseIcon({ size = 16, color = colors.textSecondary || '#667766' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M18 6L6 18M6 6l12 12" />
    </Svg>
  );
}

function CheckIcon({ size = 14, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M20 6L9 17l-5-5" />
    </Svg>
  );
}

const AI_STEPS = [
  {
    step: '01',
    title: 'Analyzing Nutrition Targets',
    detail: 'Reading daily calories, protein split, and fitness goal...',
  },
  {
    step: '02',
    title: 'Filtering Dietary Preferences',
    detail: 'Matching cuisine styles, dietary restrictions, and budget tier...',
  },
  {
    step: '03',
    title: 'Balancing Daily Meals',
    detail: 'Designing optimal portions for breakfast, lunch, and dinner...',
  },
  {
    step: '04',
    title: 'Estimating Costs & Macros',
    detail: 'Auditing ingredient pricing and macronutrient distribution...',
  },
  {
    step: '05',
    title: 'Finalizing 3 Custom Plans',
    detail: 'Polishing dish descriptions and recipes for your review...',
  },
];

export default function MealPlanSelectorModal({ visible, onClose, onPlanSelected, onBackToWizard }) {
  const { requireAccess, handleApiError } = useSubscription();
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectingId, setSelectingId] = useState(null);
  const [activeStepIndex, setActiveStepIndex] = useState(0);

  useEffect(() => {
    if (visible) {
      loadMealPlans();
    }
  }, [visible]);

  // Step sequencer interval during Gemini AI generation
  useEffect(() => {
    if (!loading) {
      setActiveStepIndex(0);
      return;
    }
    setActiveStepIndex(0);
    const interval = setInterval(() => {
      setActiveStepIndex((prev) => (prev < AI_STEPS.length - 1 ? prev + 1 : prev));
    }, 3600);

    return () => clearInterval(interval);
  }, [loading]);

  const loadMealPlans = async () => {
    if (!requireAccess('Upgrade to CoreControl Pro to generate AI meal plans.')) {
      setLoading(false);
      setError('CoreControl Pro is required to generate AI meal plans.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await getSuggestedMealPlans();
      setPlans(data?.plans || []);
    } catch (err) {
      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to generate AI meal plans.')) {
        setError('Your 7-day free trial has ended. Upgrade to generate AI meal plans.');
        return;
      }
      setError(err.message || 'Failed to generate AI meal plans. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleChoosePlan = async (plan) => {
    if (!requireAccess('Upgrade to CoreControl Pro to activate a meal plan.')) {
      return;
    }
    const planKey = plan.plan_id || plan.title;
    setSelectingId(planKey);
    try {
      const updated = await selectMealPlan(plan);
      const planTitle = plan.title || plan.plan_name || plan.name || 'Custom Meal Plan';
      Alert.alert('Meal Plan Activated', `Activated: ${planTitle}`);
      onPlanSelected(updated);
    } catch (err) {
      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to activate a meal plan.')) {
        return;
      }
      Alert.alert('Error', err.message || 'Failed to activate meal plan');
    } finally {
      setSelectingId(null);
    }
  };

  const progressPercent = Math.min(
    95,
    Math.round(((activeStepIndex + 1) / AI_STEPS.length) * 100)
  );

  return (
    <Modal visible={visible} animationType="slide" transparent={false}>
      <SafeAreaView style={styles.container}>
        {/* Modal Top Header */}
        <View style={styles.modalHeader}>
          <View style={styles.headerTitleRow}>
            <Text style={styles.headerTitle}>AI Meal Plan Generator</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <CloseIcon size={16} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        {loading ? (
          /* Animated 5-Step AI Generation Sequencer */
          <ScrollView contentContainerStyle={styles.loadingScroll}>
            <View style={styles.glowIconWrapper}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>

            <Text style={styles.loadingTitle}>Crafting Your Meal Plans</Text>
            <Text style={styles.loadingSubtitle}>
              Evaluating your target macros, preferences, and local ingredient costs.
            </Text>

            {/* Progress Bar */}
            <View style={styles.progressContainer}>
              <View style={styles.progressHeaderRow}>
                <Text style={styles.progressStepLbl}>Step {activeStepIndex + 1} of {AI_STEPS.length}</Text>
                <Text style={styles.progressPercentLbl}>{progressPercent}%</Text>
              </View>
              <View style={styles.progressBarTrack}>
                <View style={[styles.progressBarFill, { width: `${progressPercent}%` }]} />
              </View>
            </View>

            {/* Step Sequencer List */}
            <View style={styles.stepsList}>
              {AI_STEPS.map((step, idx) => {
                const isCompleted = idx < activeStepIndex;
                const isCurrent = idx === activeStepIndex;

                return (
                  <View
                    key={step.title}
                    style={[
                      styles.stepItem,
                      isCompleted && styles.stepItemCompleted,
                      isCurrent && styles.stepItemActive,
                    ]}
                  >
                    <View style={styles.stepStatusIcon}>
                      {isCompleted ? (
                        <CheckIcon size={14} color={colors.success} />
                      ) : isCurrent ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <View style={styles.pendingDot} />
                      )}
                    </View>

                    <View style={styles.stepTextCol}>
                      <View style={styles.stepTitleRow}>
                        <View style={styles.stepNumberBadge}>
                          <Text style={styles.stepNumberText}>{step.step}</Text>
                        </View>
                        <Text style={[styles.stepTitle, isCurrent && styles.stepTitleActive]}>{step.title}</Text>
                      </View>
                      {isCurrent && (
                        <Text style={styles.stepDetailText}>{step.detail}</Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>

            <Text style={styles.loadingFooterNote}>
              Macro calculation usually takes 5–10 seconds
            </Text>
          </ScrollView>
        ) : error ? (
          /* Error Screen */
          <View style={styles.errorContainer}>
            <Text style={styles.errorTitle}>Generation Failed</Text>
            <Text style={styles.errorMsg}>{error}</Text>

            <TouchableOpacity style={styles.retryBtn} onPress={loadMealPlans}>
              <Text style={styles.retryBtnText}>Retry AI Generation</Text>
            </TouchableOpacity>

            {onClose && (
              <TouchableOpacity style={styles.dismissBtn} onPress={onClose}>
                <Text style={styles.dismissBtnText}>Keep Current Plan</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          /* 3 Generated Candidate Meal Plans */
          <ScrollView contentContainerStyle={styles.scroll}>
            <View style={styles.screenHeader}>
              <View style={styles.stepPill}>
                <Text style={styles.stepPillText}>Select Active Plan</Text>
              </View>
              <Text style={styles.screenTitle}>Choose Your Daily Meal Plan</Text>
              <Text style={styles.screenSubtitle}>
                Based on your metrics & budget, pick the schedule that best fits your daily routine.
              </Text>
            </View>

            {plans.map((plan, idx) => {
              const isSelected = selectingId === (plan.plan_id || plan.title || plan.plan_name);
              const mealsList = Array.isArray(plan.meals) ? plan.meals : [];
              const planTitle = plan.title || plan.plan_name || plan.name || `Meal Plan #${idx + 1}`;
              const planCals = Math.round(
                plan.daily_calories ??
                  plan.total_calories ??
                  mealsList.reduce((acc, m) => acc + (Number(m.calories) || 0), 0)
              );
              const planProtein = Math.round(
                plan.protein_g ??
                  plan.total_protein ??
                  mealsList.reduce((acc, m) => acc + (Number(m.protein) || 0), 0)
              );
              const planCarbs = Math.round(
                plan.carbs_g ??
                  plan.total_carbs ??
                  mealsList.reduce((acc, m) => acc + (Number(m.carbs) || 0), 0)
              );
              const planFat = Math.round(
                plan.fat_g ??
                  plan.total_fat ??
                  mealsList.reduce((acc, m) => acc + (Number(m.fat) || 0), 0)
              );
              return (
                <View key={plan.plan_id || idx} style={styles.planCard}>
                  {/* Card Header */}
                  <View style={styles.planCardHeader}>
                    <View style={styles.planBadge}>
                      <Text style={styles.planBadgeText}>Plan #{idx + 1}</Text>
                    </View>
                    {plan.estimated_cost && (
                      <View style={styles.costBadge}>
                        <Text style={styles.costBadgeText}>{plan.estimated_cost}</Text>
                      </View>
                    )}
                  </View>

                  <Text style={styles.planTitle}>{planTitle}</Text>
                  <Text style={styles.planTagline}>{plan.tagline}</Text>

                  {/* 4-Macro Grid */}
                  <View style={styles.macroRow}>
                    <View style={styles.macroBox}>
                      <Text style={[styles.macroVal, { color: colors.primary }]}>{planCals}</Text>
                      <Text style={styles.macroLbl}>Calories</Text>
                    </View>
                    <View style={styles.macroBox}>
                      <Text style={[styles.macroVal, { color: colors.proteinText }]}>{planProtein}g</Text>
                      <Text style={styles.macroLbl}>Protein</Text>
                    </View>
                    <View style={styles.macroBox}>
                      <Text style={[styles.macroVal, { color: colors.carbsText }]}>{planCarbs}g</Text>
                      <Text style={styles.macroLbl}>Carbs</Text>
                    </View>
                    <View style={styles.macroBox}>
                      <Text style={[styles.macroVal, { color: colors.fatText }]}>{planFat}g</Text>
                      <Text style={styles.macroLbl}>Fat</Text>
                    </View>
                  </View>

                  {/* Daily Meal Schedule & Recipes Breakdown */}
                  <Text style={styles.breakdownHeader}>Daily Meal Schedule</Text>
                  <View style={styles.mealsContainer}>
                    {plan.meals?.map((m, mIdx) => {
                      return (
                        <View key={mIdx} style={styles.mealItemBox}>
                          <View style={styles.mealItemTopRow}>
                            <View style={styles.mealTypePill}>
                              <Text style={styles.mealTypePillText}>{m.meal_type}</Text>
                            </View>
                            <Text style={styles.mealCalsText}>{m.calories} kcal</Text>
                          </View>

                          <Text style={styles.dishNameText}>{m.dish_name}</Text>

                          {/* Bulleted Ingredients */}
                          {m.ingredients && m.ingredients.length > 0 ? (
                            <View style={styles.ingredientsBox}>
                              {m.ingredients.map((ing, ingIdx) => (
                                <Text key={ingIdx} style={styles.ingredientBullet}>• {ing}</Text>
                              ))}
                            </View>
                          ) : m.description ? (
                            <Text style={styles.descriptionText}>{m.description}</Text>
                          ) : null}

                          <View style={styles.mealMacroRow}>
                            <Text style={styles.mealMacroText}>P: <Text style={{ color: colors.textPrimary }}>{m.protein}g</Text></Text>
                            <Text style={styles.mealMacroText}>C: <Text style={{ color: colors.textPrimary }}>{m.carbs}g</Text></Text>
                            <Text style={styles.mealMacroText}>F: <Text style={{ color: colors.textPrimary }}>{m.fat}g</Text></Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>

                  {/* Activate Button */}
                  <TouchableOpacity
                    style={styles.selectBtn}
                    onPress={() => handleChoosePlan(plan)}
                    disabled={isSelected}
                    activeOpacity={0.8}
                  >
                    {isSelected ? (
                      <ActivityIndicator color="#221803" />
                    ) : (
                      <Text style={styles.selectBtnText}>Activate This Meal Plan</Text>
                    )}
                  </TouchableOpacity>
                </View>
              );
            })}

            {/* Disclaimer Box */}
            <View style={styles.disclaimerBox}>
              <Text style={styles.disclaimerText}>
                <Text style={{ fontWeight: 'bold', color: colors.textSecondary }}>Disclaimer:</Text> Nutritional targets are for general guidance only. Consult a healthcare professional for clinical needs.
              </Text>
            </View>
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background || '#FAF7F2',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: colors.surface || '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: colors.border || '#E8E2D8',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIcon: {
    fontSize: 18,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
  },
  closeBtn: {
    padding: 6,
  },
  closeText: {
    color: colors.textSecondary || '#667766',
    fontSize: 18,
    fontWeight: 'bold',
  },
  loadingScroll: {
    padding: 24,
    alignItems: 'center',
  },
  glowIconWrapper: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderWidth: 1,
    borderColor: colors.primary || '#2E6B34',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    marginBottom: 16,
  },
  glowEmoji: {
    fontSize: 28,
  },
  loadingTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    textAlign: 'center',
    marginBottom: 6,
  },
  loadingSubtitle: {
    fontSize: 13,
    color: colors.textSecondary || '#667766',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 24,
  },
  progressContainer: {
    width: '100%',
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    marginBottom: 20,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  progressStepLbl: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    fontWeight: '600',
  },
  progressPercentLbl: {
    fontSize: 12,
    color: colors.primary || '#2E6B34',
    fontWeight: 'bold',
  },
  progressBarTrack: {
    height: 6,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 3,
  },
  stepsList: {
    width: '100%',
    gap: 10,
    marginBottom: 20,
  },
  stepItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    gap: 12,
  },
  stepItemActive: {
    borderColor: colors.primary || '#2E6B34',
    backgroundColor: colors.primaryLight || '#EDF4E8',
  },
  stepItemCompleted: {
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  stepStatusIcon: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkIcon: {
    color: colors.primary || '#2E6B34',
    fontWeight: 'bold',
    fontSize: 16,
  },
  pendingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.border || '#E8E2D8',
  },
  stepTextCol: {
    flex: 1,
  },
  stepTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepNumberBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  stepNumberText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary || '#2E6B34',
  },
  stepEmoji: {
    fontSize: 14,
  },
  stepTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary || '#667766',
  },
  stepTitleActive: {
    color: colors.primary || '#2E6B34',
    fontWeight: 'bold',
  },
  stepDetailText: {
    fontSize: 11,
    color: colors.textSecondary || '#667766',
    marginTop: 4,
    lineHeight: 15,
  },
  loadingFooterNote: {
    fontSize: 11,
    color: colors.textSecondary || '#667766',
    textAlign: 'center',
  },
  errorContainer: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  errorIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 8,
  },
  errorMsg: {
    fontSize: 13,
    color: colors.textSecondary || '#667766',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 24,
  },
  retryBtn: {
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 24,
    marginBottom: 12,
  },
  retryBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 14,
  },
  dismissBtn: {
    paddingVertical: 10,
  },
  dismissBtnText: {
    color: colors.textSecondary || '#667766',
    fontSize: 13,
  },
  scroll: {
    padding: 16,
    paddingBottom: 40,
  },
  screenHeader: {
    marginBottom: 16,
  },
  stepPill: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primaryLight || '#EDF4E8',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    marginBottom: 8,
  },
  stepPillText: {
    color: colors.primary || '#2E6B34',
    fontSize: 11,
    fontWeight: 'bold',
    textTransform: 'uppercase',
  },
  screenTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 4,
  },
  screenSubtitle: {
    fontSize: 13,
    color: colors.textSecondary || '#667766',
    lineHeight: 18,
  },
  planCard: {
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  planCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  planBadge: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  planBadgeText: {
    color: colors.primary || '#2E6B34',
    fontSize: 11,
    fontWeight: 'bold',
  },
  costBadge: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  costBadgeText: {
    color: colors.primary || '#2E6B34',
    fontSize: 11,
    fontWeight: 'bold',
  },
  planTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 4,
  },
  planTagline: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    lineHeight: 16,
    marginBottom: 14,
  },
  macroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 10,
    padding: 10,
    marginBottom: 16,
  },
  macroBox: {
    alignItems: 'center',
    flex: 1,
  },
  macroVal: {
    fontSize: 15,
    fontWeight: 'bold',
    marginBottom: 2,
  },
  macroLbl: {
    fontSize: 10,
    color: colors.textSecondary || '#667766',
  },
  breakdownHeader: {
    fontSize: 13,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 10,
  },
  mealsContainer: {
    gap: 10,
    marginBottom: 16,
  },
  mealItemBox: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  mealItemTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  mealTypePill: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
  },
  mealTypePillText: {
    color: colors.primary || '#2E6B34',
    fontSize: 11,
    fontWeight: 'bold',
  },
  mealCalsText: {
    color: colors.primary || '#2E6B34',
    fontSize: 11,
    fontWeight: 'bold',
  },
  dishNameText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 6,
  },
  ingredientsBox: {
    gap: 2,
    marginBottom: 8,
  },
  ingredientBullet: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    lineHeight: 16,
  },
  descriptionText: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    lineHeight: 16,
    marginBottom: 8,
  },
  mealMacroRow: {
    flexDirection: 'row',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border || '#E8E2D8',
    paddingTop: 6,
  },
  mealMacroText: {
    fontSize: 11,
    color: colors.textSecondary || '#667766',
  },
  selectBtn: {
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  selectBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  disclaimerBox: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    marginTop: 4,
  },
  disclaimerText: {
    fontSize: 11,
    color: colors.textSecondary || '#667766',
    lineHeight: 16,
  },
});
