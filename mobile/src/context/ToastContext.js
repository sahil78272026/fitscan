import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Animated,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Circle } from 'react-native-svg';
import { colors } from '../theme';

const ToastContext = createContext({
  showToast: () => {},
  hideToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

function SuccessIcon({ size = 20, color = colors.success }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" strokeOpacity="0.3" fill={colors.successSubtle} />
      <Path d="M8 12.5L10.5 15L16 9.5" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function InfoIcon({ size = 20, color = colors.info }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" strokeOpacity="0.3" fill={colors.infoSubtle} />
      <Path d="M12 16V12M12 8H12.01" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function WarningIcon({ size = 20, color = colors.warning }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" strokeOpacity="0.3" fill={colors.warningSubtle} />
      <Path d="M12 8V12M12 16H12.01" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ToastProvider({ children }) {
  const [toastConfig, setToastConfig] = useState(null);
  const insets = useSafeAreaInsets();
  const translateY = useRef(new Animated.Value(-120)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const timerRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const hideToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -120,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start(() => {
      if (isMountedRef.current) {
        setToastConfig(null);
      }
    });
  }, [translateY, opacity]);

  const showToast = useCallback(
    ({
      type = 'success',
      title = 'Event Recorded',
      message = '',
      subtitle = '',
      badge = '',
      calories = null,
      macros = null,
      duration = 3200,
    }) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      setToastConfig({
        type,
        title,
        message: message || subtitle,
        badge,
        calories,
        macros,
      });

      translateY.setValue(-120);
      opacity.setValue(0);

      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          friction: 8,
          tension: 70,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();

      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (isMountedRef.current) {
          hideToast();
        }
      }, duration);
    },
    [translateY, opacity, hideToast]
  );

  const topPosition = Math.max(insets.top, 14) + (Platform.OS === 'android' ? 8 : 4);

  return (
    <ToastContext.Provider value={{ showToast, hideToast }}>
      {children}
      {toastConfig && (
        <Animated.View
          style={[
            styles.toastWrapper,
            {
              top: topPosition,
              transform: [{ translateY }],
              opacity,
            },
          ]}
          pointerEvents="box-none"
        >
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={hideToast}
            style={[
              styles.toastContainer,
              toastConfig.type === 'success' && styles.toastSuccess,
              toastConfig.type === 'warning' && styles.toastWarning,
              toastConfig.type === 'info' && styles.toastInfo,
            ]}
          >
            <View style={styles.iconContainer}>
              {toastConfig.type === 'success' && <SuccessIcon />}
              {toastConfig.type === 'warning' && <WarningIcon />}
              {toastConfig.type === 'info' && <InfoIcon />}
            </View>

            <View style={styles.contentContainer}>
              <View style={styles.headerRow}>
                <Text style={styles.titleText} numberOfLines={1}>
                  {toastConfig.title}
                </Text>
                {toastConfig.badge ? (
                  <View style={styles.badgePill}>
                    <Text style={styles.badgePillText}>{toastConfig.badge}</Text>
                  </View>
                ) : null}
              </View>

              {toastConfig.message ? (
                <Text style={styles.messageText} numberOfLines={2}>
                  {toastConfig.message}
                </Text>
              ) : null}

              {toastConfig.macros ? (
                <View style={styles.macroPillsRow}>
                  {toastConfig.macros.protein !== undefined && (
                    <Text style={[styles.macroPill, { color: colors.proteinText || colors.protein }]}>
                      P: {toastConfig.macros.protein}g
                    </Text>
                  )}
                  {toastConfig.macros.carbs !== undefined && (
                    <Text style={[styles.macroPill, { color: colors.carbsText || colors.carbs }]}>
                      C: {toastConfig.macros.carbs}g
                    </Text>
                  )}
                  {toastConfig.macros.fat !== undefined && (
                    <Text style={[styles.macroPill, { color: colors.fatText || colors.fat }]}>
                      F: {toastConfig.macros.fat}g
                    </Text>
                  )}
                </View>
              ) : null}
            </View>

            {toastConfig.calories ? (
              <View style={styles.calorieBubble}>
                <Text style={styles.calorieVal}>+{toastConfig.calories}</Text>
                <Text style={styles.calorieUnit}>kcal</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        </Animated.View>
      )}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  toastWrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 99999,
    elevation: 20,
    alignItems: 'center',
  },
  toastContainer: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceGlass,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#1A241A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 6,
    gap: 12,
  },
  toastSuccess: {
    borderColor: colors.primaryBorder,
    backgroundColor: colors.surface,
  },
  toastWarning: {
    borderColor: 'rgba(223, 160, 53, 0.35)',
    backgroundColor: colors.surface,
  },
  toastInfo: {
    borderColor: 'rgba(59, 130, 196, 0.35)',
    backgroundColor: colors.surface,
  },
  iconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  contentContainer: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 2,
  },
  titleText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: 0.2,
  },
  badgePill: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  badgePillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
    textTransform: 'uppercase',
  },
  messageText: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  macroPillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  macroPill: {
    fontSize: 10,
    fontWeight: '600',
  },
  calorieBubble: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  calorieVal: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  calorieUnit: {
    fontSize: 9,
    color: colors.brandAccent,
    fontWeight: '600',
  },
});
