"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useSubscription } from "@/hooks/useSubscription";
import { ScreenHeader, Button } from "@/components/ui";
import { CameraIcon, ImageIcon, CloseIcon } from "@/components/ui/Icons";
import RecentMealsChips from "@/components/RecentMealsChips";
import OnboardingWizard from "@/components/OnboardingWizard";
import {
  getDailySummary,
  getSettings,
  logMeal,
  scanMealImage,
  updateUserGoals,
} from "@/lib/api";
import { uploadMealImageToFirebase } from "@/lib/firebase";
import { spring, clamp01, useMotionScene } from "@/motion/spring";
import styles from "./page.module.css";

function computeScanFrame(t) {
  const safeT = Math.max(0, Number(t) || 0);
  const envelope = clamp01(spring(safeT, "soft", 0, 1));
  const pulse = 0.5 + 0.5 * Math.sin(safeT * Math.PI * 1.6);
  return {
    glowOpacity: envelope * (0.28 + 0.42 * pulse),
    glowScale: 1 + envelope * (0.012 * pulse),
  };
}

function ScanPhotoGlowWrap({ previewUrl, onPickGallery, onClearPhoto }) {
  const frame = useMotionScene(computeScanFrame, 2.4);

  return (
    <div className={styles.imageBoxWrap}>
      <span
        aria-hidden="true"
        className={styles.imageBoxGlowRing}
        style={{
          opacity: frame.glowOpacity,
          transform: `scale(${frame.glowScale})`,
        }}
      />
      <button
        type="button"
        className={styles.imageBox}
        onClick={onPickGallery}
        aria-label={previewUrl ? "Change meal photo" : "Select meal photo"}
      >
        {previewUrl ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={previewUrl} alt="Selected meal" className={styles.previewImage} />
        ) : (
          <div className={styles.placeholder}>
            <CameraIcon size={32} color="var(--color-primary)" />
            <span className={styles.placeholderText}>
              Tap to select or take meal photo
            </span>
          </div>
        )}
      </button>

      {previewUrl ? (
        <button
          type="button"
          className={styles.removePhotoBtn}
          onClick={onClearPhoto}
          aria-label="Remove selected photo"
        >
          <CloseIcon size={14} color="var(--color-text-primary)" />
        </button>
      ) : null}
    </div>
  );
}

function getInitialMealType() {
  if (typeof window === "undefined") return "lunch";
  const hour = new Date().getHours();
  if (hour < 11) return "breakfast";
  if (hour < 16) return "lunch";
  if (hour < 19) return "snack";
  return "dinner";
}

async function compressImageFile(file, maxDim = 1280, quality = 0.75) {
  if (!file || !file.type?.startsWith("image/")) {
    return { file, previewDataUrl: null };
  }

  return new Promise((resolve) => {
    const img = typeof window !== "undefined" ? new window.Image() : null;
    if (!img) {
      resolve({ file, previewDataUrl: null });
      return;
    }

    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;

      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");

      if (!ctx) {
        resolve({ file, previewDataUrl: null });
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      // Small thumbnail data URL for quota-safe local fallback only if remote image_url is absent
      let thumbDataUrl = null;
      try {
        const thumbMax = 420;
        let tW = width;
        let tH = height;
        if (tW > thumbMax || tH > thumbMax) {
          if (tW >= tH) {
            tH = Math.round((tH * thumbMax) / tW);
            tW = thumbMax;
          } else {
            tW = Math.round((tW * thumbMax) / tH);
            tH = thumbMax;
          }
        }
        const tCanvas = document.createElement("canvas");
        tCanvas.width = tW;
        tCanvas.height = tH;
        const tCtx = tCanvas.getContext("2d");
        if (tCtx) {
          tCtx.drawImage(img, 0, 0, tW, tH);
          thumbDataUrl = tCanvas.toDataURL("image/jpeg", 0.65);
        }
      } catch {
        thumbDataUrl = null;
      }

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve({ file, previewDataUrl: thumbDataUrl });
            return;
          }
          const baseName = (file.name || "meal.jpg").replace(/\.[^/.]+$/, "");
          const compressedFile = new File([blob], `${baseName}.jpg`, {
            type: "image/jpeg",
            lastModified: Date.now(),
          });
          resolve({ file: compressedFile, previewDataUrl: thumbDataUrl });
        },
        "image/jpeg",
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ file, previewDataUrl: null });
    };

    img.src = objectUrl;
  });
}

function ScanMealContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const mealDate = searchParams.get("date") || null;

  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const { showToast } = useToast();
  const { requireAccess, handleApiError } = useSubscription();

  const [userSettings, setUserSettings] = useState(null);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [thumbDataUrl, setThumbDataUrl] = useState(null);
  const [rawInput, setRawInput] = useState("");
  const [mealType, setMealType] = useState(getInitialMealType);
  const [loading, setLoading] = useState(false);
  const [recentItems, setRecentItems] = useState([]);

  // Optional live camera modal via getUserMedia
  const [cameraOpen, setCameraOpen] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const cameraDialogRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/welcome");
    }
  }, [authLoading, isAuthenticated, router]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let mounted = true;
    Promise.all([
      getSettings().catch(() => null),
      getDailySummary(mealDate || undefined).catch(() => null),
    ]).then(([settings, summaryData]) => {
      if (!mounted) return;
      if (settings) {
        setUserSettings(settings);
        if (!settings.height_cm || !settings.weight_kg) {
          setGoalModalOpen(true);
        }
      }
      if (Array.isArray(summaryData?.recent_items)) {
        setRecentItems(summaryData.recent_items);
      }
    });
    return () => {
      mounted = false;
    };
  }, [isAuthenticated, mealDate]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    const dialog = cameraDialogRef.current;
    if (!dialog) return;
    if (cameraOpen) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [cameraOpen]);

  const hasGoals = Boolean(userSettings?.height_cm && userSettings?.weight_kg);

  const applySelectedFile = async (rawFile) => {
    if (!rawFile) return;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    try {
      const { file, previewDataUrl } = await compressImageFile(rawFile);
      setSelectedFile(file);
      setThumbDataUrl(previewDataUrl);
      setPreviewUrl(URL.createObjectURL(file));
    } catch {
      setSelectedFile(rawFile);
      setThumbDataUrl(null);
      setPreviewUrl(URL.createObjectURL(rawFile));
    }
  };

  const handleFileInputChange = async (e) => {
    const file = e.target.files?.[0];
    if (file) {
      await applySelectedFile(file);
    }
    e.target.value = "";
  };

  const clearPhoto = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setSelectedFile(null);
    setThumbDataUrl(null);
  };

  const ensureReadyForScan = () => {
    if (!requireAccess("Upgrade to CoreControl Pro to scan and log meals.")) {
      return false;
    }
    if (userSettings && !hasGoals) {
      showToast("Please set your fitness and calorie goal first.", "warning");
      setGoalModalOpen(true);
      return false;
    }
    return true;
  };

  const handlePickGallery = () => {
    if (!ensureReadyForScan()) return;
    galleryInputRef.current?.click();
  };

  const handleTakePhoto = async () => {
    if (!ensureReadyForScan()) return;

    if (
      typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function"
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        streamRef.current = stream;
        setCameraOpen(true);
        requestAnimationFrame(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
          }
        });
        return;
      } catch {
        // Immediate graceful fallback to native file input with capture="environment"
      }
    }

    cameraInputRef.current?.click();
  };

  const closeCameraModal = () => {
    stopCameraStream();
    setCameraOpen(false);
  };

  const handleCaptureFromCamera = async () => {
    const video = videoRef.current;
    if (!video || capturing) return;
    setCapturing(true);
    try {
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(video, 0, 0, width, height);
        const blob = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", 0.85)
        );
        if (blob) {
          const capturedFile = new File([blob], `meal_${Date.now()}.jpg`, {
            type: "image/jpeg",
            lastModified: Date.now(),
          });
          closeCameraModal();
          await applySelectedFile(capturedFile);
        }
      }
    } catch {
      showToast("Unable to capture photo. Try gallery instead.", "error");
    } finally {
      setCapturing(false);
    }
  };

  const handleWizardComplete = async (payload) => {
    try {
      const isAlreadySaved = Boolean(
        payload &&
          (payload.id !== undefined ||
            payload.user_id !== undefined ||
            payload.calorie_goal !== undefined)
      );
      const updated = isAlreadySaved ? payload : await updateUserGoals(payload);
      setUserSettings(updated);
      setGoalModalOpen(false);
      showToast({
        type: "success",
        title: "Goals Updated",
        message: "You are ready to scan and log meals.",
      });
    } catch (err) {
      if (handleApiError(err, "Your 7-day free trial has ended. Upgrade to continue.")) {
        setGoalModalOpen(false);
        return;
      }
      showToast(err?.message || "Failed to save goals", "error");
    }
  };

  const handleLogMeal = async (e) => {
    e?.preventDefault?.();
    if (!ensureReadyForScan()) return;

    if (!rawInput.trim() && !selectedFile) {
      showToast("Please describe your meal or select an image.", "warning");
      return;
    }

    setLoading(true);
    try {
      let uploadedImageUrl = null;
      let createdMeal = null;

      if (selectedFile) {
        const uploadPromise = uploadMealImageToFirebase(
          selectedFile,
          user?.id || user?.uid || "user"
        ).catch(() => null);

        uploadedImageUrl = await Promise.race([
          uploadPromise,
          new Promise((resolve) => setTimeout(() => resolve(null), 1200)),
        ]);

        createdMeal = await scanMealImage(
          selectedFile,
          rawInput.trim(),
          mealType,
          mealDate,
          uploadedImageUrl
        );
      } else {
        createdMeal = await logMeal(rawInput.trim(), mealType, mealDate);
      }

      // Quota-safe local thumbnail caching only when remote image_url was not persisted
      if (
        createdMeal?.id &&
        !createdMeal?.image_url &&
        !uploadedImageUrl &&
        thumbDataUrl &&
        typeof window !== "undefined"
      ) {
        try {
          sessionStorage.setItem(
            `fitscan_local_meal_img_${createdMeal.id}`,
            thumbDataUrl
          );
        } catch {
          // Ignore QuotaExceededError safely
        }
      }

      const dishName = createdMeal?.dish_name || createdMeal?.raw_input || rawInput.trim();
      showToast({
        type: "success",
        title: "Meal Logged",
        message: dishName
          ? `${dishName} logged to diary.`
          : "AI calorie analysis completed and added to diary.",
        badge: mealType,
        calories: createdMeal?.total_calories ?? createdMeal?.calories ?? null,
        macros: createdMeal
          ? {
              protein: createdMeal.total_protein ?? createdMeal.protein ?? 0,
              carbs: createdMeal.total_carbs ?? createdMeal.carbs ?? 0,
              fat: createdMeal.total_fat ?? createdMeal.fat ?? 0,
            }
          : null,
      });

      router.push("/");
    } catch (err) {
      if (
        handleApiError(
          err,
          "Your 7-day free trial has ended. Upgrade to scan and log meals."
        )
      ) {
        return;
      }
      showToast(err?.message || "Failed to log meal", "error");
    } finally {
      setLoading(false);
    }
  };

  if (authLoading || !isAuthenticated) {
    return (
      <main className={styles.page}>
        <div className={styles.loaderState}>Loading scanner...</div>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <ScreenHeader
        title="Log & Scan Meal"
        subtitle="AI Calorie & Macro Scanner"
        backHref="/"
      />

      <form className={styles.scrollContent} onSubmit={handleLogMeal}>
        {userSettings && !hasGoals ? (
          <div className={styles.goalBanner}>
            <span className={styles.goalBannerTitle}>Goal Setup Required</span>
            <p className={styles.goalBannerDesc}>
              Set your fitness and calorie goal to enable AI photo scanning and personalized
              macro tracking.
            </p>
            <button
              type="button"
              className={styles.goalBannerBtn}
              onClick={() => setGoalModalOpen(true)}
            >
              Set Goals Now
            </button>
          </div>
        ) : null}

        {/* Image Preview Box */}
        <ScanPhotoGlowWrap
          previewUrl={previewUrl}
          onPickGallery={handlePickGallery}
          onClearPhoto={clearPhoto}
        />

        {/* Camera / Gallery Inputs */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileInputChange}
          style={{ display: "none" }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileInputChange}
          style={{ display: "none" }}
        />

        {/* Action Buttons for Camera / Gallery */}
        <div className={styles.mediaRow}>
          <button
            type="button"
            className={styles.mediaBtn}
            onClick={handleTakePhoto}
            disabled={loading}
          >
            <CameraIcon size={16} color="var(--color-primary)" />
            <span>Take Photo</span>
          </button>
          <button
            type="button"
            className={styles.mediaBtn}
            onClick={handlePickGallery}
            disabled={loading}
          >
            <ImageIcon size={16} color="var(--color-primary)" />
            <span>Choose from Gallery</span>
          </button>
        </div>

        {/* Compact Photo Framing Strip */}
        <div className={styles.guideStrip}>
          <div className={styles.guideChipRow}>
            <span className={styles.guideChip}>45° angle</span>
            <span className={styles.guideChip}>Full plate + spoon</span>
            <span className={styles.guideChip}>Good light</span>
          </div>
        </div>

        {/* Description Input */}
        <label htmlFor="scan-meal-input" className={styles.label}>
          Meal Description (Optional)
        </label>
        <input
          id="scan-meal-input"
          type="text"
          className={styles.textInput}
          placeholder="e.g. 2 eggs, 1 slice toast with butter"
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          disabled={loading}
          maxLength={500}
        />

        {/* Meal Type Selector */}
        <span className={styles.label}>Meal Type</span>
        <div className={styles.typeRow}>
          {["breakfast", "lunch", "snack", "dinner"].map((type) => {
            const active = mealType === type;
            return (
              <button
                key={type}
                type="button"
                className={`${styles.typeBtn} ${active ? styles.typeBtnActive : ""}`}
                onClick={() => setMealType(type)}
                disabled={loading}
                aria-pressed={active}
              >
                {type.charAt(0).toUpperCase() + type.slice(1)}
              </button>
            );
          })}
        </div>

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
            if (!ensureReadyForScan()) return;
            setLoading(true);
            try {
              const created = await logMeal(item.name, mealType, mealDate);
              showToast({
                type: "success",
                title: "Meal Logged",
                message: `${item.name} logged to diary.`,
                badge: mealType,
                calories: created?.total_calories ?? item.calories ?? null,
              });
              router.push("/");
            } catch (err) {
              if (!handleApiError(err)) {
                showToast(err?.message || "Could not quick-log meal.", "error");
              }
            } finally {
              setLoading(false);
            }
          }}
          disabled={loading}
        />

        <Button
          type="submit"
          title="Analyze & Log Meal"
          loading={loading}
          fullWidth
          size="lg"
          className={styles.submitBtn}
        />
      </form>

      {goalModalOpen ? (
        <OnboardingWizard
          isOpen={goalModalOpen}
          visible={goalModalOpen}
          initialSettings={userSettings}
          onClose={() => setGoalModalOpen(false)}
          onCancel={() => setGoalModalOpen(false)}
          onComplete={handleWizardComplete}
        />
      ) : null}

      <dialog
        ref={cameraDialogRef}
        className={styles.cameraDialog}
        aria-label="Camera meal scanner"
        onCancel={(e) => {
          e.preventDefault();
          closeCameraModal();
        }}
      >
        {cameraOpen ? (
          <div className={styles.cameraContainer}>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={styles.cameraVideo}
            />

            <div className={styles.cameraTopOverlay}>
              <span className={styles.cameraHintPill}>
                45° angle · Full plate + spoon
              </span>
            </div>

            <div className={styles.cameraFrameGuide} aria-hidden="true">
              <div className={styles.cameraGuideBox} />
            </div>

            <div className={styles.cameraBottomBar}>
              <button
                type="button"
                className={styles.cameraSideBtn}
                onClick={() => {
                  closeCameraModal();
                  galleryInputRef.current?.click();
                }}
              >
                Gallery
              </button>

              <button
                type="button"
                className={styles.shutterOuter}
                onClick={handleCaptureFromCamera}
                disabled={capturing}
                aria-label="Capture photo"
              >
                <span className={styles.shutterInner} />
              </button>

              <button
                type="button"
                className={styles.cameraSideBtn}
                onClick={closeCameraModal}
              >
                Close
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    </main>
  );
}

export default function ScanMealPage() {
  return (
    <Suspense
      fallback={
        <main className={styles.page}>
          <div className={styles.loaderState}>Loading scanner...</div>
        </main>
      }
    >
      <ScanMealContent />
    </Suspense>
  );
}
