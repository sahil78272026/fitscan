import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
} from 'react-native';
import { colors, typography, radius, spacing } from '../../theme';

/**
 * Universal Badge / Pill primitive for FitScan mobile.
 * Provides status, macro tags (protein, carbs, fat), and interactive chip toggles.
 * Enforces strict >= 11dp font size floor and >= 48dp touch target when interactive.
 *
 * @param {string|React.ReactNode} label - Badge text or element
 * @param {string|React.ReactNode} [icon] - Leading icon or emoji
 * @param {'neutral'|'primary'|'protein'|'carbs'|'fat'|'success'|'warning'|'danger'|'info'} [variant='neutral']
 * @param {'sm'|'md'|'lg'} [size='md'] - Size variant (all enforce >= 11dp font)
 * @param {() => void} [onPress] - If provided, wraps in pressable chip with hitSlop >= 48dp
 * @param {boolean} [selected=false] - For filter chips, highlights active border
 * @param {object} [style] - Custom outer container style
 * @param {object} [textStyle] - Custom text style
 * @param {string} [accessibilityLabel] - Screen reader label
 * @param {object|number} [hitSlop] - Optional custom touch expansion override
 */
const BADGE_HIT_SLOP = {
  sm: { top: 14, bottom: 14, left: 12, right: 12 },
  md: { top: 12, bottom: 12, left: 10, right: 10 },
  lg: { top: 10, bottom: 10, left: 8, right: 8 },
};

export function Badge({
  label,
  icon,
  variant = 'neutral',
  size = 'md',
  onPress,
  selected = false,
  style,
  textStyle,
  accessibilityLabel,
  testID,
  hitSlop: customHitSlop,
  ...props
}) {
  const containerStyles = [
    styles.base,
    styles[`size_${size}`],
    styles[`variant_${variant}`],
    selected && styles.selectedBorder,
    style,
  ];

  const labelStyles = [
    styles.label,
    styles[`labelSize_${size}`],
    styles[`labelVariant_${variant}`],
    textStyle,
  ];

  const content = (
    <View style={styles.contentRow}>
      {Boolean(icon) ? (
        <View style={styles.iconContainer}>
          {typeof icon === 'string' ? (
            <Text style={styles.iconText}>{icon}</Text>
          ) : (
            icon
          )}
        </View>
      ) : null}
      {(typeof label === 'string' || typeof label === 'number') ? (
        <Text style={labelStyles} numberOfLines={1} maxFontSizeMultiplier={1.15}>
          {label}
        </Text>
      ) : (
        label != null ? label : null
      )}
    </View>
  );

  if (onPress) {
    const effectiveHitSlop = customHitSlop !== undefined
      ? customHitSlop
      : (BADGE_HIT_SLOP[size] || BADGE_HIT_SLOP.md);

    return (
      <TouchableOpacity
        style={containerStyles}
        onPress={onPress}
        activeOpacity={0.75}
        hitSlop={effectiveHitSlop}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || ((typeof label === 'string' || typeof label === 'number') ? String(label) : undefined)}
        accessibilityState={{ selected }}
        testID={testID}
        {...props}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return (
    <View style={containerStyles} testID={testID} {...props}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.full || 9999,
    borderWidth: 1,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    alignItems: 'center',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedBorder: {
    borderColor: colors.primary || '#2E6B34',
    borderWidth: 1.5,
  },

  // Sizes: strictly maintain >= 11dp font floor and guaranteed min bounding box
  size_sm: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    minHeight: 22,
    minWidth: 24,
  },
  size_md: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    minHeight: 26,
    minWidth: 28,
  },
  size_lg: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    minHeight: 30,
    minWidth: 32,
  },

  // Color variants
  variant_neutral: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderColor: colors.border || '#E8E2D8',
  },
  variant_primary: {
    backgroundColor: colors.primaryLight || colors.surfaceSoft || '#EDF4E8',
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  variant_protein: {
    backgroundColor: colors.proteinSubtle || '#FCEBE8',
    borderColor: 'rgba(217, 93, 78, 0.25)',
  },
  variant_carbs: {
    backgroundColor: colors.carbsSubtle || '#EBF3FA',
    borderColor: 'rgba(59, 130, 196, 0.25)',
  },
  variant_fat: {
    backgroundColor: colors.fatSubtle || '#FCF6E8',
    borderColor: 'rgba(223, 160, 53, 0.25)',
  },
  variant_success: {
    backgroundColor: colors.successSubtle || '#EDF4E8',
    borderColor: 'rgba(46, 107, 52, 0.25)',
  },
  variant_warning: {
    backgroundColor: colors.warningSubtle || '#FCF6E8',
    borderColor: 'rgba(223, 160, 53, 0.25)',
  },
  variant_danger: {
    backgroundColor: colors.dangerSubtle || '#FCEBE8',
    borderColor: 'rgba(217, 93, 78, 0.25)',
  },
  variant_info: {
    backgroundColor: colors.infoSubtle || '#EBF3FA',
    borderColor: 'rgba(59, 130, 196, 0.25)',
  },

  // Labels
  label: {
    fontWeight: '600',
    textAlign: 'center',
  },
  labelSize_sm: {
    fontSize: typography?.sizes?.xs || 11, // Strict floor
  },
  labelSize_md: {
    fontSize: 12,
  },
  labelSize_lg: {
    fontSize: typography?.sizes?.sm || 13,
  },

  labelVariant_neutral: {
    color: colors.textSecondary || '#667766',
  },
  labelVariant_primary: {
    color: colors.primary || '#2E6B34',
  },
  labelVariant_protein: {
    color: colors.protein || '#D95D4E',
  },
  labelVariant_carbs: {
    color: colors.carbs || '#3B82C4',
  },
  labelVariant_fat: {
    color: colors.fatText || colors.fat || '#DFA035',
  },
  labelVariant_success: {
    color: colors.success || '#2E6B34',
  },
  labelVariant_warning: {
    color: colors.warning || '#DFA035',
  },
  labelVariant_danger: {
    color: colors.dangerText || colors.danger || '#D95D4E',
  },
  labelVariant_info: {
    color: colors.info || '#3B82C4',
  },

  // Icon
  iconContainer: {
    marginRight: 4,
  },
  iconText: {
    fontSize: 12,
  },
});

export default Badge;
