import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { radii, innerRadius, spacing } from '../theme/tokens';
import { colors as appColors } from '../theme/colors';
import { spring, clamp01 } from '../motion/spring';

const colors = {
  bg: appColors.background,
  surface: appColors.surface,
  raised: appColors.surfaceElevated,
  raised2: appColors.surfaceActive,
  border: appColors.border,
  text: appColors.textPrimary,
  text2: appColors.textSecondary,
  accent: appColors.primary,
};

const FITNESS_MESSAGES = [
  'Fuel consistency beats perfection.',
  'Small daily protein wins compound.',
  'Hydrate, hit your macros, recover strong.',
  'Every logged meal sharpens your baseline.',
  'Strength is built in the kitchen and the gym.',
];

const CARD_OUTER_R = radii.xl; // 24
const CARD_PAD = spacing.lg; // 16
// inner = 24 - 16 = 8
const CARD_INNER_R = innerRadius(CARD_OUTER_R, CARD_PAD);

export function computeLoaderFrame(t: number, fadingOut: boolean, fadeT: number) {
  const safeT = Math.max(0, t);
  const enterOpacity = clamp01(spring(safeT, 'soft', 0, 1));
  const enterScale = spring(safeT, 'settle', 0.94, 1);

  const exitOpacity = fadingOut ? clamp01(spring(fadeT, 'soft', 1, 0)) : 1;
  const exitScale = fadingOut ? spring(fadeT, 'settle', 1, 0.96) : 1;

  // Continuous smooth ring rotation & breathing pulse
  const rotationDeg = (safeT * 210) % 360;
  const haloOpacity = 0.16 + 0.16 * Math.sin(safeT * Math.PI * 1.4);

  return {
    opacity: enterOpacity * exitOpacity,
    scale: fadingOut ? exitScale : enterScale,
    rotationDeg,
    haloOpacity,
  };
}

interface MotionLoadingOverlayProps {
  visible: boolean;
  seed?: number;
}

export function MotionLoadingOverlay({ visible, seed = 0 }: MotionLoadingOverlayProps) {
  const [mounted, setMounted] = useState(visible);
  const [fadingOut, setFadingOut] = useState(false);
  const [t, setT] = useState(0);
  const [fadeT, setFadeT] = useState(0);
  const loopRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fadeRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const message = useMemo(
    () => FITNESS_MESSAGES[Math.abs(seed) % FITNESS_MESSAGES.length],
    [seed]
  );

  useEffect(() => {
    if (visible) {
      setMounted(true);
      setFadingOut(false);
      setFadeT(0);
      if (fadeRef.current) {
        clearInterval(fadeRef.current);
        fadeRef.current = null;
      }
      if (!loopRef.current) {
        let cur = 0;
        loopRef.current = setInterval(() => {
          cur += 1 / 60;
          setT(cur);
        }, 1000 / 60);
      }
    } else if (mounted) {
      setFadingOut(true);
      let ft = 0;
      if (fadeRef.current) clearInterval(fadeRef.current);
      fadeRef.current = setInterval(() => {
        ft = Math.min(0.32, ft + 1 / 60);
        setFadeT(ft);
        if (ft >= 0.32) {
          if (fadeRef.current) {
            clearInterval(fadeRef.current);
            fadeRef.current = null;
          }
          if (loopRef.current) {
            clearInterval(loopRef.current);
            loopRef.current = null;
          }
          setMounted(false);
          setFadingOut(false);
        }
      }, 1000 / 60);
    }
  }, [visible, mounted]);

  useEffect(() => {
    return () => {
      if (loopRef.current) clearInterval(loopRef.current);
      if (fadeRef.current) clearInterval(fadeRef.current);
    };
  }, []);

  if (!mounted) return null;

  const frame = computeLoaderFrame(t, fadingOut, fadeT);
  const ringSize = 64;
  const strokeW = 3.5;
  const r = (ringSize - strokeW * 2) / 2;
  const circ = 2 * Math.PI * r;

  return (
    <View
      pointerEvents={fadingOut ? 'none' : 'auto'}
      style={[styles.overlay, { opacity: frame.opacity }]}
    >
      <View style={[styles.card, { transform: [{ scale: frame.scale }] }]}>
        <View style={styles.ringBox}>
          <Svg width={ringSize} height={ringSize} style={StyleSheet.absoluteFill}>
            <Circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={r + 4}
              stroke={colors.accent}
              strokeWidth={1.5}
              strokeOpacity={frame.haloOpacity}
              fill="none"
            />
            <Circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={r}
              stroke={colors.raised2}
              strokeWidth={strokeW}
              fill="none"
            />
            <Circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={r}
              stroke={colors.accent}
              strokeWidth={strokeW}
              strokeDasharray={`${circ * 0.34} ${circ * 0.66}`}
              strokeLinecap="round"
              fill="none"
              transform={`rotate(${frame.rotationDeg} ${ringSize / 2} ${ringSize / 2})`}
            />
          </Svg>
          <View style={styles.iconCore}>
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
              <Path
                d="M6 5v14M18 5v14M2 8v8M22 8v8M6 12h12"
                stroke={colors.accent}
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </View>
        </View>

        <View style={styles.eyebrowPill}>
          <Text style={styles.eyebrowText}>CORECONTROL</Text>
        </View>

        <Text style={styles.message}>{message}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.bg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
    zIndex: 50,
  },
  card: {
    width: '100%',
    maxWidth: 300,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_OUTER_R, // 24
    padding: CARD_PAD, // 16
    alignItems: 'center',
  },
  ringBox: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  iconCore: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyebrowPill: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: CARD_INNER_R, // 24 - 16 = 8
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginBottom: spacing.sm,
  },
  eyebrowText: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  message: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 21,
  },
});
