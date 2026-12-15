import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors as appColors } from '../theme/colors';
import { spring, clamp01 } from '../motion/spring';

export function computeProShineFrame(t: number) {
  const safeT = Math.max(0, t);
  // 2.6s repeating shine cycle: 0.75s sweep + 1.85s rest
  const cycle = safeT % 2.6;
  const sweepT = clamp01(cycle / 0.75);
  const sheenProgress = spring(sweepT, 'soft', 0, 1);
  const translateX = -28 + sheenProgress * 76;
  const haloOpacity = 0.18 + 0.16 * Math.sin(safeT * Math.PI * 1.1);

  return {
    translateX,
    haloOpacity,
  };
}

interface MotionProBadgeProps {
  compact?: boolean;
}

export default function MotionProBadge({ compact = false }: MotionProBadgeProps) {
  const [t, setT] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const dt = 1 / 60;
    let current = 0;

    timerRef.current = setInterval(() => {
      current += dt;
      setT(current);
    }, 1000 / 60);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const frame = computeProShineFrame(t);

  return (
    <View
      style={[
        styles.outerHalo,
        { borderColor: `rgba(46, 107, 52, ${frame.haloOpacity.toFixed(2)})` },
      ]}
    >
      <View style={[styles.badge, compact && styles.badgeCompact]}>
        <View
          pointerEvents="none"
          style={[
            styles.sheenBand,
            { transform: [{ translateX: frame.translateX }, { rotate: '22deg' }] },
          ]}
        />
        <Text style={[styles.text, compact && styles.textCompact]}>PRO</Text>
      </View>
    </View>
  );
}

// outer = 10, pad = 2 => inner = 8
const styles = StyleSheet.create({
  outerHalo: {
    borderRadius: 10,
    padding: 2,
    borderWidth: 1,
  },
  badge: {
    backgroundColor: appColors.primary || '#2E6B34',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeCompact: {
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  sheenBand: {
    position: 'absolute',
    top: -6,
    bottom: -6,
    width: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
  },
  text: {
    color: appColors.textOnPrimary || '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  textCompact: {
    fontSize: 10,
    letterSpacing: 0.6,
  },
});
