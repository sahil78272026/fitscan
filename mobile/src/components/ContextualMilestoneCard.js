import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Path } from 'react-native-svg';
import { colors, typography, spacing, radius, shadows } from '../theme';
import { getActiveMilestones } from '../utils/personalizationEngine';

const DISMISSED_MILESTONES_KEY = 'fitscan_dismissed_milestones';

function getMilestoneDismissKey(m) {
  return `${m.id}:${m.subtitle || ''}`;
}

function CloseIcon({ size = 11, color = colors.textSecondary || '#667766' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M18 6L6 18M6 6l12 12" />
    </Svg>
  );
}

export default function ContextualMilestoneCard({
  adherenceStats,
  weightData,
  summary,
  userSettings,
  navigation,
}) {
  const [dismissedIds, setDismissedIds] = useState(new Set());
  const [storageLoaded, setStorageLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(DISMISSED_MILESTONES_KEY)
      .then((raw) => {
        if (!active) return;
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          setDismissedIds(new Set(parsed));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setStorageLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const milestones = getActiveMilestones({
    adherenceStats,
    weightData,
    summary,
    userSettings,
  });

  // Filter out any dismissed milestone
  const activeMilestones = milestones.filter(
    (m) => !dismissedIds.has(getMilestoneDismissKey(m)) && !dismissedIds.has(m.id)
  );

  if (!storageLoaded || activeMilestones.length === 0) return null;

  // Take the highest priority active milestone
  const current = activeMilestones[0];

  const handleDismiss = () => {
    const key = getMilestoneDismissKey(current);
    setDismissedIds((prev) => {
      const next = new Set(prev).add(key);
      AsyncStorage.setItem(
        DISMISSED_MILESTONES_KEY,
        JSON.stringify([...next])
      ).catch(() => {});
      return next;
    });
  };

  const isCelebration = current.variant === 'celebration' || current.variant === 'macro_success';

  return (
    <View style={[styles.card, isCelebration && styles.celebrationCard]}>
      <View style={styles.contentRow}>
        <View style={styles.iconBox}>
          <Text style={styles.iconText}>{current.icon}</Text>
        </View>

        <View style={styles.textCol}>
          <View style={styles.titleRow}>
            <Text style={styles.titleText}>{current.title}</Text>
            {isCelebration && <Text style={styles.badgeText}>UNLOCKED</Text>}
          </View>
          <Text style={styles.subtitleText}>{current.subtitle}</Text>

          {navigation && (
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => navigation.navigate('Progress')}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="View achievements and streak details"
            >
              <Text style={styles.actionBtnText}>View Achievements →</Text>
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity
          style={styles.dismissBtn}
          onPress={handleDismiss}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Dismiss milestone notification"
        >
          <CloseIcon size={11} color={colors.textSecondary || '#667766'} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: radius.lg || 16,
    padding: spacing.md || 12,
    marginBottom: spacing.md || 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    ...(shadows.sm || {}),
  },
  celebrationCard: {
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.25)',
    backgroundColor: colors.primaryLight || '#EDF4E8',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  iconText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary || '#2E6B34',
  },
  textCol: {
    flex: 1,
    paddingRight: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
    flexWrap: 'wrap',
  },
  titleText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.primary || '#2E6B34',
    backgroundColor: 'rgba(46, 107, 52, 0.12)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    letterSpacing: 0.5,
  },
  subtitleText: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    lineHeight: 16,
    marginBottom: 6,
  },
  actionBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  actionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary || '#2E6B34',
  },
  dismissBtn: {
    padding: 4,
  },
  dismissBtnText: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
  },
});
