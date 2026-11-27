import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  Modal,
  TouchableOpacity,
  ScrollView,
  Platform,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../theme';

function CloseIcon({ size = 14, color = colors.textSecondary || '#667766' }) {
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

function SparkleIcon({ size = 16, color = colors.primary || '#2E6B34' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
        fill={color}
      />
    </Svg>
  );
}

export default function ConfirmPlanChangeModal({
  visible,
  onClose,
  onConfirm,
  currentPlan,
}) {
  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.modalCard}>
          {/* Close button */}
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={onClose}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <CloseIcon size={14} color={colors.textSecondary || '#667766'} />
          </TouchableOpacity>

          <ScrollView showsVerticalScrollIndicator={false}>
            {/* Header */}
            <View style={styles.header}>
              <View style={styles.iconCircle}>
                <SparkleIcon size={24} color={colors.primary || '#2E6B34'} />
              </View>
              <Text style={styles.modalTitle}>Generate New AI Meal Plans?</Text>
              <Text style={styles.modalSubtitle}>
                Powered by Google Gemini Nutrition Engine
              </Text>
            </View>

            {/* Current Active Plan Card */}
            {currentPlan && (
              <View style={styles.currentPlanCard}>
                <Text style={styles.planCardLabel}>CURRENTLY ACTIVE PLAN</Text>
                <Text style={styles.planCardTitle}>
                  {currentPlan.title || currentPlan.plan_name || currentPlan.name || 'Active Meal Plan'}
                </Text>
                <Text style={styles.planCardMacros}>
                  {currentPlan.daily_calories || currentPlan.total_calories || 0} kcal • {currentPlan.protein_g || currentPlan.total_protein || 0}g Protein
                </Text>
              </View>
            )}

            {/* AI Nutrition Notice */}
            <View style={styles.warningBoxPro}>
              <View style={styles.warningTitleRow}>
                <SparkleIcon size={14} color={colors.primary || '#2E6B34'} />
                <Text style={styles.warningTitlePro}>Personalized AI Meal Plan</Text>
              </View>
              <Text style={styles.warningDetailPro}>
                Tapping confirm will invoke Google Gemini AI to generate 3 fresh, tailored daily meal plans for your current calorie & macro targets.
              </Text>
              <Text style={[styles.warningDetailPro, { marginTop: 6, color: colors.warning || '#DFA035' }]}>
                Note: Meal plans can be regenerated once every 24 hours.
              </Text>
            </View>

            {/* Action Buttons */}
            <View style={styles.actionRow}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={onClose}
                activeOpacity={0.8}
              >
                <Text style={styles.cancelBtnText}>Keep Current Plan</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.confirmBtn}
                onPress={onConfirm}
                activeOpacity={0.8}
              >
                <Text style={styles.confirmBtnText}>Yes, Generate Plans</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.surfaceOverlay || 'rgba(24, 38, 25, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '90%',
    backgroundColor: colors.surface || '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
    position: 'relative',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.15,
        shadowRadius: 10,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  closeBtnText: {
    color: colors.textSecondary || '#667766',
    fontSize: 16,
    fontWeight: 'bold',
  },
  header: {
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 16,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primaryLight || '#EDF4E8',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.primaryBorder || 'rgba(46, 107, 52, 0.22)',
  },
  iconText: {
    fontSize: 26,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    textAlign: 'center',
    marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
    textAlign: 'center',
  },
  currentPlanCard: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  planCardLabel: {
    fontSize: 10,
    color: colors.primary || '#2E6B34',
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  planCardTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    color: colors.textPrimary || '#1A241A',
    marginBottom: 2,
  },
  planCardMacros: {
    fontSize: 12,
    color: colors.textSecondary || '#667766',
  },
  warningBoxPro: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 12,
    padding: 14,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  warningTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  warningIcon: {
    fontSize: 15,
  },
  warningTitlePro: {
    color: colors.primary || '#2E6B34',
    fontSize: 13,
    fontWeight: 'bold',
  },
  warningDetailPro: {
    color: colors.textSecondary || '#667766',
    fontSize: 12,
    lineHeight: 17,
  },
  warningBoxFree: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 12,
    padding: 14,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  warningTitleFree: {
    color: colors.warning || '#DFA035',
    fontSize: 13,
    fontWeight: 'bold',
    flex: 1,
  },
  warningDetailFree: {
    color: colors.textSecondary || '#667766',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 6,
  },
  warningDetailFreeAlert: {
    color: colors.dangerText || '#C04537',
    fontSize: 11,
    lineHeight: 16,
  },
  boldText: {
    fontWeight: 'bold',
  },
  actionRow: {
    flexDirection: 'column',
    gap: 8,
  },
  cancelBtn: {
    backgroundColor: colors.surfaceElevated || '#F4EFEA',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border || '#E8E2D8',
  },
  cancelBtnText: {
    color: colors.textSecondary || '#667766',
    fontSize: 13,
    fontWeight: '600',
  },
  confirmBtn: {
    backgroundColor: colors.primary || '#2E6B34',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  confirmBtnText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
});
