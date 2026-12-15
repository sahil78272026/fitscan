import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors, shadows } from '../theme';

function CrownIcon({ size = 30, color = colors.primary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 18h18v2H3v-2zm0-2l2-9 4.5 4L12 5l2.5 6L19 7l2 9H3z"
        fill={color}
      />
    </Svg>
  );
}

function CheckIcon({ size = 16, color = colors.primary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20 6L9 17l-5-5"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const PRO_BENEFITS = [
  {
    title: 'Snap & Log in 3 Seconds',
    desc: 'Photo or text to instant calories & macros.',
  },
  {
    title: 'Hit Your Protein & Calorie Goals',
    desc: 'Smart portion tracking built for real results.',
  },
  {
    title: 'Meals Tailored to Your Budget',
    desc: 'Indian & global plans that adapt as you progress.',
  },
  {
    title: 'Never Lose Your Streak',
    desc: 'Full meal history, reminders, and progress insights.',
  },
];

export default function ProCelebrationModal({ visible, onDismiss }) {
  const pulseAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return undefined;
    pulseAnim.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1200,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 0,
          duration: 1200,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [visible, pulseAnim]);

  if (!visible) return null;

  const flareScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.24],
  });
  const flareOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.55, 0.12],
  });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDismiss}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            <View style={styles.flareWrap}>
              <Animated.View
                style={[
                  styles.flareRing,
                  {
                    transform: [{ scale: flareScale }],
                    opacity: flareOpacity,
                  },
                ]}
              />
              <View style={styles.crownCircle}>
                <CrownIcon size={32} color={colors.primary} />
              </View>
            </View>

            <View style={styles.congratsPill}>
              <Text style={styles.congratsPillText}>CONGRATULATIONS</Text>
            </View>

            <Text style={styles.title}>Welcome to CoreControl Pro</Text>
            <Text style={styles.subtitle}>
              You're all set. Here is what you can do now:
            </Text>

            <View style={styles.benefitsCard}>
              {PRO_BENEFITS.map((item) => (
                <View key={item.title} style={styles.benefitRow}>
                  <View style={styles.benefitCheck}>
                    <CheckIcon size={15} color={colors.primary} />
                  </View>
                  <View style={styles.benefitTextCol}>
                    <Text style={styles.benefitTitle}>{item.title}</Text>
                    <Text style={styles.benefitDesc}>{item.desc}</Text>
                  </View>
                </View>
              ))}
            </View>

            <TouchableOpacity
              style={styles.ctaBtn}
              onPress={onDismiss}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Start Exploring Pro"
            >
              <Text style={styles.ctaBtnText}>Start Exploring Pro</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 36, 26, 0.56)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '88%',
    backgroundColor: colors.background || '#F7F3ED',
    borderRadius: 24,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.28)',
    ...shadows.elevated,
  },
  scrollContent: {
    alignItems: 'center',
  },
  flareWrap: {
    width: 92,
    height: 92,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  flareRing: {
    position: 'absolute',
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderWidth: 2,
    borderColor: colors.primary || '#2E6B34',
  },
  crownCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderWidth: 2,
    borderColor: colors.primary || '#2E6B34',
    justifyContent: 'center',
    alignItems: 'center',
  },
  congratsPill: {
    backgroundColor: colors.primary || '#2E6B34',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 10,
  },
  congratsPillText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary || '#1A241A',
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    color: colors.textSecondary || '#667766',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 16,
  },
  benefitsCard: {
    width: '100%',
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    marginBottom: 18,
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  benefitCheck: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: colors.primaryLight || '#EDF4E8',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 2,
  },
  benefitTextCol: {
    flex: 1,
  },
  benefitTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 2,
  },
  benefitDesc: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    lineHeight: 17,
  },
  ctaBtn: {
    width: '100%',
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: colors.primary || '#2E6B34',
    justifyContent: 'center',
    alignItems: 'center',
  },
  ctaBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
