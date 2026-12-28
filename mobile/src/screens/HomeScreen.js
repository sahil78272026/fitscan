import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  Animated,
  TouchableOpacity,
  RefreshControl,
  TextInput,
  ActivityIndicator,
  Platform,
  Alert,
  Image,
  Modal,
  Keyboard,
  KeyboardAvoidingView,
  PanResponder,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Circle, Rect } from 'react-native-svg';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { colors, typography, spacing, radius, shadows } from '../theme';
import { useToast } from '../context/ToastContext';
import { Card, Button, Badge } from '../components/ui';
import MealDetailModal from '../components/MealDetailModal';
import MealCard from '../components/MealCard';
import { applyUpdatedMealToSummary } from '../utils/formatPortion';
import DynamicGreetingHeader from '../components/DynamicGreetingHeader';
import ContextualMilestoneCard from '../components/ContextualMilestoneCard';
import { estimateMealCost } from '../utils/mealCostEstimator';
import { getPlannedMealStatus } from '../utils/plannedMealStatus';
import {
  getDailySummary,
  getCalendarMonth,
  getAdherenceStats,
  getMorningBriefing,
  logMeal,
  scanMealImage,
  scanMealImageBase64,
  deleteMeal,
  updateMeal,
  updateFoodItemPortion,
  getSettings,
  logWeight,
  getWeightHistory,
} from '../services/api';
import { uploadMealImageToFirebase, auth } from '../services/firebase';
import RecentMealsChips from '../components/RecentMealsChips';
import AdherenceCard from '../components/AdherenceCard';
import MorningBriefingCard from '../components/MorningBriefingCard';
import OnboardingModal from '../components/OnboardingModal';
import MealPlanSelectorModal from '../components/MealPlanSelectorModal';
import MissedMealBanner from '../components/MissedMealBanner';
import CalorieRing, { getCalorieTargetStatus } from '../components/CalorieRing';
import {
  useHomeMotionScene,
  MotionStreakBanner,
  MotionCalorieHeroCard,
  MotionQuickLogCard,
  MotionFloatingLogButton,
} from '../components/MotionHomeElements';
import MotionProBadge from '../components/MotionProBadge';
import HealthPointsCard, { computeHealthPoints } from '../components/HealthPointsCard';
import { RecedeExit } from '../motion/RecedeExit';
import useSubscription from '../hooks/useSubscription';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';

// --- Semantic Vector SVG Icons (Zero Raw Emojis) ---

function DumbbellIcon({ size = 20, color = colors.primary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 5v14M18 5v14M2 8v8M22 8v8M6 12h12"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function FlameIcon({ size = 16, color = colors.primary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M8.5 14.5A2.5 2.5 0 0011 17c1.38 0 2.5-1.12 2.5-2.5 0-1.63-1.07-2.91-1.5-3.5-.43.59-1.5 1.87-1.5 3.5zM12 2c-1.5 3-4.5 5.5-4.5 9.5a6.5 6.5 0 0013 0c0-4-3-6.5-4.5-9.5-1 2-2.5 3-4 0z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function AlertTriangleIcon({ size = 18, color = colors.danger }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ZapIcon({ size = 16, color = colors.primary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SearchIcon({ size = 16, color = colors.textSecondary }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="7" stroke={color} strokeWidth="2" />
      <Path d="M21 21l-4.35-4.35" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function PlateUtensilsIcon({ size = 32, color = colors.textMuted }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth="1.8" />
      <Circle cx="12" cy="12" r="5" stroke={color} strokeWidth="1.4" strokeDasharray="2 2" />
      <Path d="M12 7v10" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

function CloseIcon({ size = 14, color = colors.textSecondary }) {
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

function CheckCircleIcon({ size = 14, color = colors.protein }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="2" />
      <Path
        d="M8 12l2.5 2.5L16 9"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function MoonIcon({ size = 14, color = colors.hydrationSky }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const getInitialMealType = () => {
  const hour = new Date().getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  if (hour < 19) return 'snack';
  return 'dinner';
};

const parseDateParam = (param) => {
  if (!param) return null;
  if (param instanceof Date) return param;
  if (typeof param === 'string') {
    const parts = param.split('-');
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
        return new Date(y, m, d, 12, 0, 0);
      }
    }
  }
  return null;
};

export default function HomeScreen({ navigation, route, user, onLogout }) {
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, Platform.OS === 'android' ? 12 : 0);

  const {
    hasAccess,
    isPro,
    refreshSubscription,
    requireAccess,
    handleApiError,
  } = useSubscription(user);

  const { showToast } = useToast();

  const [selectedDate, setSelectedDate] = useState(
    () => parseDateParam(route?.params?.selectedDate) || new Date()
  );

  useEffect(() => {
    const newDate = parseDateParam(route?.params?.selectedDate);
    if (newDate) {
      setSelectedDate(newDate);
      navigation.setParams({ selectedDate: undefined });
    }
  }, [route?.params?.selectedDate, navigation]);
  const [summary, setSummary] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [rawInput, setRawInput] = useState('');
  const [mealType, setMealType] = useState(getInitialMealType);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newWeight, setNewWeight] = useState('');
  const [previewImage, setPreviewImage] = useState(null);
  const [weightData, setWeightData] = useState(null);

  // Planned Meals State
  const [loggingPlannedMeal, setLoggingPlannedMeal] = useState(null);
  const [selectedPlannedMealModal, setSelectedPlannedMealModal] = useState(null);

  // Calendar State
  const [calendarData, setCalendarData] = useState(null);
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth() + 1);

  // Adherence & Streak State
  const [adherenceStats, setAdherenceStats] = useState(null);

  // Morning Briefing State
  const [morningBriefing, setMorningBriefing] = useState(null);
  const [briefingDismissed, setBriefingDismissed] = useState(false);

  // Onboarding & Meal Plan State
  const [wizardOpen, setWizardOpen] = useState(false);
  const [planSelectorOpen, setPlanSelectorOpen] = useState(false);
  const [userSettings, setUserSettings] = useState(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [missedScrollSignal, setMissedScrollSignal] = useState(0);
  const [quickLogSheetOpen, setQuickLogSheetOpen] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [pendingPhotoAsset, setPendingPhotoAsset] = useState(null);
  const [pendingPhotoNote, setPendingPhotoNote] = useState('');
  const cameraRef = useRef(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const sheetDragY = useRef(new Animated.Value(420)).current;
  const closeQuickLogSheet = useCallback(() => {
    Keyboard.dismiss();
    Animated.timing(sheetDragY, {
      toValue: 460,
      duration: 200,
      useNativeDriver: true,
    }).start(() => {
      setQuickLogSheetOpen(false);
    });
  }, [sheetDragY]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e?.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const compressMealPhoto = useCallback(async (asset) => {
    try {
      const maxDim = 1024;
      let actions = [{ resize: { width: maxDim } }];
      if (asset.width && asset.height) {
        if (asset.width > maxDim || asset.height > maxDim) {
          actions =
            asset.width >= asset.height
              ? [{ resize: { width: maxDim } }]
              : [{ resize: { height: maxDim } }];
        } else {
          actions = [];
        }
      }
      const manipResult = await ImageManipulator.manipulateAsync(
        asset.uri,
        actions,
        { compress: 0.70, format: ImageManipulator.SaveFormat.JPEG, base64: true }
      );
      return { uri: manipResult.uri, base64: manipResult.base64 || null };
    } catch (e) {
      if (__DEV__) console.warn('ImageManipulator compression error:', e);
      return { uri: asset.uri, base64: asset.base64 || null };
    }
  }, []);

  const processAndLogPhoto = useCallback(
    async (asset, descriptionOverride) => {
      if (!asset?.uri) return;
      const finalDescription =
        typeof descriptionOverride === 'string'
          ? descriptionOverride.trim()
          : rawInput.trim();
      setScanningPhoto(true);
      try {
        const processed = await compressMealPhoto(asset);
        const currentUid = auth?.currentUser?.uid || 'user';
        const mealDate = formatDateStr(selectedDate);
        const pendingUpload = uploadMealImageToFirebase(
          processed.uri,
          false,
          currentUid
        ).catch((err) => {
          if (__DEV__) console.warn('Firebase photo upload failed:', err);
          return null;
        });

        const uploadedImageUrl = await Promise.race([
          pendingUpload,
          new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);

        const createdMeal = processed.base64
          ? await scanMealImageBase64(
              processed.base64,
              finalDescription,
              mealType,
              mealDate,
              uploadedImageUrl
            )
          : await scanMealImage(
              processed.uri,
              finalDescription,
              mealType,
              mealDate,
              uploadedImageUrl
            );

        if (createdMeal?.id && !uploadedImageUrl) {
          pendingUpload.then((finalUrl) => {
            if (finalUrl) {
              updateMeal(createdMeal.id, { image_url: finalUrl }).catch(() => {});
            }
          });
        }

        if (createdMeal?.id) {
          try {
            const cacheUri =
              processed.uri ||
              (processed.base64 ? `data:image/jpeg;base64,${processed.base64}` : null);
            if (cacheUri) {
              await AsyncStorage.setItem(
                `fitscan_local_meal_img_${createdMeal.id}`,
                cacheUri
              );
            }
          } catch (_cacheErr) {
            // Non-blocking cache write
          }
        }

        setRawInput('');
        await loadData();
        showToast({
          type: 'success',
          title: 'Meal Logged',
          message: createdMeal?.meal_name
            ? `${createdMeal.meal_name} added from photo.`
            : 'Meal analyzed and added to your diary.',
          badge: mealType,
        });
      } catch (err) {
        if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to scan meals.')) {
          return;
        }
        Alert.alert('Scan Failed', err?.message || 'Unable to analyze meal photo.');
      } finally {
        setScanningPhoto(false);
      }
    },
    [compressMealPhoto, selectedDate, rawInput, mealType, loadData, showToast, handleApiError]
  );

  const openCameraDirect = useCallback(async () => {
    setQuickLogSheetOpen(false);
    Keyboard.dismiss();
    if (!requireAccess('Upgrade to CoreControl Pro to scan meals with AI.')) {
      return;
    }
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      Alert.alert(
        'Goal Required',
        'Please set your fitness and calorie goal before scanning meals.',
        [
          { text: 'Set Goal', onPress: () => setWizardOpen(true) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }
    try {
      let granted = cameraPermission?.granted;
      if (!granted) {
        const res = await requestCameraPermission();
        granted = res?.granted;
      }
      if (!granted) {
        Alert.alert('Permission Denied', 'Camera access is needed to take meal photos.');
        return;
      }
      setCameraOpen(true);
    } catch (err) {
      Alert.alert('Error', err?.message || 'Unable to open camera.');
    }
  }, [requireAccess, userSettings, cameraPermission, requestCameraPermission]);

  const handleCaptureFromCamera = useCallback(async () => {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.8,
        base64: false,
      });
      setCameraOpen(false);
      if (photo?.uri) {
        setPendingPhotoNote(rawInput.trim());
        setPendingPhotoAsset(photo);
      }
    } catch (err) {
      Alert.alert('Error', err?.message || 'Unable to capture photo.');
    } finally {
      setCapturing(false);
    }
  }, [capturing, rawInput]);

  const handleGalleryFromCamera = useCallback(async () => {
    setCameraOpen(false);
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Photo library access is needed to select meal photos.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        base64: false,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        setPendingPhotoNote(rawInput.trim());
        setPendingPhotoAsset(result.assets[0]);
      }
    } catch (err) {
      Alert.alert('Error', err?.message || 'Unable to select image.');
    }
  }, [rawInput]);

  const handleConfirmPendingPhoto = useCallback(async () => {
    const asset = pendingPhotoAsset;
    const note = pendingPhotoNote;
    Keyboard.dismiss();
    setPendingPhotoAsset(null);
    setPendingPhotoNote('');
    if (asset) {
      await processAndLogPhoto(asset, note);
    }
  }, [pendingPhotoAsset, pendingPhotoNote, processAndLogPhoto]);

  const handleCancelPendingPhoto = useCallback(() => {
    Keyboard.dismiss();
    setPendingPhotoAsset(null);
    setPendingPhotoNote('');
  }, []);

  const handleRetakePendingPhoto = useCallback(() => {
    Keyboard.dismiss();
    setPendingPhotoAsset(null);
    setPendingPhotoNote('');
    setCameraOpen(true);
  }, []);

  useEffect(() => {
    if (quickLogSheetOpen) {
      sheetDragY.setValue(420);
      Animated.spring(sheetDragY, {
        toValue: 0,
        stiffness: 170,
        damping: 26,
        mass: 1,
        useNativeDriver: true,
      }).start();
    }
  }, [quickLogSheetOpen, sheetDragY]);

  const sheetPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_, gs) =>
        gs.dy > 6 && Math.abs(gs.dy) > Math.abs(gs.dx) * 1.3,
      onMoveShouldSetPanResponder: (_, gs) =>
        gs.dy > 6 && Math.abs(gs.dy) > Math.abs(gs.dx) * 1.3,
      onPanResponderMove: (_, gs) => {
        if (gs.dy > 0) sheetDragY.setValue(gs.dy);
      },
      onPanResponderRelease: (_, gs) => {
        if (gs.dy > 55 || gs.vy > 0.6) {
          Animated.timing(sheetDragY, {
            toValue: 460,
            duration: 200,
            useNativeDriver: true,
          }).start(() => {
            setQuickLogSheetOpen(false);
          });
        } else {
          Animated.spring(sheetDragY, {
            toValue: 0,
            stiffness: 170,
            damping: 26,
            mass: 1,
            useNativeDriver: true,
          }).start();
        }
      },
    })
  ).current;
  const lastScrollShakeYRef = useRef(0);
  const [deletingMealIds, setDeletingMealIds] = useState([]);
  const hasCheckedOnboarding = React.useRef(false);
  const isInitialMountDate = React.useRef(true);
  const isDataLoadingRef = React.useRef(false);
  const hasLoadedOnceRef = React.useRef(false);
  const lastFetchedAtRef = React.useRef(0);

  // Deterministic motion-ui scene timeline (pure renderAt(t))
  const motionFrame = useHomeMotionScene();
  const scrollViewRef = useRef(null);
  const quickLogYRef = useRef(0);
  const quickLogInputRef = useRef(null);

  const handleFabLogMeal = () => {
    if (!isToday) {
      setSelectedDate(new Date());
    }
    setQuickLogSheetOpen(true);
  };

  // Animated scroll tracking for buttery-smooth header streak transition
  const scrollY = useRef(new Animated.Value(0)).current;

  const headerStreakOpacity = scrollY.interpolate({
    inputRange: [25, 60],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const headerStreakTranslateY = scrollY.interpolate({
    inputRange: [25, 60],
    outputRange: [6, 0],
    extrapolate: 'clamp',
  });

  const headerStreakScale = scrollY.interpolate({
    inputRange: [25, 60],
    outputRange: [0.85, 1],
    extrapolate: 'clamp',
  });

  const handleScroll = (event) => {
    const offsetY = event.nativeEvent.contentOffset.y;
    const scrolled = offsetY > 25;
    if (scrolled !== isScrolled) {
      setIsScrolled(scrolled);
    }
    if (Math.abs(offsetY - lastScrollShakeYRef.current) > 90) {
      lastScrollShakeYRef.current = offsetY;
      setMissedScrollSignal((n) => n + 1);
    }
  };

  const formatDateStr = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const isToday = formatDateStr(selectedDate) === formatDateStr(new Date());

  // Active Plan parsing for Planned Meals widget
  const activePlan = useMemo(() => {
    const raw = userSettings?.selected_meal_plan;
    if (!raw) return null;
    if (typeof raw === 'object') return Object.keys(raw).length > 0 ? raw : null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0 ? parsed : null;
    } catch {
      return null;
    }
  }, [userSettings]);

  const isPlannedMealLogged = useCallback(
    (plannedMeal) => {
      return getPlannedMealStatus(plannedMeal, summary?.meals).status !== 'unlogged';
    },
    [summary?.meals]
  );

  const isDinnerLogged = useMemo(() => {
    if (!activePlan?.meals?.length) return false;
    const dinnerMeal = activePlan.meals.find(
      (m) => (m.meal_type || '').toLowerCase().includes('dinner')
    );
    return dinnerMeal ? isPlannedMealLogged(dinnerMeal) : false;
  }, [activePlan?.meals, isPlannedMealLogged]);

  const areAllPlannedMealsLogged = useMemo(() => {
    if (!activePlan?.meals?.length) return false;
    return activePlan.meals.every((m) => isPlannedMealLogged(m));
  }, [activePlan?.meals, isPlannedMealLogged]);

  const isDayNutritionComplete = isDinnerLogged || areAllPlannedMealsLogged;

  const getNextUpMealIndex = useCallback(
    (meals = []) => {
      if (!meals || !meals.length) return -1;

      // 1. Check if dinner is already logged
      const dinnerMeal = meals.find(
        (m) => (m.meal_type || '').toLowerCase().includes('dinner')
      );
      const isDinnerDone = dinnerMeal ? isPlannedMealLogged(dinnerMeal) : false;

      // 2. Check if all planned meals are logged
      const areAllDone = meals.every((m) => isPlannedMealLogged(m));

      // If dinner is logged OR all meals are logged, the day's planned meal cycle is finished
      if (isDinnerDone || areAllDone) {
        return -1;
      }

      // 3. Identify all remaining unlogged meals
      const unloggedSlots = meals
        .map((m, idx) => ({ meal: m, idx, logged: isPlannedMealLogged(m) }))
        .filter((item) => !item.logged);

      if (unloggedSlots.length === 0) return -1;

      // 4. Map current hour to target meal type
      const hour = new Date().getHours();
      let targetType = 'dinner';
      if (hour < 11) targetType = 'breakfast';
      else if (hour < 16) targetType = 'lunch';
      else if (hour < 19) targetType = 'snack';

      const getNormalizedType = (m) => {
        const t = (m.meal_type || '').toLowerCase().trim();
        if (t.includes('breakfast')) return 'breakfast';
        if (t.includes('lunch')) return 'lunch';
        if (t.includes('snack')) return 'snack';
        if (t.includes('dinner')) return 'dinner';
        return t;
      };

      // If the meal for the current time slot is unlogged, pick it
      const currentMatch = unloggedSlots.find(
        (item) => getNormalizedType(item.meal) === targetType
      );
      if (currentMatch) return currentMatch.idx;

      // If the current slot is already logged, advance to next upcoming unlogged slot in chronological order
      const mealOrder = ['breakfast', 'lunch', 'snack', 'dinner'];
      const currentOrderIdx = mealOrder.indexOf(targetType);
      for (let i = currentOrderIdx + 1; i < mealOrder.length; i++) {
        const aheadMatch = unloggedSlots.find(
          (item) => getNormalizedType(item.meal) === mealOrder[i]
        );
        if (aheadMatch) return aheadMatch.idx;
      }

      // Fallback: earliest unlogged meal
      return unloggedSlots[0].idx;
    },
    [isPlannedMealLogged]
  );

  const nextUpIndex = useMemo(
    () => getNextUpMealIndex(activePlan?.meals || []),
    [getNextUpMealIndex, activePlan?.meals]
  );

  const handleLogPlannedMeal = async (plannedMeal) => {
    if (!requireAccess('Upgrade to CoreControl Pro to log planned meals.')) {
      return false;
    }
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      Alert.alert(
        'Goal Required',
        'Please set your fitness and calorie goal before logging meals.',
        [
          { text: 'Set Goal', onPress: () => setWizardOpen(true) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return false;
    }
    const mealTypeLower = (plannedMeal.meal_type || 'lunch').toLowerCase();
    try {
      setLoggingPlannedMeal(mealTypeLower);
      const dateStr = formatDateStr(selectedDate);
      await logMeal(plannedMeal.dish_name, mealTypeLower, dateStr);
      await loadData();
      showToast({
        type: 'success',
        title: 'Planned Meal Logged',
        message: `${plannedMeal.dish_name} added to today's diary.`,
        badge: plannedMeal.meal_type || 'Meal',
        calories: plannedMeal.calories,
        macros: {
          protein: plannedMeal.protein,
          carbs: plannedMeal.carbs,
          fat: plannedMeal.fat,
        },
      });
      if (selectedPlannedMealModal) {
        setSelectedPlannedMealModal(null);
      }
      return true;
    } catch (err) {
      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to log meals.')) {
        return false;
      }
      Alert.alert('Logging Failed', err.message || 'Failed to log planned meal.');
      return false;
    } finally {
      setLoggingPlannedMeal(null);
    }
  };

  const fetchCalendar = useCallback(async (y, m) => {
    try {
      const res = await getCalendarMonth(y, m);
      setCalendarData(res);
    } catch (err) {
      console.warn('Calendar fetch error:', err);
    }
  }, []);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (isDataLoadingRef.current) return;
    isDataLoadingRef.current = true;
    try {
      if (!silent && !hasLoadedOnceRef.current) {
        setLoading(true);
      }
      setLoadError(null);
      const dateStr = formatDateStr(selectedDate);

      // Prioritize critical query first: getDailySummary
      const sumData = await getDailySummary(dateStr);
      setSummary(sumData);
      hasLoadedOnceRef.current = true;
      lastFetchedAtRef.current = Date.now();
      
      const selYear = selectedDate.getFullYear();
      const selMonth = selectedDate.getMonth() + 1;
      setCalendarYear(selYear);
      setCalendarMonth(selMonth);

      // Fetch core user settings and adherence stats
      const settingsPromise = getSettings().then((settings) => {
        setUserSettings(settings);
        // Until a user fixes their metrics, it reappears:
        if (!settings?.height_cm || !settings?.weight_kg) {
          setWizardOpen(true);
        } else if (!hasCheckedOnboarding.current) {
          hasCheckedOnboarding.current = true;
        }
      }).catch(() => null);

      const adherencePromise = getAdherenceStats().then(setAdherenceStats).catch(() => null);

      await Promise.all([settingsPromise, adherencePromise]);

      // Release loading state as soon as critical summary and settings are ready
      setLoading(false);

      // Defer/stagger non-critical queries (weight history & morning briefing) to prevent connection pool starvation
      const secondaryPromises = [
        getWeightHistory(30).then(setWeightData).catch(() => null),
      ];

      if (isToday && hasAccess) {
        secondaryPromises.push(
          (async () => {
            try {
              const todayStr = formatDateStr(new Date());
              const dismissed = await AsyncStorage.getItem('briefing_dismissed_date');
              if (dismissed === todayStr) {
                setBriefingDismissed(true);
                return;
              }
              const briefingRes = await getMorningBriefing();
              if (briefingRes && briefingRes.visible && briefingRes.briefing) {
                setMorningBriefing(briefingRes);
              }
            } catch (bErr) {
              handleApiError(bErr);
            }
          })()
        );
      }

      await Promise.all(secondaryPromises);
    } catch (err) {
      handleApiError(err);
      if (__DEV__) {
        console.warn('Dashboard load error:', err);
      }
      setLoadError(err.message || 'Unable to connect to server. Please check your internet connection.');
    } finally {
      setLoading(false);
      setRefreshing(false);
      isDataLoadingRef.current = false;
    }
  }, [selectedDate, isToday, hasAccess, handleApiError]);

  const handleWizardComplete = (updatedSettings) => {
    setUserSettings(updatedSettings);
    setWizardOpen(false);
    loadData();
  };

  const handlePlanSelected = (updatedSettings) => {
    setUserSettings(updatedSettings);
    setPlanSelectorOpen(false);
    loadData();
  };

  const handleTriggerMealLog = (targetType, defaultDish) => {
    if (targetType) {
      setMealType(targetType.toLowerCase());
    }
    if (defaultDish) {
      setRawInput(defaultDish);
    }
    setQuickLogSheetOpen(true);
  };

  // Automatically reload data whenever selectedDate changes (skips duplicate execution on initial mount since useFocusEffect runs on mount)
  useEffect(() => {
    if (isInitialMountDate.current) {
      isInitialMountDate.current = false;
      return;
    }
    loadData({ silent: hasLoadedOnceRef.current });
  }, [selectedDate, loadData]);

  useFocusEffect(
    useCallback(() => {
      const today = new Date();
      if (
        !route?.params?.selectedDate &&
        formatDateStr(selectedDate) !== formatDateStr(today)
      ) {
        setSelectedDate(today);
      } else {
        const isFresh =
          hasLoadedOnceRef.current && Date.now() - lastFetchedAtRef.current < 15000;
        if (!isFresh) {
          loadData({ silent: hasLoadedOnceRef.current });
        }
      }
      refreshSubscription();
    }, [loadData, refreshSubscription, route?.params?.selectedDate, selectedDate])
  );

  const handleLogMeal = async () => {
    if (!requireAccess('Upgrade to CoreControl Pro to log meals to your diary.')) {
      return;
    }
    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
      Alert.alert(
        'Goal Required',
        'Please set your fitness and calorie goal before logging meals.',
        [
          { text: 'Set Goal', onPress: () => setWizardOpen(true) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }
    if (!rawInput.trim()) {
      Alert.alert('Empty Input', 'Please type a meal description or use photo scan.');
      return;
    }
    Keyboard.dismiss();
    setSubmitting(true);
    try {
      const dateStr = formatDateStr(selectedDate);
      await logMeal(rawInput.trim(), mealType, dateStr);
      setRawInput('');
      await loadData();
      showToast({
        type: 'success',
        title: 'Meal Logged',
        message: `${rawInput.trim()} logged to diary.`,
        badge: mealType,
      });
    } catch (err) {
      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to log meals.')) {
        return;
      }
      Alert.alert('Error', err.message || 'Failed to log meal');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteMeal = async (mealId) => {
    if (!requireAccess('Upgrade to CoreControl Pro to modify or delete logged meals.')) {
      return;
    }
    Alert.alert('Delete Meal', 'Are you sure you want to remove this meal?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setDeletingMealIds((prev) => [...prev, mealId]);
          try {
            await Promise.all([
              deleteMeal(mealId),
              new Promise((r) => setTimeout(r, 380)),
            ]);
            await loadData({ silent: true });
          } catch (err) {
            if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to manage logged meals.')) {
              return;
            }
            Alert.alert('Error', 'Failed to delete meal');
          } finally {
            setDeletingMealIds((prev) => prev.filter((id) => id !== mealId));
          }
        },
      },
    ]);
  };

  const handleUpdateMealType = async (mealId, newMealType) => {
    if (!requireAccess('Upgrade to CoreControl Pro to update meal type.')) {
      return;
    }
    try {
      const updatedMeal = await updateMeal(mealId, { meal_type: newMealType });
      setSummary((prev) => applyUpdatedMealToSummary(prev, updatedMeal));
      showToast({
        type: 'success',
        title: 'Meal Updated',
        message: `Moved to ${newMealType}.`,
      });
    } catch (err) {
      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to update meals.')) {
        return;
      }
      Alert.alert('Update Failed', err.message || 'Could not update meal type.');
      throw err;
    }
  };

  const handleUpdateItemPortion = async (mealId, itemId, newQuantity) => {
    if (!requireAccess('Upgrade to CoreControl Pro to adjust meal portions.')) {
      return;
    }
    try {
      const updatedMeal = await updateFoodItemPortion(mealId, itemId, newQuantity);
      setSummary((prev) => applyUpdatedMealToSummary(prev, updatedMeal));
    } catch (err) {
      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to adjust meal portions.')) {
        return;
      }
      Alert.alert('Update Failed', err.message || 'Could not update meal portion.');
      throw err;
    }
  };

  const handleQuickLogWeight = async () => {
    if (!requireAccess('Upgrade to CoreControl Pro to log weight entries.')) {
      return;
    }
    const w = parseFloat(newWeight);
    if (!w || w < 25 || w > 300) {
      Alert.alert('Invalid Weight', 'Please enter a valid weight between 25 and 300 kg');
      return;
    }
    try {
      await logWeight(w);
      setNewWeight('');
      showToast({
        type: 'success',
        title: 'Weight Saved',
        message: `Recorded ${w} kg to your progress diary.`,
        badge: `${w} kg`,
      });
      await loadData();
    } catch (err) {
      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to log weight entries.')) {
        return;
      }
      Alert.alert('Error', 'Failed to log weight');
    }
  };

  const consumedCals = summary?.total_calories || 0;
  const goalCals = summary?.calorie_goal || 2000;
  const calorieTarget = getCalorieTargetStatus(consumedCals, goalCals);
  const remainingCals = calorieTarget.remaining;
  const isSurplus = calorieTarget.status === 'exceeded';
  const surplusCals = calorieTarget.surplus;
  const calPercent = calorieTarget.percent;

  const dateLabel = selectedDate.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      {/* Top Header */}
      <View style={[styles.topHeader, { paddingTop: topInset }, isScrolled && styles.topHeaderShadow]}>
        <View style={styles.logoRow}>
          <DumbbellIcon size={22} color={colors.primary} />
          <Text style={styles.logoText}>CoreControl</Text>
          {isPro && <MotionProBadge compact />}
        </View>

        {/* Smooth Animated Streak Pill moving to header when scrolling past banner */}
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.headerCenter,
            {
              opacity: headerStreakOpacity,
              transform: [
                { translateY: headerStreakTranslateY },
                { scale: headerStreakScale },
              ],
            },
          ]}
        >
          <TouchableOpacity
            style={styles.streakHeaderPill}
            onPress={() => navigation.navigate('Progress')}
            activeOpacity={0.8}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel={`Streak: ${adherenceStats?.current_streak ?? 0} days. Tap to view streak and achievements.`}
          >
            <FlameIcon size={13} color={colors.primary} />
            <Text style={styles.streakHeaderText}>
              {adherenceStats?.current_streak ?? 0}d
            </Text>
          </TouchableOpacity>
        </Animated.View>

        <View style={styles.headerRight}>
          <Text style={styles.dateLabel}>{dateLabel}</Text>
        </View>
      </View>

      <Animated.ScrollView
        ref={scrollViewRef}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: true, listener: handleScroll }
        )}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadData();
            }}
            tintColor={colors.primary}
          />
        }
      >
        {/* Offline / Connection Error Banner with Tap to Retry */}
        {loadError && (
          <View style={styles.errorBannerContainer}>
            <View style={styles.errorBannerLeft}>
              <AlertTriangleIcon size={20} color={colors.danger} />
              <View style={{ flex: 1 }}>
                <Text style={styles.errorBannerTitle}>Connection Error</Text>
                <Text style={styles.errorBannerSubtitle} numberOfLines={2}>
                  {loadError}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={() => loadData()}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Tap to Retry"
            >
              <Text style={styles.retryButtonText}>Tap to Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Dynamic Personalized Greeting Header */}
        <DynamicGreetingHeader
          user={user}
          userSettings={userSettings}
          summary={summary}
          navigation={navigation}
          adherenceStats={adherenceStats}
        />

        {/* Redesigned Motion-UI Streak & Weekly Adherence Banner */}
        <MotionStreakBanner
          streakDays={adherenceStats?.current_streak ?? 0}
          weeklyAdherence={adherenceStats?.weekly_adherence_score ?? 0}
          frame={motionFrame}
          onPress={() => navigation.navigate('Progress')}
        />

        {/* Redesigned Motion-UI Daily Calorie Budget, Macro & Health Points Hero Card */}
        <MotionCalorieHeroCard
          consumedCals={consumedCals}
          goalCals={goalCals}
          protein={summary?.total_protein || 0}
          proteinGoal={summary?.protein_goal || 150}
          carbs={summary?.total_carbs || 0}
          carbsGoal={summary?.carbs_goal || 200}
          fat={summary?.total_fat || 0}
          fatGoal={summary?.fat_goal || 65}
          mealCount={summary?.meal_count || 0}
          healthPoints={computeHealthPoints({
            eatenCals: consumedCals,
            goalCals,
            protein: summary?.total_protein || 0,
            proteinGoal: summary?.protein_goal || 150,
            mealCount: summary?.meal_count || 0,
            waterMl: summary?.water_ml || 0,
            waterGoal: userSettings?.water_goal_ml || 2500,
            steps: summary?.steps || 0,
            stepsGoal: userSettings?.steps_goal || 8000,
          }).total}
          frame={motionFrame}
          onPressRing={() =>
            navigation.navigate('ActivityDetail', {
              selectedDate: formatDateStr(selectedDate),
              summary,
            })
          }
          onPressFooter={() =>
            navigation.navigate('ActivityDetail', {
              selectedDate: formatDateStr(selectedDate),
              summary,
            })
          }
        />

        {/* Today's Planned Meals Quick-Access Widget (disabled: replaced by logged-meal suggestions) */}
        {false && isToday && activePlan?.meals?.length > 0 && (
          <View style={styles.plannedMealsContainer}>
            <View style={styles.plannedHeaderRow}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Text style={styles.cardTitle}>Today's Planned Meals</Text>
                  {isDayNutritionComplete && (
                    <Badge
                      variant="success"
                      size="sm"
                      label="All Set for Today"
                      icon={<CheckCircleIcon size={12} color={colors.protein} />}
                    />
                  )}
                </View>
                {(isDayNutritionComplete || activePlan.title) && (
                  <Text style={styles.plannedSubTitle}>
                    {isDayNutritionComplete
                      ? areAllPlannedMealsLogged
                        ? '100% of daily scheduled meals logged • Rest & recover'
                        : 'Dinner completed • Evening nutrition goal reached'
                      : activePlan.title}
                  </Text>
                )}
              </View>
              <TouchableOpacity
                onPress={() => navigation.navigate('Meals')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="View full meal plan schedule"
              >
                <Text style={styles.viewPlanLink}>View Plan →</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.plannedScrollRow}
            >
              {isDayNutritionComplete && (
                <Card
                  variant="emerald"
                  style={styles.completedDayCard}
                  onPress={() => navigation.navigate('Meals')}
                  accessibilityRole="button"
                  accessibilityLabel="Daily meals completed. Tap to view full meal schedule."
                >
                  {/* Header */}
                  <View style={styles.plannedCardHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <CheckCircleIcon size={14} color={colors.protein} />
                      <Text style={[styles.plannedTypeTag, { color: colors.protein }]}>
                        {areAllPlannedMealsLogged ? '100% COMPLETE' : 'DINNER LOGGED'}
                      </Text>
                    </View>
                    <Badge variant="success" size="sm" label="All Set" />
                  </View>

                  {/* Headline */}
                  <Text style={styles.plannedDishName} numberOfLines={2}>
                    {areAllPlannedMealsLogged
                      ? 'All Daily Meals Accounted For'
                      : 'Evening Nutrition Logged'}
                  </Text>

                  {/* Summary row */}
                  <View style={styles.plannedMacroRow}>
                    <Text style={styles.plannedMacroText}>
                      {summary?.meal_count != null ? summary.meal_count : activePlan.meals.length} meals logged • {summary?.total_calories != null ? summary.total_calories : (activePlan.daily_calories || 0)} kcal
                    </Text>
                  </View>

                  {/* Rest & Recover Badge */}
                  <View style={styles.plannedActionArea}>
                    <View style={styles.completionRestBadge}>
                      <MoonIcon size={13} color={colors.hydrationSky} />
                      <Text style={styles.completionRestText}>
                        Rest & Recover for Tomorrow
                      </Text>
                    </View>
                  </View>
                </Card>
              )}

              {activePlan.meals.map((m, idx) => {
                const typeLower = (m.meal_type || 'lunch').toLowerCase();
                const mealStatus = getPlannedMealStatus(m, summary?.meals);
                const isCurrentSlot = nextUpIndex === idx;
                const isLoggingThis = loggingPlannedMeal === typeLower;
                const costInfo = estimateMealCost(m, activePlan, userSettings);

                return (
                  <Card
                    key={idx}
                    variant={isCurrentSlot ? 'highlight' : 'default'}
                    style={[
                      styles.plannedMealCard,
                      isCurrentSlot && { borderColor: colors.primary },
                    ]}
                    onPress={() => setSelectedPlannedMealModal(m)}
                  >
                    {/* Header */}
                    <View style={styles.plannedCardHeader}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.plannedTypeTag}>{(m.meal_type || 'MEAL').toUpperCase()}</Text>
                        {isCurrentSlot && (
                          <Badge variant="primary" size="sm" label="Next Up" />
                        )}
                      </View>
                      <Text style={styles.plannedCals}>{m.calories} kcal</Text>
                    </View>

                    {/* Dish Title */}
                    <Text style={styles.plannedDishName} numberOfLines={2}>
                      {m.dish_name}
                    </Text>

                    {/* Macros & Cost Badges */}
                    <View style={styles.plannedMacroRow}>
                      <Text style={[styles.plannedMacroText, { fontVariant: ['tabular-nums'] }]}>
                        P: <Text style={{ color: colors.protein, fontWeight: '700' }}>{m.protein ?? 0}g</Text> • C: {m.carbs ?? 0}g • F: {m.fat ?? 0}g
                      </Text>
                      <Badge variant="warning" size="sm" label={costInfo.formatted} />
                    </View>

                    {/* 1-Tap Action / Status Area */}
                    <View style={styles.plannedActionArea}>
                      {mealStatus.status === 'on_plan' ? (
                        <Badge
                          variant="success"
                          label="Logged to Diary"
                          size="md"
                          style={{ width: '100%', justifyContent: 'center' }}
                        />
                      ) : mealStatus.status === 'substituted' ? (
                        <View style={styles.substitutedBox}>
                          <Text style={styles.substitutedBadgeText}>Substituted</Text>
                          {mealStatus.summaryLabel ? (
                            <Text
                              style={[styles.substitutedSummaryText, { fontVariant: ['tabular-nums'] }]}
                              numberOfLines={2}
                            >
                              {mealStatus.summaryLabel}
                            </Text>
                          ) : null}
                        </View>
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          fullWidth
                          title="Log to Today"
                          loading={isLoggingThis}
                          onPress={() => handleLogPlannedMeal(m)}
                        />
                      )}
                    </View>
                  </Card>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Morning Welcome Feedback & Improvements Card */}
        {isToday && morningBriefing && !briefingDismissed && (
          <MorningBriefingCard
            briefingData={morningBriefing}
            onDismiss={async () => {
              setBriefingDismissed(true);
              const todayStr = formatDateStr(new Date());
              await AsyncStorage.setItem('briefing_dismissed_date', todayStr);
            }}
            onLogBreakfast={() => {
              setMealType('breakfast');
            }}
          />
        )}

        {/* Missed Meal Alert Banner */}
        {isToday && (
          <MissedMealBanner
            user={user}
            userSettings={userSettings}
            summary={summary}
            isToday={isToday}
            onLogMeal={handleTriggerMealLog}
            scrollSignal={missedScrollSignal}
          />
        )}

        {/* Logged Meals List */}
        <View style={styles.card}>
          <View style={styles.mealsHeader}>
            <Text style={styles.cardTitle}>Logged Meals</Text>
            <Badge label={`${summary?.meal_count || 0} meals`} variant="neutral" size="sm" />
          </View>

          {summary?.meals?.length === 0 ? (
            <View style={styles.emptyBox}>
              <PlateUtensilsIcon size={36} color={colors.primary} />
              <Text style={styles.emptyTitle}>
                {!isToday
                  ? 'No meals logged for this date'
                  : (summary?.recent_items?.length || 0) > 0 ||
                      (adherenceStats?.current_streak || 0) > 0 ||
                      (adherenceStats?.total_logged_days || 0) > 0
                    ? 'No meals logged yet today'
                    : 'Log your first meal'}
              </Text>
              {isToday && (
                <>
                  <Text style={styles.emptyText}>
                    {(summary?.recent_items?.length || 0) > 0 ||
                    (adherenceStats?.current_streak || 0) > 0 ||
                    (adherenceStats?.total_logged_days || 0) > 0
                      ? 'Snap a photo or log your next meal.'
                      : 'Log 3 meals to unlock smart picks from your own food.'}
                  </Text>
                  <View style={styles.emptyActionsRow}>
                    <TouchableOpacity
                      style={styles.emptyPrimaryBtn}
                      onPress={openCameraDirect}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel="Scan first meal photo"
                    >
                      <Text style={styles.emptyPrimaryBtnText}>Scan Photo</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.emptySecondaryBtn}
                      onPress={handleFabLogMeal}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel="Type first meal"
                    >
                      <Text style={styles.emptySecondaryBtnText}>Type Meal</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          ) : (
            summary?.meals?.map((m) => (
              <RecedeExit key={m.id} exiting={deletingMealIds.includes(m.id)}>
                <MealCard
                  meal={m}
                  isToday={isToday}
                  onDelete={handleDeleteMeal}
                  onPreviewImage={setPreviewImage}
                  onUpdateItemPortion={handleUpdateItemPortion}
                  onUpdateMealType={handleUpdateMealType}
                />
              </RecedeExit>
            ))
          )}
        </View>
      </Animated.ScrollView>

      {/* Floating Bottom-Right Log Meal Button */}
      <MotionFloatingLogButton
        frame={motionFrame}
        onPress={handleFabLogMeal}
        bottomInset={insets.bottom}
      />

      {/* Phase 2: One-Handed Quick Log + Scan Bottom Sheet */}
      <Modal
        visible={quickLogSheetOpen}
        transparent
        animationType="fade"
        onRequestClose={closeQuickLogSheet}
      >
        <View
          style={[
            styles.quickSheetOverlay,
            keyboardHeight > 0 && { paddingBottom: keyboardHeight + 16 },
          ]}
        >
          <TouchableOpacity
            style={styles.quickSheetBackdrop}
            activeOpacity={1}
            onPress={closeQuickLogSheet}
            accessibilityLabel="Close quick log sheet"
          />
          <Animated.View
            {...sheetPanResponder.panHandlers}
            style={[
              styles.quickSheetContainer,
              {
                paddingBottom:
                  keyboardHeight > 0 ? 12 : Math.max(insets.bottom, 12) + 8,
                transform: [{ translateY: sheetDragY }],
              },
            ]}
          >
            <View style={styles.quickSheetHandleRow}>
              <View style={styles.quickSheetHandle} />
              {keyboardHeight > 0 ? (
                <TouchableOpacity
                  style={styles.quickSheetHeaderCancelBtn}
                  onPress={closeQuickLogSheet}
                  activeOpacity={0.75}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel logging meal"
                >
                  <Text style={styles.quickSheetHeaderCancelText}>Cancel</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              bounces={false}
              contentContainerStyle={styles.quickSheetScrollContent}
            >
            <MotionQuickLogCard
              inputRef={quickLogInputRef}
              mealType={mealType}
              onSelectMealType={setMealType}
              rawInput={rawInput}
              onChangeRawInput={setRawInput}
              isInputFocused={isInputFocused}
              onFocusInput={() => setIsInputFocused(true)}
              onBlurInput={() => setIsInputFocused(false)}
              submitting={submitting}
              onSubmitMeal={async () => {
                await handleLogMeal();
                setQuickLogSheetOpen(false);
              }}
              onScanPhoto={openCameraDirect}
              frame={motionFrame}
              recentChips={
                <RecentMealsChips
                  recentItems={summary?.recent_items}
                  currentMealType={mealType}
                  onSelectSuggestion={(itemName) => {
                    setRawInput((prev) => {
                      const trimmed = prev.trim();
                      if (!trimmed) return itemName;
                      return `${trimmed}, ${itemName}`;
                    });
                  }}
                  onQuickLog={async (item) => {
                    if (!requireAccess('Upgrade to CoreControl Pro to quick-log meals.')) {
                      return;
                    }
                    if (!userSettings?.height_cm || !userSettings?.weight_kg) {
                      Alert.alert(
                        'Goal Required',
                        'Please set your fitness and calorie goal before logging meals.',
                        [
                          { text: 'Set Goal', onPress: () => setWizardOpen(true) },
                          { text: 'Cancel', style: 'cancel' },
                        ]
                      );
                      return;
                    }
                    const itemMealType = (item.meal_type || mealType).toLowerCase();
                    try {
                      setSubmitting(true);
                      const dateStr = formatDateStr(selectedDate);
                      await logMeal(item.name, itemMealType, dateStr);
                      await loadData();
                      setQuickLogSheetOpen(false);
                      showToast({
                        type: 'success',
                        title: 'Meal Logged',
                        message: `${item.name} added to today's diary.`,
                        badge: itemMealType,
                      });
                    } catch (err) {
                      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to log meals.')) {
                        return;
                      }
                      Alert.alert('Logging Failed', err.message || 'Failed to log meal.');
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  disabled={submitting}
                />
              }
            />
              {keyboardHeight === 0 ? (
                <TouchableOpacity
                  style={styles.quickSheetCancelBtn}
                  onPress={closeQuickLogSheet}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel logging meal"
                >
                  <Text style={styles.quickSheetCancelBtnText}>Cancel</Text>
                </TouchableOpacity>
              ) : null}
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>

      {/* Direct In-App Camera Modal (One-Tap Capture -> Instant Analyze & Log) */}
      <Modal
        visible={cameraOpen}
        animationType="slide"
        onRequestClose={() => setCameraOpen(false)}
      >
        <View style={styles.cameraContainer}>
          <CameraView ref={cameraRef} style={styles.cameraPreview} facing="back">
            <View style={[styles.cameraTopOverlay, { paddingTop: Math.max(insets.top, 16) }]}>
              <View style={styles.cameraHintPill}>
                <Text style={styles.cameraHintText}>45° angle · Full plate + spoon</Text>
              </View>
            </View>

            <View style={styles.cameraFrameGuide} pointerEvents="none">
              <Svg width={220} height={220} viewBox="0 0 220 220" fill="none">
                <Rect
                  x="8"
                  y="8"
                  width="204"
                  height="204"
                  rx="24"
                  stroke="rgba(16, 185, 129, 0.7)"
                  strokeWidth="2"
                  strokeDasharray="8 6"
                />
                <Circle
                  cx="110"
                  cy="110"
                  r="64"
                  stroke="rgba(255, 255, 255, 0.45)"
                  strokeWidth="1.5"
                  strokeDasharray="5 5"
                />
              </Svg>
            </View>

            <View style={[styles.cameraBottomBar, { paddingBottom: Math.max(insets.bottom, 20) }]}>
              <TouchableOpacity
                style={styles.cameraSideBtn}
                onPress={handleGalleryFromCamera}
                activeOpacity={0.8}
              >
                <Text style={styles.cameraSideBtnText}>Gallery</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.shutterOuter}
                onPress={handleCaptureFromCamera}
                disabled={capturing}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Capture meal photo"
              >
                <View style={styles.shutterInner} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cameraSideBtn}
                onPress={() => setCameraOpen(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.cameraSideBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
          </CameraView>
        </View>
      </Modal>

      {/* Optional Description Confirm Sheet after Snapping/Picking Photo */}
      <Modal
        visible={Boolean(pendingPhotoAsset)}
        transparent
        animationType="fade"
        onRequestClose={handleCancelPendingPhoto}
      >
        <View
          style={[
            styles.quickSheetOverlay,
            keyboardHeight > 0 && { paddingBottom: keyboardHeight },
          ]}
        >
          <TouchableOpacity
            style={styles.quickSheetBackdrop}
            activeOpacity={1}
            onPress={handleCancelPendingPhoto}
            accessibilityLabel="Cancel photo confirmation"
          />
          <View
            style={[
              styles.photoConfirmSheet,
              { paddingBottom: keyboardHeight > 0 ? 12 : Math.max(insets.bottom, 12) + 8 },
            ]}
          >
            <Text style={styles.photoConfirmTitle}>Add note (optional)</Text>
            {pendingPhotoAsset?.uri ? (
              <Image
                source={{ uri: pendingPhotoAsset.uri }}
                style={styles.photoConfirmThumb}
                resizeMode="cover"
              />
            ) : null}
            <TextInput
              style={styles.photoConfirmInput}
              placeholder="e.g. 2 ghee rotis, less oil, half bowl dal"
              placeholderTextColor={colors.textMuted || colors.textSecondary}
              value={pendingPhotoNote}
              onChangeText={setPendingPhotoNote}
              multiline
              maxLength={200}
              returnKeyType="done"
              blurOnSubmit
              onSubmitEditing={handleConfirmPendingPhoto}
            />
            <TouchableOpacity
              style={styles.photoConfirmPrimaryBtn}
              onPress={handleConfirmPendingPhoto}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Analyze and log meal photo"
            >
              <Text style={styles.photoConfirmPrimaryBtnText}>Analyze & Log</Text>
            </TouchableOpacity>
            <View style={styles.photoConfirmSecondaryRow}>
              <TouchableOpacity
                style={styles.photoConfirmSecondaryBtn}
                onPress={handleRetakePendingPhoto}
                activeOpacity={0.8}
              >
                <Text style={styles.photoConfirmSecondaryBtnText}>Retake</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.photoConfirmSecondaryBtn}
                onPress={handleCancelPendingPhoto}
                activeOpacity={0.8}
              >
                <Text style={styles.photoConfirmSecondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Instant Photo Scan Loading Overlay */}
      <Modal visible={scanningPhoto} transparent animationType="fade">
        <View style={styles.scanningOverlay}>
          <View style={styles.scanningCard}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.scanningTitle}>Analyzing meal...</Text>
            <Text style={styles.scanningSub}>Estimating calories & macros</Text>
          </View>
        </View>
      </Modal>

      {/* Meal Image Full Preview Modal */}
      <Modal
        visible={!!previewImage}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setPreviewImage(null)}
      >
        <View style={styles.imageModalBg}>
          <TouchableOpacity
            style={styles.imageModalClose}
            onPress={() => setPreviewImage(null)}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <CloseIcon size={14} color={colors.textPrimary} />
              <Text style={styles.imageModalCloseText}>Close</Text>
            </View>
          </TouchableOpacity>
          {previewImage && (
            <Image
              source={{ uri: previewImage }}
              style={styles.imageModalImg}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>

      {/* Onboarding Wizard Modal for New Users */}
      <OnboardingModal
        visible={wizardOpen}
        initialSettings={userSettings}
        onClose={() => setWizardOpen(false)}
        onComplete={handleWizardComplete}
      />

      {/* AI Meal Plan Generator Modal */}
      <MealPlanSelectorModal
        visible={planSelectorOpen}
        onClose={() => setPlanSelectorOpen(false)}
        onPlanSelected={handlePlanSelected}
        onBackToWizard={() => {
          setPlanSelectorOpen(false);
          setWizardOpen(true);
        }}
      />

      {/* Shared Meal Detail Modal */}
      <MealDetailModal
        visible={Boolean(selectedPlannedMealModal)}
        meal={selectedPlannedMealModal}
        selectedPlan={activePlan}
        userSettings={userSettings}
        isAlreadyLogged={isPlannedMealLogged(selectedPlannedMealModal)}
        isLogging={loggingPlannedMeal === (selectedPlannedMealModal?.meal_type || '').toLowerCase()}
        onLogMeal={handleLogPlannedMeal}
        onClose={() => setSelectedPlannedMealModal(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  plannedMealsContainer: {
    marginBottom: spacing.cardPadding || 16,
  },
  plannedHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.cardPadding || 16,
    marginBottom: spacing.sm || 8,
  },
  plannedSubTitle: {
    fontSize: typography?.sizes?.xs || 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  viewPlanLink: {
    color: colors.primary,
    fontSize: typography?.sizes?.sm || 13,
    fontWeight: '700',
  },
  plannedScrollRow: {
    paddingHorizontal: spacing.cardPadding || 16,
    gap: spacing.sm || 8,
  },
  plannedMealCard: {
    width: 250,
    minHeight: 170,
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
  completedDayCard: {
    width: 250,
    minHeight: 170,
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    borderWidth: 1.5,
  },
  completionRestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.surfaceElevated,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.md || 10,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.20)',
  },
  completionRestText: {
    fontSize: typography?.sizes?.xs || 11,
    fontWeight: '600',
    color: colors.hydrationSky,
  },
  plannedCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  plannedTypeTag: {
    fontSize: typography?.sizes?.xs || 11,
    fontWeight: '700',
    color: colors.primary,
  },
  plannedCals: {
    fontSize: typography?.sizes?.xs || 11,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  plannedDishName: {
    fontSize: typography?.sizes?.sm || 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 8,
    minHeight: 38,
  },
  plannedMacroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  plannedMacroText: {
    fontSize: typography?.sizes?.xs || 11,
    color: colors.textSecondary,
  },
  plannedActionArea: {
    minHeight: 38,
    justifyContent: 'center',
  },
  substitutedBox: {
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 3,
  },
  substitutedBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  substitutedSummaryText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textPrimary,
    lineHeight: 15,
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    zIndex: 20,
  },
  topHeaderShadow: {
    borderBottomColor: colors.border,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.primary,
  },
  proHeaderBadge: {
    backgroundColor: colors.primary,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  proHeaderBadgeText: {
    color: colors.textOnPrimary || '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerAvatarBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  headerAvatarImg: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  headerAvatarPlaceholder: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surfaceElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerAvatarText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: 'bold',
  },
  streakHeaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radius.full || 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 4,
  },
  streakHeaderText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  streakBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full || 999,
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginBottom: 16,
    gap: 8,
    ...(shadows.sm || {}),
  },
  streakBannerText: {
    color: colors.textPrimary,
    fontSize: 13,
  },
  boldText: {
    fontWeight: 'bold',
    color: colors.primary,
  },
  streakDot: {
    color: colors.textSecondary,
  },
  streakBannerSub: {
    color: colors.textSecondary,
    fontSize: 12,
    flex: 1,
  },
  streakArrow: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: 'bold',
  },
  dateLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  scroll: {
    padding: 16,
    paddingBottom: 140,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg || 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
    ...(shadows.sm || {}),
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.textPrimary,
    marginBottom: 12,
  },
  fitRingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 12,
  },
  fitRingCasing3D: {
    width: 156,
    height: 156,
    borderRadius: 78,
    backgroundColor: colors.surface,
    padding: 3,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.border,
    elevation: 4,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
  fitRingOuter: {
    width: 142,
    height: 142,
    borderRadius: 71,
    borderWidth: 7,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderTopColor: colors.primary,
    borderLeftColor: colors.primary,
    borderRightColor: '#4A7C3D',
    borderBottomColor: colors.primaryLight,
  },
  fitRingInner: {
    width: 114,
    height: 114,
    borderRadius: 57,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fitRingValue: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.5,
  },
  fitRingSub: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 2,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  nutritionBudgetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  nutritionBudgetSub: {
    fontSize: typography?.sizes?.xs || 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  deficitStatusPill: {
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  deficitStatusDeficit: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  deficitStatusSurplus: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  deficitStatusText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.protein,
  },
  nutritionCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fitStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 12,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  fitStatItem: {
    alignItems: 'center',
    flex: 1,
  },
  fitStatVal: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  fitStatLbl: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  fitStatDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.borderSubtle,
  },
  miniMacroTracksContainer: {
    paddingTop: 8,
    paddingBottom: 4,
    gap: 8,
  },
  miniMacroTrackItem: {
    marginBottom: 4,
  },
  miniMacroTrackHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  miniMacroTrackName: {
    fontSize: 11,
    fontWeight: '600',
  },
  miniMacroTrackPct: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  miniMacroTrackBg: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surfaceElevated,
    overflow: 'hidden',
  },
  miniMacroTrackFill: {
    height: 4,
    borderRadius: 2,
  },
  fitFooterLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  fitStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  fitFooterHint: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  fitFooterArrow: {
    fontSize: 13,
    color: colors.primary,
    fontWeight: 'bold',
  },
  quickLogCard: {
    padding: 20,
    marginBottom: 16,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 18,
    borderWidth: 1,
    ...(shadows.sm || {}),
  },
  quickLogHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  quickLogHeaderLeft: {
    flex: 1,
    marginRight: 8,
  },
  quickLogTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  quickLogTitle: {
    fontSize: typography?.sizes?.md || 16,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  quickLogSubTitle: {
    fontSize: typography?.sizes?.xs || 12,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  quickLogInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md || 12,
    paddingHorizontal: 16,
    minHeight: 48,
    marginBottom: 16,
  },
  quickLogInputFocused: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceActive,
  },
  quickLogTextInput: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: typography?.sizes?.base || 14,
    paddingVertical: 12,
    marginLeft: 8,
  },
  quickLogClearBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 6,
  },
  quickLogTypeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  quickLogTypePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.pill || 999,
    paddingVertical: 8,
    paddingHorizontal: 6,
    minHeight: 36,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickLogTypePillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
    ...(shadows.primaryGlow || {}),
  },
  quickLogTypePillText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  quickLogTypePillTextActive: {
    color: colors.textOnPrimary,
    fontWeight: '700',
  },
  quickLogActionRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
  },
  quickLogBtnFlex: {
    flex: 1,
  },
  mealsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 12,
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  imageModalBg: {
    flex: 1,
    backgroundColor: 'rgba(8, 9, 12, 0.94)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  imageModalClose: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 54 : 32,
    right: 20,
    zIndex: 10,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  imageModalCloseText: {
    color: colors.textPrimary,
    fontWeight: 'bold',
    fontSize: 14,
  },
  imageModalImg: {
    width: '100%',
    height: '80%',
    borderRadius: 12,
  },
  errorBannerContainer: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  errorBannerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  errorBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  errorBannerSubtitle: {
    fontSize: 12,
    color: colors.dangerText,
    lineHeight: 16,
  },
  retryButton: {
    backgroundColor: colors.primary,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignSelf: 'center',
  },
  retryButtonText: {
    color: colors.textOnPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  quickSheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(24, 38, 25, 0.45)',
  },
  quickSheetBackdrop: {
    flex: 1,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  emptyActionsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    maxWidth: 320,
    marginTop: 8,
  },
  emptyPrimaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyPrimaryBtnText: {
    color: colors.textOnPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  emptySecondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySecondaryBtnText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  quickSheetContainer: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 14,
    paddingTop: 10,
    maxHeight: '92%',
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  quickSheetScrollContent: {
    paddingBottom: 4,
  },
  quickSheetHandleRow: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 30,
    paddingTop: 4,
    paddingBottom: 10,
  },
  quickSheetHeaderCancelBtn: {
    position: 'absolute',
    right: 2,
    top: 0,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  quickSheetHeaderCancelText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  quickSheetHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.borderHover || colors.border,
  },
  quickSheetCancelBtn: {
    marginTop: 10,
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickSheetCancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  cameraContainer: {
    flex: 1,
    backgroundColor: '#000',
  },
  cameraPreview: {
    flex: 1,
    justifyContent: 'space-between',
  },
  cameraTopOverlay: {
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  cameraHintPill: {
    backgroundColor: 'rgba(11, 15, 23, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.45)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  cameraHintText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
  },
  cameraFrameGuide: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingTop: 16,
    backgroundColor: 'rgba(11, 15, 23, 0.68)',
  },
  cameraSideBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    minWidth: 74,
    alignItems: 'center',
  },
  cameraSideBtnText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '600',
  },
  shutterOuter: {
    width: 70,
    height: 70,
    borderRadius: 35,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  shutterInner: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
  },
  scanningOverlay: {
    flex: 1,
    backgroundColor: 'rgba(24, 38, 25, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  scanningCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    paddingVertical: 24,
    paddingHorizontal: 28,
    alignItems: 'center',
    gap: 8,
  },
  scanningTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 6,
  },
  scanningSub: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  photoConfirmSheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 12,
  },
  photoConfirmTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  photoConfirmThumb: {
    width: '100%',
    height: 150,
    borderRadius: 14,
    backgroundColor: colors.surfaceElevated || colors.surface,
  },
  photoConfirmInput: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.textPrimary,
    minHeight: 54,
    textAlignVertical: 'top',
  },
  photoConfirmPrimaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoConfirmPrimaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textOnPrimary,
  },
  photoConfirmSecondaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  photoConfirmSecondaryBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoConfirmSecondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
});
