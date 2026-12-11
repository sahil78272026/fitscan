"use client";

import { useState, useRef } from "react";
import {
  SunriseIcon,
  SunIcon,
  MoonIcon,
  CoffeeIcon,
  CameraIcon,
  ImageIcon,
  CloseIcon,
  PlusIcon,
} from "@/components/ui/Icons";
import RecentMealsChips from "./RecentMealsChips";
import styles from "./MealInput.module.css";

const MEAL_TYPES = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "snack", label: "Snack" },
  { value: "dinner", label: "Dinner" },
];

function renderMealTypeIcon(type) {
  switch (type) {
    case "breakfast":
      return <SunriseIcon size={15} />;
    case "lunch":
      return <SunIcon size={15} />;
    case "dinner":
      return <MoonIcon size={15} />;
    default:
      return <CoffeeIcon size={15} />;
  }
}

async function compressImageFile(file, maxWidth = 1280, maxHeight = 1280, quality = 0.75) {
  if (!file || !file.type.startsWith("image/")) return file;

  return new Promise((resolve) => {
    const img = typeof window !== "undefined" ? new window.Image() : null;
    if (!img) {
      resolve(file);
      return;
    }
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;

      if (width > maxWidth || height > maxHeight) {
        if (width / height > maxWidth / maxHeight) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        } else {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");

      if (!ctx) {
        resolve(file);
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const compressedFile = new File(
            [blob],
            file.name.replace(/\.[^/.]+$/, ".jpg"),
            {
              type: "image/jpeg",
              lastModified: Date.now(),
            }
          );
          resolve(compressedFile);
        },
        "image/jpeg",
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}

export default function MealInput({
  onSubmit,
  onScanImage,
  isLoading,
  recentItems = [],
  activeMealType,
}) {
  const [rawInput, setRawInput] = useState("");
  const [selectedMealType, setSelectedMealType] = useState(null);
  const [prevActiveMealType, setPrevActiveMealType] = useState(activeMealType);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  if (activeMealType !== prevActiveMealType) {
    setPrevActiveMealType(activeMealType);
    setSelectedMealType(activeMealType);
  }

  const mealType = selectedMealType || "lunch";

  const handleSuggestionClick = (itemName) => {
    setRawInput((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return itemName;
      return `${trimmed}, ${itemName}`;
    });
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (file) {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
      try {
        const compressed = await compressImageFile(file);
        setSelectedFile(compressed);
        setPreviewUrl(URL.createObjectURL(compressed));
      } catch {
        setSelectedFile(file);
        setPreviewUrl(URL.createObjectURL(file));
      }
    }
  };

  const clearFile = () => {
    setSelectedFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (galleryInputRef.current) galleryInputRef.current.value = "";
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if ((!rawInput.trim() && !selectedFile) || isLoading) return;

    if (selectedFile && onScanImage) {
      await onScanImage(selectedFile, rawInput.trim(), mealType);
    } else if (onSubmit) {
      await onSubmit(rawInput.trim(), mealType);
    }

    setRawInput("");
    clearFile();
  };

  return (
    <form id="meal-input-form" className={styles.form} onSubmit={handleSubmit}>
      <div className={styles.headerRow}>
        <h3 className={styles.title}>Log a Meal</h3>
        <div className={styles.photoActions}>
          <button
            type="button"
            className={styles.photoAttachBtn}
            onClick={() => cameraInputRef.current?.click()}
            disabled={isLoading}
          >
            <CameraIcon size={15} />
            <span>Camera</span>
          </button>
          <button
            type="button"
            className={styles.galleryAttachBtn}
            onClick={() => galleryInputRef.current?.click()}
            disabled={isLoading}
          >
            <ImageIcon size={15} />
            <span>Gallery</span>
          </button>
        </div>

        <input
          ref={cameraInputRef}
          id="meal-file-input"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          style={{ display: "none" }}
        />

        <input
          ref={galleryInputRef}
          id="meal-gallery-input"
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          style={{ display: "none" }}
        />
      </div>

      {previewUrl ? (
        <div className={styles.previewContainer}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewUrl} alt="Meal preview" className={styles.previewImage} />
          <button type="button" className={styles.removeImgBtn} onClick={clearFile}>
            <CloseIcon size={12} />
            <span>Remove Photo</span>
          </button>
        </div>
      ) : null}

      <div className={styles.inputWrapper}>
        <textarea
          id="meal-input"
          className={styles.textarea}
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder={
            selectedFile
              ? "Add optional note for AI (e.g. 2 pieces paratha, 1 cup dal)..."
              : "What did you eat? e.g. 2 roti, dal, rice..."
          }
          rows={2}
          maxLength={500}
          disabled={isLoading}
        />
      </div>

      <RecentMealsChips
        recentItems={recentItems}
        currentMealType={mealType}
        onSelectSuggestion={handleSuggestionClick}
        disabled={isLoading}
      />

      <div className={styles.controls}>
        <div className={styles.mealTypes}>
          {MEAL_TYPES.map((type) => (
            <button
              key={type.value}
              type="button"
              className={`${styles.typeBtn} ${mealType === type.value ? styles.active : ""}`}
              onClick={() => setSelectedMealType(type.value)}
              disabled={isLoading}
            >
              <span className={styles.typeIcon}>{renderMealTypeIcon(type.value)}</span>
              <span className={styles.typeLabel}>{type.label}</span>
            </button>
          ))}
        </div>

        <button
          type="submit"
          className={styles.submitBtn}
          disabled={(!rawInput.trim() && !selectedFile) || isLoading}
        >
          {isLoading ? (
            <span className={styles.spinner} />
          ) : (
            <>
              <PlusIcon size={17} />
              <span>{selectedFile ? "Scan Image & Log" : "Add Meal"}</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}
