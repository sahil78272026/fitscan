import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { colors, typography } from '../theme';
import { ScreenHeader } from '../components/ui';
import { getAdherenceStats } from '../services/api';
import useSubscription from '../hooks/useSubscription';
import AdherenceCard from '../components/AdherenceCard';

export default function StreakScreen({ navigation }) {
  const { hasAccess, handleApiError, openUpgradeModal } = useSubscription();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadStats = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getAdherenceStats();
      setStats(res);
    } catch (err) {
      handleApiError(err);
      console.warn('StreakScreen load error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [handleApiError]);

  useFocusEffect(
    useCallback(() => {
      loadStats();
    }, [loadStats])
  );

  if (loading && !refreshing) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <ScreenHeader
          title="Streak & Achievements"
          onBack={() => (navigation?.canGoBack?.() ? navigation.goBack() : navigation.navigate('MainApp'))}
        />
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={colors.primary || '#2E6B34'} />
          <Text style={styles.loaderText}>Loading Streak Stats...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <ScreenHeader
        title="Streak & Achievements"
        onBack={() => (navigation?.canGoBack?.() ? navigation.goBack() : navigation.navigate('MainApp'))}
      />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadStats();
            }}
            tintColor={colors.primary || '#2E6B34'}
          />
        }
      >
        {!hasAccess && (
          <View style={styles.upgradeCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.upgradeCardTitle}>Unlock Full Streak Tracking</Text>
              <Text style={styles.upgradeCardSub}>
                Subscribe to CoreControl Pro to log meals and keep your daily streak active.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.upgradeCardBtn}
              onPress={() =>
                openUpgradeModal(
                  'Upgrade to CoreControl Pro to log meals and keep your daily streak active.'
                )
              }
              activeOpacity={0.85}
            >
              <Text style={styles.upgradeCardBtnText}>Upgrade to Pro</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Main Adherence & Badges Card */}
        <AdherenceCard stats={stats} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background || '#FAF7F2',
  },
  loader: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loaderText: {
    color: colors.textSecondary || '#667766',
    fontSize: typography?.sizes?.sm || 14,
    marginTop: 10,
  },
  scroll: {
    padding: 16,
    paddingBottom: 48,
  },
  upgradeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  upgradeCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
  },
  upgradeCardSub: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    marginTop: 2,
  },
  upgradeCardBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.primary || '#2E6B34',
    justifyContent: 'center',
    alignItems: 'center',
  },
  upgradeCardBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textOnPrimary || '#FFFFFF',
  },
});
