import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  Image,
  Alert,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
  Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Svg, { Path, Circle, Rect } from 'react-native-svg';
import { logMeal, scanMealImage, scanMealImageBase64, updateMeal, getSettings, getDailySummary } from '../services/api';
import { uploadMealImageToFirebase, auth } from '../services/firebase';
import { ScreenHeader, Button } from '../components/ui';
import { colors, spacing, typography, radius } from '../theme';
import { spring, clamp01 } from '../motion/spring';
import OnboardingModal from '../components/OnboardingModal';
import RecentMealsChips from '../components/RecentMealsChips';
import useSubscription from '../hooks/useSubscription';
import { useToast } from '../context/ToastContext';

export default function ScanMealScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const {
    requireAccess,
    handleApiError,
  } = useSubscription();

  const [userSettings, setUserSettings] = useState(null);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [imageUri, setImageUri] = useState(null);
  const [photoBase64, setPhotoBase64] = useState(null);
  const [rawInput, setRawInput] = useState('');
  const [mealType, setMealType] = useState('lunch');
  const [loading, setLoading] = useState(false);
  const [recentItems, setRecentItems] = useState([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [glowT, setGlowT] = useState(0);
  const cameraRef = useRef(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  useEffect(() => {
    const dt = 1 / 30;
    let current = 0;
    const id = setInterval(() => {
      current = (current + dt) % 2.4;
      setGlowT(current);
    }, 1000 / 30);
    return () => clearInterval(id);
  }, []);

  const glowEnvelope = clamp01(spring(glowT, 'soft', 0, 1));
  const glowPulse = 0.5 + 0.5 * Math.sin(glowT * Math.PI * 1.6);
  const scanBoxGlowOpacity = glowEnvelope * (0.28 + 0.42 * glowPulse);

  const mealDate = route?.params?.mealDate || null;

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      getSettings().catch(() => null),
      getDailySummary(mealDate || undefined).catch(() => null),
    ]).then(([settings, summaryData]) => {
      if (!isMounted) return;
      if (settings) {
        setUserSettings(settings);
        if (!settings?.height_cm || !settings?.weight_kg) {
          setGoalModalOpen(true);
        }
      }
      if (Array.isArray(summaryData?.recent_items)) {
        setRecentItems(summaryData.recent_items);
      }
    });
    return () => {
      isMounted = false;
    };
  }, [mealDate]);

  const hasGoals = Boolean(userSettings?.height_cm && userSettings?.weight_kg);

  const compressImage = async (asset) => {
    try {
      const maxDim = 1024;
      let actions = [];
      if (asset.width && asset.height) {
        if (asset.width > maxDim || asset.height > maxDim) {
          if (asset.width >= asset.height) {
            actions = [{ resize: { width: maxDim } }];
          } else {
            actions = [{ resize: { height: maxDim } }];
          }
        }
      } else {
        actions = [{ resize: { width: maxDim } }];
      }

      const manipResult = await ImageManipulator.manipulateAsync(
        asset.uri,
        actions,
        { compress: 0.70, format: ImageManipulator.SaveFormat.JPEG, base64: true }
      );
      return {
        uri: manipResult.uri,
        base64: manipResult.base64,
      };
    } catch (e) {
      if (__DEV__) console.warn('ImageManipulator compression error, fallback to asset:', e);
      return {
        uri: asset.uri,
        base64: asset.base64 || null,
      };
    }
  };

  const pickImage = async () => {
    if (!requireAccess('Upgrade to CoreControl Pro to scan and log meals.')) {
      return;
    }
    if (!hasGoals) {
      Alert.alert(
        'Goal Required',
        'Please set your fitness and calorie goal before scanning meals.',
        [
          { text: 'Set Goal', onPress: () => setGoalModalOpen(true) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Camera roll access is needed to upload meal photos.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        base64: false,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const processed = await compressImage(asset);
        setImageUri(processed.uri);
        if (processed.base64) {
          setPhotoBase64(processed.base64);
        }
      }
    } catch (err) {
      if (__DEV__) {
        console.warn('Image picker error:', err);
      }
      Alert.alert('Error', err.message || 'Unable to select image. Please try again.');
    }
  };

  const takePhoto = async () => {
    if (!requireAccess('Upgrade to CoreControl Pro to scan meal photos.')) {
      return;
    }
    if (!hasGoals) {
      Alert.alert(
        'Goal Required',
        'Please set your fitness and calorie goal before scanning meals.',
        [
          { text: 'Set Goal', onPress: () => setGoalModalOpen(true) },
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
      Alert.alert('Error', err.message || 'Unable to open camera.');
    }
  };

  const handleCaptureFromCamera = async () => {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.8,
        base64: false,
      });
      setCameraOpen(false);
      if (photo?.uri) {
        const processed = await compressImage(photo);
        setImageUri(processed.uri);
        if (processed.base64) {
          setPhotoBase64(processed.base64);
        }
      }
    } catch (err) {
      Alert.alert('Error', err.message || 'Unable to capture photo.');
    } finally {
      setCapturing(false);
    }
  };

  const handleGalleryFromCamera = async () => {
    setCameraOpen(false);
    await pickImage();
  };

  const handleLogMeal = async () => {
    if (!requireAccess('Upgrade to CoreControl Pro to scan and log meals.')) {
      return;
    }
    if (!hasGoals) {
      Alert.alert(
        'Goal Required',
        'Please set your fitness and calorie goal before logging meals.',
        [
          { text: 'Set Goal', onPress: () => setGoalModalOpen(true) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }

    if (!rawInput.trim() && !imageUri && !photoBase64) {
      if (Platform.OS === 'web') {
        alert('Please describe your meal or select an image.');
      } else {
        Alert.alert('Empty Input', 'Please describe your meal or select an image.');
      }
      return;
    }

    setLoading(true);
    try {
      let uploadedImageUrl = null;
      const currentUid = auth?.currentUser?.uid || 'user';

      let createdMeal = null;
      let pendingUploadPromise = null;
      if (photoBase64) {
        const uploadSource = imageUri || photoBase64;
        const isB64Flag = !imageUri;
        pendingUploadPromise = uploadMealImageToFirebase(uploadSource, isB64Flag, currentUid)
          .catch((uploadErr) => {
            console.warn('Firebase photo upload failed, proceeding with scan:', uploadErr);
            return null;
          });

        uploadedImageUrl = await Promise.race([
          pendingUploadPromise,
          new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);

        createdMeal = await scanMealImageBase64(photoBase64, rawInput.trim(), mealType, mealDate, uploadedImageUrl);
      } else if (imageUri) {
        pendingUploadPromise = uploadMealImageToFirebase(imageUri, false, currentUid)
          .catch((uploadErr) => {
            console.warn('Firebase photo upload failed, proceeding with scan:', uploadErr);
            return null;
          });

        uploadedImageUrl = await Promise.race([
          pendingUploadPromise,
          new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);

        createdMeal = await scanMealImage(imageUri, rawInput.trim(), mealType, mealDate, uploadedImageUrl);
      } else {
        createdMeal = await logMeal(rawInput.trim(), mealType, mealDate);
      }

      // If Firebase upload completed after the meal was created, backfill image_url
      if (createdMeal?.id && !uploadedImageUrl && pendingUploadPromise) {
        pendingUploadPromise.then((finalUrl) => {
          if (finalUrl) {
            updateMeal(createdMeal.id, { image_url: finalUrl }).catch(() => {});
          }
        });
      }

      // If an image was taken/picked, cache its local URI for this meal ID so it displays immediately in Logged Meals
      if (createdMeal?.id && (imageUri || photoBase64)) {
        try {
          const cacheUri = imageUri || `data:image/jpeg;base64,${photoBase64}`;
          await AsyncStorage.setItem(`fitscan_local_meal_img_${createdMeal.id}`, cacheUri);
        } catch (cacheErr) {
          if (__DEV__) console.warn('Failed to cache local meal image URI:', cacheErr);
        }
      }

      showToast({
        type: 'success',
        title: 'Meal Logged',
        message: createdMeal?.dish_name
          ? `${createdMeal.dish_name} logged to diary.`
          : 'AI calorie analysis completed and added to diary.',
        badge: mealType,
        calories: createdMeal?.calories,
        macros: createdMeal ? {
          protein: createdMeal.protein,
          carbs: createdMeal.carbs,
          fat: createdMeal.fat,
        } : null,
      });
      navigation.goBack();
    } catch (err) {
      if (handleApiError(err, 'Your 7-day free trial has ended. Upgrade to scan and log meals.')) {
        return;
      }
      if (Platform.OS === 'web') {
        alert('Error: ' + (err.message || 'Failed to log meal'));
      } else {
        Alert.alert('Error', err.message || 'Failed to log meal');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Header: ScreenHeader handles insets.top cleanly with seamless surface color */}
      <ScreenHeader
        title="Log & Scan Meal"
        subtitle="AI Calorie & Macro Scanner"
        onBack={() => navigation.goBack()}
        safeArea={true}
        backgroundColor={colors.surface}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardAvoid}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 24) + 16 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Goal Warning Banner if goals not configured */}
          {!hasGoals && userSettings && (
            <View style={styles.goalBanner}>
              <Text style={styles.goalBannerTitle}>Goal Setup Required</Text>
              <Text style={styles.goalBannerDesc}>
                Set your fitness and calorie goal to enable AI photo scanning and personalized macro tracking.
              </Text>
              <TouchableOpacity
                style={styles.goalBannerBtn}
                onPress={() => setGoalModalOpen(true)}
                activeOpacity={0.8}
              >
                <Text style={styles.goalBannerBtnText}>Set Goals Now</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Split Photo Picker: Take Photo | Choose from Gallery */}
          <View style={styles.imageBoxGlowWrap}>
            <View
              pointerEvents="none"
              style={[
                styles.imageBoxGlowRing,
                { opacity: scanBoxGlowOpacity },
              ]}
            />
            {imageUri ? (
              <TouchableOpacity style={styles.imageBox} onPress={pickImage} activeOpacity={0.85}>
                <Image source={{ uri: imageUri }} style={styles.previewImage} />
                <View style={styles.replaceOverlay}>
                  <Text style={styles.replaceOverlayText}>Tap to change photo</Text>
                </View>
              </TouchableOpacity>
            ) : (
              <View style={styles.splitPickerRow}>
                <TouchableOpacity
                  style={styles.splitPickerCard}
                  onPress={takePhoto}
                  activeOpacity={0.82}
                  accessibilityRole="button"
                  accessibilityLabel="Take Photo"
                >
                  <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
                    <Path
                      d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"
                      stroke={colors.primary}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <Circle cx="12" cy="13" r="4" stroke={colors.primary} strokeWidth="2" />
                  </Svg>
                  <Text style={styles.splitPickerTitle}>Take Photo</Text>
                  <Text style={styles.splitPickerSub}>Open camera</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.splitPickerCard}
                  onPress={pickImage}
                  activeOpacity={0.82}
                  accessibilityRole="button"
                  accessibilityLabel="Choose from Gallery"
                >
                  <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
                    <Rect x="3" y="3" width="18" height="18" rx="3" stroke={colors.primary} strokeWidth="2" />
                    <Circle cx="8.5" cy="8.5" r="1.5" fill={colors.primary} />
                    <Path
                      d="M21 15l-5-5L5 21"
                      stroke={colors.primary}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </Svg>
                  <Text style={styles.splitPickerTitle}>Gallery</Text>
                  <Text style={styles.splitPickerSub}>Choose photo</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* Compact Photo Framing Strip */}
          <View style={styles.guideStrip}>
            <View style={styles.guideChipRow}>
              <View style={styles.guideChip}>
                <Text style={styles.guideChipText}>45° angle</Text>
              </View>
              <View style={styles.guideChip}>
                <Text style={styles.guideChipText}>Full plate + spoon</Text>
              </View>
              <View style={styles.guideChip}>
                <Text style={styles.guideChipText}>Good light</Text>
              </View>
            </View>
          </View>

          {/* Text Input for meal description */}
          <Text style={styles.label}>Meal Description (Optional)</Text>
          <TextInput
            style={styles.textInput}
            placeholder="e.g. 2 eggs, 1 slice toast with butter"
            placeholderTextColor={colors.textSecondary}
            value={rawInput}
            onChangeText={setRawInput}
          />

          {/* Meal Type selector */}
          <Text style={styles.label}>Meal Type</Text>
          <View style={styles.typeRow}>
            {['breakfast', 'lunch', 'snack', 'dinner'].map((type) => (
              <TouchableOpacity
                key={type}
                style={[styles.typeBtn, mealType === type && styles.typeBtnActive]}
                onPress={() => setMealType(type)}
                activeOpacity={0.75}
              >
                <Text style={[styles.typeText, mealType === type && styles.typeTextActive]}>
                  {type.charAt(0).toUpperCase() + type.slice(1)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Previously Eaten Meals */}
          <RecentMealsChips
            recentItems={recentItems}
            currentMealType={mealType}
            onSelectSuggestion={(itemName) => {
              setRawInput((prev) => {
                const trimmed = prev.trim();
                if (!trimmed) return itemName;
                return `${trimmed}, ${itemName}`;
              });
            }}
            onQuickLog={async (item) => {
              if (!requireAccess('Upgrade to CoreControl Pro to quick-log meals.')) return;
              if (!hasGoals) {
                setGoalModalOpen(true);
                return;
              }
              setLoading(true);
              try {
                await logMeal(item.name, mealType, mealDate);
                showToast(`Logged ${item.name}`);
                navigation.goBack();
              } catch (err) {
                if (!handleApiError(err)) {
                  Alert.alert('Error', err.message || 'Could not quick-log meal.');
                }
              } finally {
                setLoading(false);
              }
            }}
            disabled={loading}
          />

          {/* Submit Action */}
          <Button
            title="Analyze & Log Meal"
            onPress={handleLogMeal}
            loading={loading}
            fullWidth
            size="lg"
            style={styles.submitBtn}
          />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Onboarding Goal Setup Modal */}
      <OnboardingModal
        visible={goalModalOpen}
        initialSettings={userSettings}
        onClose={() => setGoalModalOpen(false)}
        onComplete={(updated) => {
          setUserSettings(updated);
          setGoalModalOpen(false);
        }}
      />

      {/* In-App Camera Modal with Framing Guide & Gallery Upload */}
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboardAvoid: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.screenPadding || 16,
  },
  goalBanner: {
    backgroundColor: colors.primaryLight,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radius.md || 12,
    padding: 16,
    marginBottom: 16,
  },
  goalBannerTitle: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
    marginBottom: 4,
  },
  goalBannerDesc: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 12,
  },
  goalBannerBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.sm || 8,
    paddingVertical: 9,
    paddingHorizontal: 14,
    alignSelf: 'flex-start',
  },
  goalBannerBtnText: {
    color: colors.textOnPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  imageBoxGlowWrap: {
    position: 'relative',
    marginBottom: 16,
  },
  imageBoxGlowRing: {
    position: 'absolute',
    top: -4,
    left: -4,
    right: -4,
    bottom: -4,
    borderRadius: 20, // outer 20 - pad 4 = inner 16
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: 'rgba(46, 107, 52, 0.06)',
  },
  imageBox: {
    height: 190,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderStyle: 'dashed',
    overflow: 'hidden',
  },
  splitPickerRow: {
    flexDirection: 'row',
    gap: 10,
    height: 164,
  },
  splitPickerCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.primaryBorder || colors.border,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 12,
  },
  splitPickerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  splitPickerSub: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  replaceOverlay: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    backgroundColor: 'rgba(26, 36, 26, 0.72)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
  },
  replaceOverlayText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderIcon: {
    fontSize: 36,
    marginBottom: 8,
  },
  placeholderText: {
    color: colors.textSecondary,
    fontSize: typography?.sizes?.sm || 13,
  },
  guideStrip: {
    marginBottom: 16,
  },
  guideChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  guideChip: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.22)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  guideChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primary || '#10B981',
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
    backgroundColor: colors.primary || '#10B981',
  },
  mediaRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 18,
  },
  mediaBtn: {
    flex: 1,
    minHeight: 48, // Guaranteed >= 48dp touch target
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md || 10,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  mediaBtnText: {
    color: colors.primary,
    fontSize: typography?.sizes?.sm || 13,
    fontWeight: '600',
  },
  label: {
    fontSize: typography?.sizes?.sm || 13,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  textInput: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md || 10,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textPrimary,
    fontSize: typography?.sizes?.base || 15,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 48, // Guaranteed >= 48dp touch target
    marginBottom: 18,
  },
  typeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 24,
  },
  typeBtn: {
    flex: 1,
    minHeight: 48, // Upgraded to >= 48dp touch target
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md || 10,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  typeBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  typeText: {
    color: colors.textSecondary,
    fontSize: typography?.sizes?.xs || 12,
    fontWeight: '600',
  },
  typeTextActive: {
    color: colors.textOnPrimary,
  },
  submitBtn: {
    marginTop: 8,
  },
});
