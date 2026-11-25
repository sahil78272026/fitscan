import React from 'react';
import { StyleSheet, Text, View, TouchableOpacity } from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import { colors } from '../theme';

function SunIcon({ size = 18, color = colors.warning }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="4" stroke={color} strokeWidth="2" />
      <Path
        d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </Svg>
  );
}

function SunriseIcon({ size = 14, color = colors.textOnPrimary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2v6M4.93 10.93l1.41 1.41M19.07 10.93l-1.41 1.41M2 18h20M12 11a4 4 0 00-4 4h8a4 4 0 00-4-4zM8 6l4-4 4 4"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function LightbulbIcon({ size = 14, color = colors.primary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M9 18h6M10 22h4M12 2a7 7 0 00-7 7c0 2.5 1.5 4.5 3 6h8c1.5-1.5 3-3.5 3-6a7 7 0 00-7-7z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CloseIcon({ size = 12, color = colors.textSecondary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 6L6 18M6 6l12 12"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export default function MorningBriefingCard({ briefingData, onDismiss, onLogBreakfast }) {
  if (!briefingData || !briefingData.briefing) return null;

  const { greeting, status_badge, feedback, improvements, focus_today } = briefingData.briefing;

  const getBadgeStyle = (badge) => {
    const b = (badge || '').toLowerCase();
    if (b.includes('target')) return styles.badgeSuccess;
    if (b.includes('protein')) return styles.badgeWarning;
    if (b.includes('surplus')) return styles.badgeAlert;
    return styles.badgeInfo;
  };

  const getBadgeTextStyle = (badge) => {
    const b = (badge || '').toLowerCase();
    if (b.includes('target')) return styles.badgeTextSuccess;
    if (b.includes('protein')) return styles.badgeTextWarning;
    if (b.includes('surplus')) return styles.badgeTextAlert;
    return styles.badgeTextInfo;
  };

  return (
    <View style={styles.card}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.greetingRow}>
          <View style={styles.sunIconContainer}>
            <SunIcon size={18} color={colors.warning} />
          </View>
          <View style={styles.titleContainer}>
            <Text style={styles.greetingText}>{greeting ? greeting.replace(/\u2600\uFE0F|\u2600/g, '').trim() : 'Good morning'}</Text>
            <Text style={styles.subGreetingText}>Yesterday's Recap & Today's Tips</Text>
          </View>
        </View>

        <View style={styles.headerRight}>
          {status_badge ? (
            <View style={[styles.badge, getBadgeStyle(status_badge)]}>
              <Text style={[styles.badgeText, getBadgeTextStyle(status_badge)]}>
                {status_badge}
              </Text>
            </View>
          ) : null}

          {onDismiss && (
            <TouchableOpacity
              style={styles.dismissBtn}
              onPress={onDismiss}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <CloseIcon size={12} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Feedback Body */}
      {feedback ? (
        <View style={styles.feedbackContainer}>
          <Text style={styles.feedbackText}>{feedback}</Text>
        </View>
      ) : null}

      {/* Improvements List */}
      {improvements && improvements.length > 0 ? (
        <View style={styles.improvementsBox}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
            <LightbulbIcon size={14} color={colors.primary} />
            <Text style={styles.improvementsTitle}>Today's Improvements:</Text>
          </View>
          {improvements.map((tip, idx) => (
            <Text key={idx} style={styles.improvementItem}>
              • {tip}
            </Text>
          ))}
        </View>
      ) : null}

      {/* Footer */}
      <View style={styles.footer}>
        {focus_today ? (
          <Text style={styles.focusText}>
            <Text style={styles.focusLabel}>Target Focus: </Text>
            {focus_today}
          </Text>
        ) : <View style={{ flex: 1 }} />}

        {onLogBreakfast && (
          <TouchableOpacity style={styles.actionBtn} onPress={onLogBreakfast}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <SunriseIcon size={13} color={colors.textOnPrimary} />
              <Text style={styles.actionBtnText}>Log Breakfast</Text>
            </View>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    shadowColor: '#1A241A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  sunIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: colors.warningSubtle,
    borderWidth: 1,
    borderColor: 'rgba(223, 160, 53, 0.30)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  sunIcon: {
    fontSize: 18,
  },
  titleContainer: {
    flex: 1,
  },
  greetingText: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  subGreetingText: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  badgeSuccess: {
    backgroundColor: colors.successSubtle,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  badgeTextSuccess: {
    color: colors.success,
  },
  badgeWarning: {
    backgroundColor: colors.warningSubtle,
    borderWidth: 1,
    borderColor: 'rgba(223, 160, 53, 0.35)',
  },
  badgeTextWarning: {
    color: colors.warning,
  },
  badgeAlert: {
    backgroundColor: colors.dangerSubtle,
    borderWidth: 1,
    borderColor: 'rgba(217, 93, 78, 0.35)',
  },
  badgeTextAlert: {
    color: colors.danger,
  },
  badgeInfo: {
    backgroundColor: colors.infoSubtle,
    borderWidth: 1,
    borderColor: 'rgba(59, 130, 196, 0.35)',
  },
  badgeTextInfo: {
    color: colors.info,
  },
  dismissBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dismissBtnText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: 'bold',
  },
  feedbackContainer: {
    backgroundColor: colors.surfaceElevated,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    padding: 10,
    borderRadius: 6,
    marginBottom: 10,
  },
  feedbackText: {
    color: colors.textPrimary,
    fontSize: 13,
    lineHeight: 18,
  },
  improvementsBox: {
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: 8,
    borderStyle: 'dashed',
    padding: 10,
    marginBottom: 10,
  },
  improvementsTitle: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  improvementItem: {
    color: colors.textPrimary,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 4,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: 8,
    gap: 8,
  },
  focusText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  focusLabel: {
    color: colors.primary,
    fontWeight: '700',
  },
  actionBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  actionBtnText: {
    color: colors.textOnPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
});
