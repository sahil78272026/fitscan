import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { colors } from '../theme';

const AlertContext = createContext({
  showAlert: () => {},
});

function inferAlertTone(title = '', buttons = []) {
  if (Array.isArray(buttons) && buttons.some((b) => b?.style === 'destructive')) {
    return 'danger';
  }
  const lower = String(title || '').toLowerCase();
  if (
    lower.includes('error') ||
    lower.includes('fail') ||
    lower.includes('invalid') ||
    lower.includes('denied') ||
    lower.includes('unable') ||
    lower.includes('unavailable') ||
    lower.includes('delete')
  ) {
    return 'danger';
  }
  if (
    lower.includes('active') ||
    lower.includes('activated') ||
    lower.includes('restored') ||
    lower.includes('saved') ||
    lower.includes('success') ||
    lower.includes('verified') ||
    lower.includes('sent')
  ) {
    return 'success';
  }
  return 'info';
}

function AlertToneIcon({ tone }) {
  if (tone === 'danger') {
    return (
      <View style={[styles.iconBadge, styles.iconBadgeDanger]}>
        <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
          <Circle cx="12" cy="12" r="9.5" stroke={colors.danger} strokeWidth="2" />
          <Line x1="12" y1="8" x2="12" y2="13" stroke={colors.danger} strokeWidth="2" strokeLinecap="round" />
          <Circle cx="12" cy="16.5" r="1.2" fill={colors.danger} />
        </Svg>
      </View>
    );
  }
  if (tone === 'success') {
    return (
      <View style={[styles.iconBadge, styles.iconBadgeSuccess]}>
        <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
          <Circle cx="12" cy="12" r="9.5" stroke={colors.primary} strokeWidth="2" />
          <Path
            d="M8.5 12.2l2.3 2.3 4.7-4.8"
            stroke={colors.primary}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </View>
    );
  }
  return (
    <View style={[styles.iconBadge, styles.iconBadgeInfo]}>
      <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
        <Circle cx="12" cy="12" r="9.5" stroke={colors.primary} strokeWidth="2" />
        <Line x1="12" y1="11" x2="12" y2="16" stroke={colors.primary} strokeWidth="2" strokeLinecap="round" />
        <Circle cx="12" cy="7.8" r="1.2" fill={colors.primary} />
      </Svg>
    </View>
  );
}

export function AlertProvider({ children }) {
  const [queue, setQueue] = useState([]);
  const scaleAnim = useRef(new Animated.Value(0.94)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  const current = queue[0] || null;

  useEffect(() => {
    if (current) {
      scaleAnim.setValue(0.94);
      opacityAnim.setValue(0);
      Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 8,
          tension: 90,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [current, opacityAnim, scaleAnim]);

  const showAlert = useCallback((title, message, buttons, options) => {
    const normalizedButtons =
      Array.isArray(buttons) && buttons.length > 0
        ? buttons
        : [{ text: 'OK', style: 'default' }];

    setQueue((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random()}`,
        title: title != null ? String(title) : '',
        message: message != null ? String(message) : '',
        buttons: normalizedButtons,
        cancelable: options?.cancelable !== false,
      },
    ]);
  }, []);

  // Bridge React Native's Alert.alert globally so all screens/modals use the themed UI
  useEffect(() => {
    const originalAlert = Alert.alert;
    Alert.alert = showAlert;
    return () => {
      Alert.alert = originalAlert;
    };
  }, [showAlert]);

  const dismissCurrent = useCallback((onPress) => {
    setQueue((prev) => prev.slice(1));
    if (typeof onPress === 'function') {
      // Run callback after modal state advances so chained alerts enqueue cleanly
      setTimeout(() => onPress(), 0);
    }
  }, []);

  const handleBackdropPress = () => {
    if (!current || !current.cancelable) return;
    const cancelBtn = current.buttons.find((b) => b?.style === 'cancel');
    dismissCurrent(cancelBtn?.onPress);
  };

  const tone = current ? inferAlertTone(current.title, current.buttons) : 'info';
  const buttons = current?.buttons || [];
  const isHorizontalRow = buttons.length === 2;

  return (
    <AlertContext.Provider value={{ showAlert }}>
      {children}
      <Modal
        visible={Boolean(current)}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={handleBackdropPress}
      >
        <Pressable style={styles.backdrop} onPress={handleBackdropPress}>
          <Animated.View
            style={[
              styles.card,
              {
                opacity: opacityAnim,
                transform: [{ scale: scaleAnim }],
              },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <AlertToneIcon tone={tone} />

            {Boolean(current?.title) && (
              <Text style={styles.title}>{current.title}</Text>
            )}

            {Boolean(current?.message) && (
              <Text style={styles.message}>{current.message}</Text>
            )}

            <View
              style={[
                styles.buttonGroup,
                isHorizontalRow ? styles.buttonGroupRow : styles.buttonGroupCol,
              ]}
            >
              {buttons.map((btn, idx) => {
                const isCancel = btn?.style === 'cancel';
                const isDestructive = btn?.style === 'destructive';
                return (
                  <TouchableOpacity
                    key={`${btn?.text || 'btn'}-${idx}`}
                    activeOpacity={0.82}
                    accessibilityRole="button"
                    onPress={() => dismissCurrent(btn?.onPress)}
                    style={[
                      styles.button,
                      isHorizontalRow && styles.buttonHalf,
                      isCancel
                        ? styles.buttonCancel
                        : isDestructive
                          ? styles.buttonDestructive
                          : styles.buttonPrimary,
                    ]}
                  >
                    <Text
                      style={[
                        styles.buttonText,
                        isCancel
                          ? styles.buttonTextCancel
                          : styles.buttonTextSolid,
                      ]}
                    >
                      {btn?.text || 'OK'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Animated.View>
        </Pressable>
      </Modal>
    </AlertContext.Provider>
  );
}

export function useThemedAlert() {
  return useContext(AlertContext);
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.surfaceOverlay || 'rgba(24, 38, 25, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 356,
    backgroundColor: colors.surfaceModal || '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 20,
    alignItems: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#17361A',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.16,
        shadowRadius: 24,
      },
      android: {
        elevation: 12,
      },
      default: {
        elevation: 12,
      },
    }),
  },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  iconBadgeSuccess: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  iconBadgeInfo: {
    backgroundColor: colors.primaryLight || '#EDF4E8',
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  iconBadgeDanger: {
    backgroundColor: colors.dangerSubtle || '#FCEBE8',
    borderWidth: 1,
    borderColor: 'rgba(217, 93, 78, 0.26)',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary || '#1A241A',
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textSecondary || '#667766',
    textAlign: 'center',
    marginTop: 8,
  },
  buttonGroup: {
    width: '100%',
    marginTop: 20,
    gap: 10,
  },
  buttonGroupRow: {
    flexDirection: 'row',
  },
  buttonGroupCol: {
    flexDirection: 'column',
  },
  button: {
    minHeight: 46,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  buttonHalf: {
    flex: 1,
  },
  buttonPrimary: {
    backgroundColor: colors.primary || '#2E6B34',
  },
  buttonDestructive: {
    backgroundColor: colors.danger || '#D95D4E',
  },
  buttonCancel: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  buttonTextSolid: {
    color: colors.textOnPrimary || '#FFFFFF',
  },
  buttonTextCancel: {
    color: colors.textPrimary || '#1A241A',
  },
});
