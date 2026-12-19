import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Image,
  LayoutAnimation,
  Platform,
  UIManager,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors, typography, spacing, radius, shadows } from '../theme';
import { Badge } from './ui/Badge';
import { formatPortion } from '../utils/formatPortion';
import PortionEditModal from './PortionEditModal';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

function CloseIcon({ size = 11, color = colors.dangerText || '#E57453' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M18 6L6 18M6 6l12 12" />
    </Svg>
  );
}

const MEAL_TYPE_COLORS = {
  breakfast: colors.accentAmber,
  lunch: colors.hydrationSky,
  dinner: colors.streakPurple,
  snack: colors.primary,
};

export function getMealPriority(meal) {
  if (meal?.criticality) {
    const c = String(meal.criticality).toLowerCase();
    if (c === 'high') return { label: 'Key Recovery', variant: 'primary' };
    if (c === 'low') return { label: 'Light Fuel', variant: 'neutral' };
    return { label: 'Core Staple', variant: 'protein' };
  }
  const type = (meal?.meal_type || '').toLowerCase();
  const protein = Number(meal?.total_protein || meal?.protein || 0);
  const calories = Number(meal?.total_calories || meal?.calories || 0);

  if (type === 'dinner' || protein >= 35 || calories >= 550) {
    return { label: 'Key Recovery', variant: 'primary' };
  }
  if (type === 'snack' || calories < 300) {
    return { label: 'Light Snack', variant: 'neutral' };
  }
  return { label: 'Balanced', variant: 'protein' };
}

const MEAL_TYPES = ['breakfast', 'lunch', 'snack', 'dinner'];

function MealCard({
  meal,
  isToday = true,
  onDelete,
  onPreviewImage,
  onUpdateItemPortion,
  onUpdateMealType,
  defaultExpanded = false,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [localUri, setLocalUri] = useState(null);
  const [editingItem, setEditingItem] = useState(null);
  const [updatingType, setUpdatingType] = useState(false);

  useEffect(() => {
    let isMounted = true;
    if (!meal?.image_url && meal?.id) {
      AsyncStorage.getItem(`fitscan_local_meal_img_${meal.id}`)
        .then((uri) => {
          if (isMounted && uri) setLocalUri(uri);
        })
        .catch(() => {});
    }
    return () => {
      isMounted = false;
    };
  }, [meal?.image_url, meal?.id]);

  if (!meal) return null;

  const activeImageUrl = meal.image_url || localUri;
  const mealTypeKey = (meal.meal_type || 'lunch').toLowerCase();
  const categoryColor = MEAL_TYPE_COLORS[mealTypeKey] || colors.primary;

  const dateVal = meal.logged_at || meal.created_at;
  let mealTimeStr = '';
  if (dateVal) {
    const d = new Date(dateVal);
    if (!isNaN(d.getTime())) {
      mealTimeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
    }
  }

  const priority = getMealPriority(meal);

  const protein = Math.max(0, Number(meal.total_protein || meal.protein || 0));
  const carbs = Math.max(0, Number(meal.total_carbs || meal.carbs || 0));
  const fat = Math.max(0, Number(meal.total_fat || meal.fat || 0));

  // Calculate caloric proportions for 4dp macro ratio track
  const proteinCals = protein * 4;
  const carbsCals = carbs * 4;
  const fatCals = fat * 9;
  const totalMacroCals = proteinCals + carbsCals + fatCals;

  const proteinFlex = totalMacroCals > 0 ? Math.max(0.08, proteinCals / totalMacroCals) : 1;
  const carbsFlex = totalMacroCals > 0 ? Math.max(0.08, carbsCals / totalMacroCals) : 1;
  const fatFlex = totalMacroCals > 0 ? Math.max(0.08, fatCals / totalMacroCals) : 1;

  const toggleExpand = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded(!expanded);
  };

  const foodItems = Array.isArray(meal.food_items) ? meal.food_items : [];

  return (
    <View style={[styles.card, { borderLeftColor: categoryColor }]}>
      <View style={styles.cardHeaderArea}>
        <View style={styles.topRow}>
          <TouchableOpacity
            activeOpacity={0.88}
            onPress={toggleExpand}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
            accessibilityRole="button"
            accessibilityLabel={`${meal.meal_type || 'Meal'} card, tap to ${expanded ? 'collapse' : 'expand'}`}
          >
            {/* Left: Thumbnail / Minimalist Type Badge */}
            {activeImageUrl ? (
              <TouchableOpacity
                onPress={(e) => {
                  e.stopPropagation();
                  if (onPreviewImage) onPreviewImage(activeImageUrl);
                }}
                activeOpacity={0.8}
                style={styles.thumbWrapper}
                accessibilityRole="button"
                accessibilityLabel="View full meal photo"
              >
                <Image source={{ uri: activeImageUrl }} style={styles.thumb} resizeMode="cover" />
                <View style={styles.zoomBadge}>
                  <Text style={styles.zoomBadgeText}>VIEW</Text>
                </View>
              </TouchableOpacity>
            ) : (
              <View style={[styles.typeBadgePlaceholder, { borderColor: `${categoryColor}44` }]}>
                <Text style={[styles.typeBadgeLetter, { color: categoryColor }]}>
                  {mealTypeKey.charAt(0).toUpperCase()}
                </Text>
              </View>
            )}

            {/* Center Info */}
            <View style={styles.mainInfo}>
              <View style={styles.badgeRow}>
                <Badge
                  label={(meal.meal_type || 'MEAL').toUpperCase()}
                  variant="primary"
                  size="sm"
                />
                <Badge
                  label={priority.label}
                  variant={priority.variant}
                  size="sm"
                />
                {mealTimeStr ? <Text style={styles.timeText}>• {mealTimeStr}</Text> : null}
              </View>

              <Text style={styles.rawInputText} numberOfLines={expanded ? undefined : 2}>
                {meal.raw_input || 'Logged Meal'}
              </Text>

              <View style={styles.macroPillsRow}>
                <Text style={styles.macroPillProtein}>P: {protein}g</Text>
                <Text style={styles.macroDivider}>·</Text>
                <Text style={styles.macroPillCarbs}>C: {carbs}g</Text>
                <Text style={styles.macroDivider}>·</Text>
                <Text style={styles.macroPillFat}>F: {fat}g</Text>
              </View>
            </View>
          </TouchableOpacity>

          {/* Right: Calories & Actions (sibling so iOS never swallows delete tap) */}
          <View style={styles.rightCol}>
            <Text style={styles.calorieNumber}>{meal.total_calories || meal.calories || 0}</Text>
            <Text style={styles.calorieUnit}>kcal</Text>

            <View style={styles.actionIconRow}>
              {isToday && onDelete && (
                <TouchableOpacity
                  onPress={() => onDelete(meal.id)}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete meal ${meal.raw_input || ''}`}
                  style={styles.deleteBtn}
                >
                  <CloseIcon size={11} color={colors.dangerText || '#E57453'} />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={toggleExpand}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={expanded ? 'Collapse meal' : 'Expand meal'}
              >
                <Text style={styles.expandChevron}>{expanded ? '▲' : '▼'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* 4dp Macro Ratio Track */}
        <View style={styles.macroRatioBarContainer}>
          <View style={[styles.macroBarSegment, { flex: proteinFlex, backgroundColor: colors.protein }]} />
          <View style={styles.macroBarGap} />
          <View style={[styles.macroBarSegment, { flex: carbsFlex, backgroundColor: colors.carbs }]} />
          <View style={styles.macroBarGap} />
          <View style={[styles.macroBarSegment, { flex: fatFlex, backgroundColor: colors.fat }]} />
        </View>
      </View>

      {/* Accordion Expanded Body */}
      {expanded && (
        <View style={styles.expandedBody}>
          {/* Update Meal Type Strip — outer 16 - pad 4 = inner 12 */}
          {onUpdateMealType && (
            <View style={styles.mealTypeEditRow}>
              <Text style={styles.mealTypeEditLabel}>MEAL TYPE</Text>
              <View style={styles.mealTypeTrack}>
                {MEAL_TYPES.map((t) => {
                  const isActive = mealTypeKey === t;
                  return (
                    <TouchableOpacity
                      key={t}
                      style={[styles.mealTypePill, isActive && styles.mealTypePillActive]}
                      disabled={updatingType || isActive}
                      onPress={async () => {
                        setUpdatingType(true);
                        try {
                          await onUpdateMealType(meal.id, t);
                        } finally {
                          setUpdatingType(false);
                        }
                      }}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isActive }}
                      accessibilityLabel={`Change meal type to ${t}`}
                    >
                      <Text style={[styles.mealTypePillText, isActive && styles.mealTypePillTextActive]}>
                        {t.charAt(0).toUpperCase() + t.slice(1)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* Prominent Image Banner */}
          {activeImageUrl ? (
            <TouchableOpacity
              onPress={() => onPreviewImage && onPreviewImage(activeImageUrl)}
              activeOpacity={0.9}
              style={styles.imageBannerContainer}
              accessibilityRole="button"
              accessibilityLabel="View enlarged meal photo"
            >
              <Image source={{ uri: activeImageUrl }} style={styles.imageBanner} resizeMode="cover" />
              <View style={styles.imageBannerOverlay}>
                <Text style={styles.imageBannerText}>Tap to enlarge photo</Text>
              </View>
            </TouchableOpacity>
          ) : null}

          {/* Itemized Food Items Breakdown */}
          {foodItems.length > 0 && (
            <View style={styles.foodItemsBox}>
              <View style={styles.foodItemsHeader}>
                <Text style={styles.foodItemsHeaderTitle}>ITEMIZED FOOD BREAKDOWN</Text>
                <Text style={styles.foodItemsCount}>
                  {foodItems.length} {foodItems.length === 1 ? 'item' : 'items'}
                </Text>
              </View>

              {foodItems.map((item, idx) => {
                const portionLabel = formatPortion(item.quantity, item.unit);
                return (
                  <View key={item.id || idx} style={styles.foodItemRow}>
                    <View style={styles.foodItemLeft}>
                      <View style={styles.foodItemNameRow}>
                        <Text style={styles.foodItemName} numberOfLines={1}>
                          {item.name}
                        </Text>
                        {portionLabel ? (
                          onUpdateItemPortion && item.id ? (
                            <TouchableOpacity
                              onPress={() => setEditingItem(item)}
                              activeOpacity={0.7}
                              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                              accessibilityRole="button"
                              accessibilityLabel={`Edit portion for ${item.name}`}
                            >
                              <Text style={[styles.foodItemPortion, styles.foodItemPortionEditable]} numberOfLines={1}>
                                {portionLabel} ✎
                              </Text>
                            </TouchableOpacity>
                          ) : (
                            <Text style={styles.foodItemPortion} numberOfLines={1}>
                              {portionLabel}
                            </Text>
                          )
                        ) : null}
                      </View>
                      <Text style={styles.foodItemMacros}>
                        P: {item.protein || 0}g · C: {item.carbs || 0}g · F: {item.fat || 0}g
                      </Text>
                    </View>
                    <Text style={styles.foodItemCals}>{item.calories} kcal</Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}

      <PortionEditModal
        visible={!!editingItem}
        mealId={meal.id}
        item={editingItem}
        onClose={() => setEditingItem(null)}
        onSave={onUpdateItemPortion}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md || 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: spacing.sm || 8,
    overflow: 'hidden',
  },
  cardHeaderArea: {
    padding: spacing.md || 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  thumbWrapper: {
    position: 'relative',
    marginRight: spacing.sm || 8,
  },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: radius.sm || 8,
    backgroundColor: colors.surface,
  },
  zoomBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    backgroundColor: colors.surfaceOverlay,
    borderRadius: 8,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  zoomBadgeText: {
    fontSize: 9,
  },
  iconPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: radius.sm || 8,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm || 8,
  },
  iconPlaceholderText: {
    fontSize: 22,
  },
  mainInfo: {
    flex: 1,
    paddingRight: spacing.xs || 4,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
    marginBottom: 4,
  },
  timeText: {
    fontSize: 11,
    color: colors.textSecondary,
    marginLeft: 2,
  },
  rawInputText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: 4,
    lineHeight: 18,
  },
  macroPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  macroPillProtein: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.proteinText || colors.protein,
  },
  macroPillCarbs: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.carbsText || colors.carbs,
  },
  macroPillFat: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.fatText || colors.fat,
  },
  macroDivider: {
    fontSize: 10,
    color: colors.textTertiary,
  },
  rightCol: {
    alignItems: 'flex-end',
    minWidth: 64,
  },
  calorieNumber: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.primary,
  },
  calorieUnit: {
    fontSize: 10,
    color: colors.textSecondary,
  },
  actionIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 8,
  },
  deleteBtn: {
    padding: 4,
    borderRadius: 4,
    backgroundColor: colors.dangerSubtle,
  },
  deleteBtnText: {
    fontSize: 11,
    color: colors.dangerText,
    fontWeight: '700',
  },
  expandChevron: {
    fontSize: 10,
    color: colors.textSecondary,
  },
  macroRatioBarContainer: {
    flexDirection: 'row',
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderSubtle,
    marginTop: 10,
    overflow: 'hidden',
  },
  macroBarSegment: {
    height: 4,
    borderRadius: 1,
  },
  macroBarGap: {
    width: 2,
    backgroundColor: 'transparent',
  },
  expandedBody: {
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    padding: spacing.sm || 8,
    backgroundColor: colors.surface,
  },
  imageBannerContainer: {
    width: '100%',
    height: 150,
    borderRadius: radius.sm || 8,
    overflow: 'hidden',
    position: 'relative',
    marginBottom: spacing.sm || 8,
  },
  imageBanner: {
    width: '100%',
    height: '100%',
  },
  imageBannerOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(24, 38, 25, 0.65)',
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  imageBannerText: {
    fontSize: 11,
    color: colors.textOnPrimary,
    textAlign: 'center',
    fontWeight: '600',
  },
  foodItemsBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm || 8,
    padding: spacing.sm || 8,
  },
  foodItemsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  foodItemsHeaderTitle: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  foodItemsCount: {
    fontSize: 10,
    color: colors.textSecondary,
  },
  foodItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  foodItemLeft: {
    flex: 1,
    marginRight: 8,
  },
  foodItemNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  foodItemName: {
    flexShrink: 1,
    fontSize: 12,
    color: colors.textPrimary,
    fontWeight: '500',
  },
  foodItemPortion: {
    flexShrink: 0,
    fontSize: 10.5,
    color: colors.textSecondary,
    fontWeight: '600',
    backgroundColor: 'rgba(148, 163, 184, 0.14)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    overflow: 'hidden',
  },
  foodItemPortionEditable: {
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    color: colors.primary || '#10B981',
  },
  foodItemMacros: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1,
  },
  foodItemCals: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  mealTypeEditRow: {
    marginBottom: 10,
  },
  mealTypeEditLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: colors.textSecondary,
    marginBottom: 6,
  },
  mealTypeTrack: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 16,
    padding: 4, // outer 16 - pad 4 = inner 12
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  mealTypePill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealTypePillActive: {
    backgroundColor: colors.primary,
  },
  mealTypePillText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  mealTypePillTextActive: {
    color: colors.textOnPrimary,
    fontWeight: '700',
  },
});

export default React.memo(MealCard);
