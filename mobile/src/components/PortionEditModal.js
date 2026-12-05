import React, { useState, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { colors, radius } from '../theme';
import { formatPortion } from '../utils/formatPortion';

export default function PortionEditModal({
  visible,
  mealId,
  item,
  onClose,
  onSave,
}) {
  const [qtyText, setQtyText] = useState('1');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible && item) {
      const q = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
      setQtyText(Number.isInteger(q) ? String(q) : String(Number(q.toFixed(2))));
      setSaving(false);
    }
  }, [visible, item]);

  if (!visible || !item) return null;

  const baseQty = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
  const parsedQty = parseFloat(qtyText);
  const isValid = Number.isFinite(parsedQty) && parsedQty > 0 && parsedQty <= 10000;
  const ratio = isValid ? parsedQty / baseQty : 1;

  const unitLower = String(item.unit || 'serving').trim().toLowerCase();
  const isWeightOrVol = ['g', 'gm', 'gms', 'gram', 'grams', 'ml'].includes(unitLower);
  const step = isWeightOrVol ? 10 : 0.5;

  const previewCals = Math.max(0, Math.round((item.calories || 0) * ratio));
  const previewP = Number(((item.protein || 0) * ratio).toFixed(1));
  const previewC = Number(((item.carbs || 0) * ratio).toFixed(1));
  const previewF = Number(((item.fat || 0) * ratio).toFixed(1));

  const adjustBy = (delta) => {
    const current = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : baseQty;
    const next = Math.max(isWeightOrVol ? 5 : 0.25, Number((current + delta).toFixed(2)));
    setQtyText(String(next));
  };

  const applyMultiplier = (mult) => {
    const next = Number((baseQty * mult).toFixed(2));
    setQtyText(String(Math.max(0.1, next)));
  };

  const handleSave = async () => {
    if (!isValid || saving) return;
    setSaving(true);
    try {
      await onSave(mealId, item.id, Number(parsedQty.toFixed(2)));
      onClose();
    } catch (_err) {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.card}>
          <Text style={styles.title}>Adjust Portion</Text>
          <Text style={styles.itemName} numberOfLines={2}>
            {item.name}
          </Text>

          {/* Stepper Row */}
          <View style={styles.stepperRow}>
            <TouchableOpacity
              style={styles.stepBtn}
              onPress={() => adjustBy(-step)}
              activeOpacity={0.75}
            >
              <Text style={styles.stepBtnText}>−</Text>
            </TouchableOpacity>

            <View style={styles.inputWrap}>
              <TextInput
                style={styles.qtyInput}
                value={qtyText}
                onChangeText={setQtyText}
                keyboardType="decimal-pad"
                selectTextOnFocus
              />
              <Text style={styles.unitLabel}>{item.unit || 'serving'}</Text>
            </View>

            <TouchableOpacity
              style={styles.stepBtn}
              onPress={() => adjustBy(step)}
              activeOpacity={0.75}
            >
              <Text style={styles.stepBtnText}>+</Text>
            </TouchableOpacity>
          </View>

          {/* Quick Multipliers */}
          <View style={styles.chipRow}>
            {[0.5, 1, 1.5, 2].map((mult) => {
              const targetVal = Number((baseQty * mult).toFixed(2));
              const active = isValid && Math.abs(parsedQty - targetVal) < 0.01;
              return (
                <TouchableOpacity
                  key={mult}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => applyMultiplier(mult)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {mult}×
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Live Macro Preview */}
          <View style={styles.previewBox}>
            <Text style={styles.previewPortion}>
              {isValid ? `${formatPortion(parsedQty, item.unit)} · ${previewCals} kcal` : 'Invalid portion'}
            </Text>
            <Text style={styles.previewMacros}>
              P: {previewP}g · C: {previewC}g · F: {previewF}g
            </Text>
          </View>

          {/* Actions */}
          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={saving}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.saveBtn, (!isValid || saving) && styles.saveBtnDisabled]}
              onPress={handleSave}
              disabled={!isValid || saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#0B0F17" />
              ) : (
                <Text style={styles.saveText}>Update Macros</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(6, 9, 14, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface || '#131A26',
    borderRadius: radius.lg || 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 18,
  },
  title: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.primary || '#10B981',
    marginBottom: 4,
  },
  itemName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary || '#F8FAFC',
    marginBottom: 14,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepBtnText: {
    fontSize: 22,
    fontWeight: '600',
    color: colors.textPrimary || '#F8FAFC',
  },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    gap: 6,
  },
  qtyInput: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary || '#F8FAFC',
    minWidth: 40,
    textAlign: 'center',
    paddingVertical: 0,
  },
  unitLabel: {
    fontSize: 13,
    color: colors.textSecondary || '#94A3B8',
    fontWeight: '500',
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  chip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
  },
  chipActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: colors.primary || '#10B981',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary || '#94A3B8',
  },
  chipTextActive: {
    color: colors.primary || '#10B981',
  },
  previewBox: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderRadius: 10,
    padding: 10,
    marginBottom: 16,
    alignItems: 'center',
  },
  previewPortion: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary || '#F8FAFC',
    marginBottom: 2,
  },
  previewMacros: {
    fontSize: 11.5,
    color: colors.textSecondary || '#94A3B8',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
  },
  cancelText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textSecondary || '#94A3B8',
  },
  saveBtn: {
    flex: 1.4,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: colors.primary || '#10B981',
    alignItems: 'center',
  },
  saveBtnDisabled: {
    opacity: 0.45,
  },
  saveText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0B0F17',
  },
});
