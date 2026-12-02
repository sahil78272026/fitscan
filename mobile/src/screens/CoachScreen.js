import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Circle, Line } from 'react-native-svg';
import { colors, typography, spacing, radius, shadows } from '../theme';
import { useToast } from '../context/ToastContext';
import useSubscription from '../hooks/useSubscription';
import {
  sendCoachMessage,
  getCoachHistory,
  clearCoachHistory,
  confirmCoachAction,
} from '../services/api';

const STARTER_PROMPTS = [
  'How is my protein today?',
  'Suggest a 450 kcal dinner',
  'Summarize my week',
  'Log 2 boiled eggs for breakfast',
];

function getLocalDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function CoachSparkIcon({ size = 22, color = colors.primary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3L14.2 8.8L20 11L14.2 13.2L12 19L9.8 13.2L4 11L9.8 8.8L12 3Z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M19 16L19.8 18.2L22 19L19.8 19.8L19 22L18.2 19.8L16 19L18.2 18.2L19 16Z"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function TrashIcon({ size = 20, color = colors.textSecondary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M3 6h18" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <Path
        d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line x1="10" y1="11" x2="10" y2="17" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Line x1="14" y1="11" x2="14" y2="17" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function InfoIcon({ size = 16, color = colors.textSecondary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" />
      <Path d="M12 16v-4M12 8h.01" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function SendIcon({ size = 18, color = colors.textOnPrimary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M22 2L11 13M22 2L15 22L11 13L2 9L22 2Z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CheckCircleIcon({ size = 16, color = colors.primary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="1.8" />
      <Path d="M8.5 12.5L10.8 14.8L15.5 9.8" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function formatActionTypeLabel(type) {
  if (!type) return 'Suggested Action';
  const normalized = String(type).toLowerCase();
  if (normalized.includes('meal') || normalized.includes('food')) return 'Meal Log';
  if (normalized.includes('weight')) return 'Weight Log';
  if (normalized.includes('step')) return 'Steps Log';
  return 'Suggested Action';
}

function normalizeMessage(raw, index) {
  const id = raw.id || raw.message_id || `msg-${index}-${Date.now()}`;
  const actions = Array.isArray(raw.proposed_actions) ? raw.proposed_actions : [];
  return {
    id: String(id),
    role: raw.role || (raw.sender === 'user' ? 'user' : 'assistant'),
    content: raw.content || raw.message || raw.reply || '',
    proposed_actions: actions.map((act, aIdx) => ({
      ...act,
      action_id: act.action_id || act.id || `${id}-act-${aIdx}`,
      confirmed: Boolean(act.confirmed || act.status === 'confirmed'),
    })),
    created_at: raw.created_at || null,
  };
}

export default function CoachScreen() {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { hasAccess, requireAccess, handleApiError, openUpgradeModal } = useSubscription();
  const listRef = useRef(null);

  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [sending, setSending] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmingIds, setConfirmingIds] = useState({});
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subShow = Keyboard.addListener(showEvent, (e) => {
      setKeyboardVisible(true);
      setKeyboardHeight(e?.endCoordinates?.height || 0);
    });
    const subHide = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
      setKeyboardHeight(0);
    });
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      setLoadingHistory(true);
      const data = await getCoachHistory();
      const rawList = Array.isArray(data) ? data : data?.messages || data?.history || [];
      setMessages(rawList.map(normalizeMessage));
    } catch (err) {
      handleApiError(err);
      console.warn('Failed to load coach history:', err?.message);
    } finally {
      setLoadingHistory(false);
    }
  }, [handleApiError]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const scrollToBottom = useCallback(() => {
    if (listRef.current && messages.length > 0) {
      setTimeout(() => {
        listRef.current?.scrollToEnd({ animated: true });
      }, 80);
    }
  }, [messages.length]);

  useEffect(() => {
    scrollToBottom();
  }, [messages.length, sending, scrollToBottom]);

  const handleSend = async (overrideText = null) => {
    const text = (overrideText !== null ? overrideText : inputText).trim();
    if (!text || sending) return;

    if (!requireAccess('Upgrade to CoreControl Pro to chat with your AI Health Coach.')) {
      return;
    }

    if (overrideText === null) {
      setInputText('');
    }

    const tempUserMsg = {
      id: `local-user-${Date.now()}`,
      role: 'user',
      content: text,
      proposed_actions: [],
    };
    setMessages((prev) => [...prev, tempUserMsg]);
    setSending(true);

    try {
      const clientHour = new Date().getHours();
      const localDate = getLocalDateString();
      const res = await sendCoachMessage(text, clientHour, localDate);

      const assistantReply = normalizeMessage(
        {
          id: res?.message_id || res?.id || `assistant-${Date.now()}`,
          role: 'assistant',
          content: res?.reply || res?.message || res?.content || '',
          proposed_actions: res?.proposed_actions || [],
        },
        Date.now()
      );
      setMessages((prev) => [...prev, assistantReply]);
    } catch (err) {
      if (
        handleApiError(
          err,
          'Your 7-day free trial has ended. Upgrade to continue using Health Coach.'
        )
      ) {
        setMessages((prev) => prev.filter((m) => m.id !== tempUserMsg.id));
        return;
      }
      showToast({
        type: 'warning',
        title: 'Coach Unavailable',
        message: err?.message || 'Could not reach Health Coach. Please try again.',
      });
    } finally {
      setSending(false);
    }
  };

  const handleClearChat = () => {
    if (messages.length === 0 || clearing) return;
    Alert.alert(
      'Clear Conversation',
      'This will remove your current Health Coach chat history.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            setClearing(true);
            try {
              await clearCoachHistory();
              setMessages([]);
              showToast({
                type: 'info',
                title: 'Chat Cleared',
                message: 'Your coach conversation has been reset.',
              });
            } catch (err) {
              if (handleApiError(err)) return;
              showToast({
                type: 'warning',
                title: 'Clear Failed',
                message: err?.message || 'Unable to clear chat history.',
              });
            } finally {
              setClearing(false);
            }
          },
        },
      ]
    );
  };

  const handleConfirmAction = async (messageId, action) => {
    const actionId = action.action_id || action.id;
    if (!actionId || action.confirmed || confirmingIds[actionId]) return;

    if (!requireAccess('Upgrade to CoreControl Pro to confirm and log coach actions.')) {
      return;
    }

    setConfirmingIds((prev) => ({ ...prev, [actionId]: true }));
    try {
      await confirmCoachAction(actionId, action.type, action.payload || {});

      setMessages((prev) =>
        prev.map((msg) => {
          if (msg.id !== messageId) return msg;
          return {
            ...msg,
            proposed_actions: msg.proposed_actions.map((act) =>
              (act.action_id || act.id) === actionId ? { ...act, confirmed: true } : act
            ),
          };
        })
      );

      const p = action.payload || {};
      const hasMacros =
        p.protein_g !== undefined || p.carbs_g !== undefined || p.fat_g !== undefined;
      showToast({
        type: 'success',
        title: 'Logged via Coach',
        message: action.summary || p.food_name || 'Entry saved to your daily log.',
        calories: p.calories ?? null,
        macros: hasMacros
          ? {
              protein: p.protein_g ?? 0,
              carbs: p.carbs_g ?? 0,
              fat: p.fat_g ?? 0,
            }
          : null,
      });
    } catch (err) {
      if (
        handleApiError(
          err,
          'Your 7-day free trial has ended. Upgrade to confirm actions.'
        )
      ) {
        return;
      }
      showToast({
        type: 'warning',
        title: 'Action Failed',
        message: err?.message || 'Could not confirm this action.',
      });
    } finally {
      setConfirmingIds((prev) => {
        const next = { ...prev };
        delete next[actionId];
        return next;
      });
    }
  };

  const renderProposedAction = (messageId, action) => {
    const actionId = action.action_id || action.id;
    const isConfirming = Boolean(confirmingIds[actionId]);
    const isConfirmed = Boolean(action.confirmed);
    const payload = action.payload || {};
    const summaryText =
      action.summary ||
      action.title ||
      payload.food_name ||
      (payload.weight_kg ? `Log weight: ${payload.weight_kg} kg` : 'Confirm suggested entry');

    const hasCalories = payload.calories !== undefined && payload.calories !== null;
    const hasMacros =
      payload.protein_g !== undefined ||
      payload.carbs_g !== undefined ||
      payload.fat_g !== undefined;
    const hasWeight = payload.weight_kg !== undefined && payload.weight_kg !== null;
    const hasSteps = payload.steps !== undefined && payload.steps !== null;

    return (
      <View key={actionId} style={styles.actionCard}>
        <View style={styles.actionHeaderRow}>
          <View style={styles.actionTypeBadge}>
            <Text style={styles.actionTypeText}>{formatActionTypeLabel(action.type)}</Text>
          </View>
          {payload.meal_type ? (
            <Text style={styles.actionMealType}>{String(payload.meal_type).toUpperCase()}</Text>
          ) : null}
        </View>

        <Text style={styles.actionSummary}>{summaryText}</Text>

        {(hasCalories || hasMacros || hasWeight || hasSteps) && (
          <View style={styles.actionMetricsRow}>
            {hasCalories && (
              <View style={styles.metricPill}>
                <Text style={styles.metricValue}>{Math.round(payload.calories)} kcal</Text>
              </View>
            )}
            {hasMacros && (
              <>
                {payload.protein_g !== undefined && (
                  <View style={[styles.metricPill, { backgroundColor: colors.proteinSubtle }]}>
                    <Text style={[styles.metricText, { color: colors.proteinText }]}>
                      P {Math.round(payload.protein_g)}g
                    </Text>
                  </View>
                )}
                {payload.carbs_g !== undefined && (
                  <View style={[styles.metricPill, { backgroundColor: colors.carbsSubtle }]}>
                    <Text style={[styles.metricText, { color: colors.carbsText }]}>
                      C {Math.round(payload.carbs_g)}g
                    </Text>
                  </View>
                )}
                {payload.fat_g !== undefined && (
                  <View style={[styles.metricPill, { backgroundColor: colors.fatSubtle }]}>
                    <Text style={[styles.metricText, { color: colors.fatText }]}>
                      F {Math.round(payload.fat_g)}g
                    </Text>
                  </View>
                )}
              </>
            )}
            {hasWeight && (
              <View style={styles.metricPill}>
                <Text style={styles.metricValue}>{payload.weight_kg} kg</Text>
              </View>
            )}
            {hasSteps && (
              <View style={styles.metricPill}>
                <Text style={styles.metricValue}>{payload.steps} steps</Text>
              </View>
            )}
          </View>
        )}

        {isConfirmed ? (
          <View style={styles.confirmedBadge}>
            <CheckCircleIcon size={16} color={colors.primary} />
            <Text style={styles.confirmedText}>Confirmed & Logged</Text>
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.confirmButton, isConfirming && styles.confirmButtonDisabled]}
            onPress={() => handleConfirmAction(messageId, action)}
            disabled={isConfirming}
            activeOpacity={0.85}
          >
            {isConfirming ? (
              <ActivityIndicator size="small" color={colors.textOnPrimary} />
            ) : (
              <Text style={styles.confirmButtonText}>Confirm & Log</Text>
            )}
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderMessageItem = ({ item }) => {
    const isUser = item.role === 'user';
    return (
      <View style={[styles.messageRow, isUser ? styles.messageRowUser : styles.messageRowAssistant]}>
        <View style={[styles.bubble, isUser ? styles.userBubble : styles.assistantBubble]}>
          <Text style={[styles.bubbleText, isUser ? styles.userBubbleText : styles.assistantBubbleText]}>
            {item.content}
          </Text>
          {!isUser &&
            Array.isArray(item.proposed_actions) &&
            item.proposed_actions.length > 0 && (
              <View style={styles.actionsContainer}>
                {item.proposed_actions.map((act) => renderProposedAction(item.id, act))}
              </View>
            )}
        </View>
      </View>
    );
  };

  const renderEmptyState = () => {
    if (loadingHistory) {
      return (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Loading your conversation...</Text>
        </View>
      );
    }

    return (
      <View style={styles.emptyState}>
        <View style={styles.emptyIconWrap}>
          <CoachSparkIcon size={28} color={colors.primary} />
        </View>
        <Text style={styles.emptyTitle}>Your Personal Health Coach</Text>
        <Text style={styles.emptySubtitle}>
          Ask about daily macros, meal ideas, weekly trends, or log food and weight in plain language.
        </Text>

        <View style={styles.chipsGrid}>
          {STARTER_PROMPTS.map((prompt) => (
            <TouchableOpacity
              key={prompt}
              style={styles.starterChip}
              onPress={() => handleSend(prompt)}
              activeOpacity={0.8}
            >
              <Text style={styles.starterChipText}>{prompt}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
  };

  // Floating pill tab bar sits at bottomMargin (~16-24) with height 64.
  // When keyboard is hidden, keep the input bar cleanly above the floating tab bar.
  const tabBarBottomMargin = Platform.select({
    ios: Math.max(insets.bottom, 16),
    android: insets.bottom > 0 ? insets.bottom + 8 : 16,
    default: 16,
  });
  const inputBarBottomMargin = keyboardVisible ? 10 : tabBarBottomMargin + 72;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView
        style={styles.flexContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.headerBadge}>
              <CoachSparkIcon size={20} color={colors.primary} />
            </View>
            <View>
              <Text style={styles.headerTitle}>Health Coach</Text>
              <Text style={styles.headerSubtitle}>AI Fitness & Nutrition Expert</Text>
            </View>
          </View>
          <TouchableOpacity
            style={[
              styles.clearButton,
              (messages.length === 0 || clearing) && styles.clearButtonDisabled,
            ]}
            onPress={handleClearChat}
            disabled={messages.length === 0 || clearing}
            accessibilityLabel="Clear chat history"
            activeOpacity={0.75}
          >
            {clearing ? (
              <ActivityIndicator size="small" color={colors.textSecondary} />
            ) : (
              <TrashIcon
                size={19}
                color={messages.length === 0 ? colors.textTertiary : colors.textSecondary}
              />
            )}
          </TouchableOpacity>
        </View>

        {/* Non-medical disclaimer banner */}
        <View style={styles.disclaimerBanner}>
          <InfoIcon size={15} color={colors.textSecondary} />
          <Text style={styles.disclaimerText}>
            Wellness & nutrition guidance only, not medical advice.
          </Text>
        </View>

        {!hasAccess && (
          <View style={styles.upgradeBanner}>
            <View style={{ flex: 1 }}>
              <Text style={styles.upgradeBannerTitle}>CoreControl Pro Required</Text>
              <Text style={styles.upgradeBannerSub}>
                Subscribe to chat with your AI Health Coach and confirm entries.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.upgradeBannerBtn}
              onPress={() => openUpgradeModal('Upgrade to CoreControl Pro to chat with your AI Health Coach.')}
              activeOpacity={0.85}
            >
              <Text style={styles.upgradeBannerBtnText}>Upgrade</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Chat Messages / Empty State */}
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessageItem}
          contentContainerStyle={[
            styles.listContent,
            messages.length === 0 && styles.listContentEmpty,
          ]}
          ListEmptyComponent={renderEmptyState}
          ListFooterComponent={
            sending ? (
              <View style={[styles.messageRow, styles.messageRowAssistant]}>
                <View style={[styles.bubble, styles.assistantBubble, styles.typingBubble]}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={styles.typingText}>Thinking...</Text>
                </View>
              </View>
            ) : null
          }
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        />

        {/* Input Bar */}
        <View style={[styles.inputWrapper, { marginBottom: inputBarBottomMargin }]}>
          <View style={styles.inputContainer}>
            <TextInput
              style={styles.textInput}
              placeholder="Ask your coach or log a meal..."
              placeholderTextColor={colors.textTertiary}
              value={inputText}
              onChangeText={setInputText}
              multiline
              maxLength={1000}
              returnKeyType="default"
            />
            <TouchableOpacity
              style={[
                styles.sendButton,
                (!inputText.trim() || sending) && styles.sendButtonDisabled,
              ]}
              onPress={() => handleSend()}
              disabled={!inputText.trim() || sending}
              accessibilityLabel="Send message"
              activeOpacity={0.85}
            >
              <SendIcon size={18} color={colors.textOnPrimary} />
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flexContainer: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.screenPadding,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  headerBadge: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    fontFamily: typography.fontFamilyDisplay,
    color: colors.textPrimary,
  },
  headerSubtitle: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontFamily: typography.fontFamily,
    marginTop: 1,
  },
  clearButton: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearButtonDisabled: {
    opacity: 0.55,
  },
  disclaimerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.screenPadding,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  disclaimerText: {
    flex: 1,
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontFamily: typography.fontFamily,
  },
  listContent: {
    paddingHorizontal: spacing.screenPadding,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  listContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  centerState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl,
  },
  loadingText: {
    marginTop: spacing.md,
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xl,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: radius.full,
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emptyTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    fontFamily: typography.fontFamilyDisplay,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  emptySubtitle: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: spacing.xl,
  },
  chipsGrid: {
    width: '100%',
    gap: spacing.sm,
  },
  starterChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    ...shadows.sm,
  },
  starterChipText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.medium,
    color: colors.textPrimary,
  },
  messageRow: {
    marginBottom: spacing.md,
    flexDirection: 'row',
  },
  messageRowUser: {
    justifyContent: 'flex-end',
  },
  messageRowAssistant: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '86%',
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.md,
  },
  userBubble: {
    backgroundColor: colors.primary,
    borderBottomRightRadius: radius.xs,
    ...shadows.sm,
  },
  assistantBubble: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: radius.xs,
    ...shadows.sm,
  },
  typingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm + 2,
  },
  typingText: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
  },
  bubbleText: {
    fontSize: typography.sizes.base,
    lineHeight: 22,
    fontFamily: typography.fontFamily,
  },
  userBubbleText: {
    color: colors.textOnPrimary,
  },
  assistantBubbleText: {
    color: colors.textPrimary,
  },
  actionsContainer: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  actionCard: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  actionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  actionTypeBadge: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  actionTypeText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.primary,
  },
  actionMealType: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  actionSummary: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  actionMetricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
    marginBottom: spacing.md,
  },
  metricPill: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  metricValue: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
    color: colors.textPrimary,
  },
  metricText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.semibold,
  },
  confirmButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.sm + 2,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },
  confirmButtonDisabled: {
    opacity: 0.7,
  },
  confirmButtonText: {
    color: colors.textOnPrimary,
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
  },
  confirmedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs + 2,
    backgroundColor: colors.primaryLight,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  confirmedText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.primary,
  },
  inputWrapper: {
    paddingHorizontal: spacing.screenPadding,
    paddingTop: spacing.xs,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.xl,
    paddingLeft: spacing.md + 2,
    paddingRight: spacing.xs + 2,
    paddingVertical: spacing.xs + 2,
    ...shadows.md,
  },
  textInput: {
    flex: 1,
    maxHeight: 110,
    minHeight: 38,
    fontSize: typography.sizes.base,
    color: colors.textPrimary,
    fontFamily: typography.fontFamily,
    paddingTop: Platform.OS === 'ios' ? 8 : 6,
    paddingBottom: Platform.OS === 'ios' ? 8 : 6,
    paddingRight: spacing.sm,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: colors.textTertiary,
    opacity: 0.6,
  },
  upgradeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginHorizontal: spacing.screenPadding,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  upgradeBannerTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.textPrimary,
  },
  upgradeBannerSub: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  upgradeBannerBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  upgradeBannerBtnText: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textOnPrimary,
  },
});
