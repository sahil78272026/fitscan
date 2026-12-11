"use client";

import { useEffect, useRef } from "react";
import {
  SunriseIcon,
  SunIcon,
  MoonIcon,
  CoffeeIcon,
  PlateUtensilsIcon,
  CloseIcon,
  TrashIcon,
  AlertTriangleIcon,
} from "@/components/ui/Icons";
import styles from "./ConfirmDeleteMealModal.module.css";

function renderMealIcon(mealType) {
  const type = (mealType || "").toLowerCase();
  if (type === "breakfast") return <SunriseIcon size={16} color="var(--color-fat)" />;
  if (type === "lunch") return <SunIcon size={16} color="var(--color-primary)" />;
  if (type === "dinner") return <MoonIcon size={16} color="var(--color-streak-purple)" />;
  if (type === "snack") return <CoffeeIcon size={16} color="var(--color-primary)" />;
  return <PlateUtensilsIcon size={16} color="var(--color-text-secondary)" />;
}

export default function ConfirmDeleteMealModal({
  isOpen,
  visible,
  onClose,
  onConfirm,
  meal,
  isDeleting = false,
}) {
  const dialogRef = useRef(null);
  const pressedOutsideRef = useRef(false);
  const open = Boolean((isOpen ?? visible) && meal);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore if already open
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handlePointerDown = (e) => {
    const dialog = dialogRef.current;
    if (!dialog || isDeleting) return;
    const rect = dialog.getBoundingClientRect();
    pressedOutsideRef.current =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
  };

  const handlePointerUp = (e) => {
    const dialog = dialogRef.current;
    if (!dialog || isDeleting || !pressedOutsideRef.current) return;
    const rect = dialog.getBoundingClientRect();
    const releasedOutside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    pressedOutsideRef.current = false;
    if (releasedOutside) {
      onClose?.();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="delete-meal-title"
      closedby={isDeleting ? "none" : "any"}
      onCancel={(e) => {
        if (isDeleting) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose?.();
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onClick={(e) => e.stopPropagation()}
    >
      {open && meal ? (
        <div className={styles.modal}>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            disabled={isDeleting}
            aria-label="Close dialog"
          >
            <CloseIcon size={16} color="var(--color-text-secondary)" />
          </button>

          <div className={styles.header}>
            <div className={styles.iconWrapper}>
              <TrashIcon size={20} color="var(--color-danger-text)" />
            </div>
            <div className={styles.titleArea}>
              <h2 id="delete-meal-title" className={styles.modalTitle}>
                Delete Logged Meal?
              </h2>
              <p className={styles.modalSubtitle}>This action cannot be undone.</p>
            </div>
          </div>

          <div className={styles.mealPreviewCard}>
            <div className={styles.mealPreviewLeft}>
              <span className={styles.previewIcon}>{renderMealIcon(meal.meal_type)}</span>
              <div className={styles.previewInfo}>
                <span className={styles.previewType}>{meal.meal_type}</span>
                {meal.raw_input ? (
                  <span className={styles.previewDetail}>
                    &ldquo;{meal.raw_input}&rdquo;
                  </span>
                ) : null}
              </div>
            </div>
            <div className={styles.previewRight}>
              <span className={styles.previewCalories}>
                {meal.total_calories || meal.calories || 0}
              </span>
              <span className={styles.previewKcal}>kcal</span>
            </div>
          </div>

          <div className={styles.warningBox}>
            <div className={styles.warningTitle}>
              <AlertTriangleIcon size={15} color="var(--color-warning)" />
              <span>Warning</span>
            </div>
            <p className={styles.warningDetail}>
              Removing this meal will permanently deduct{" "}
              <strong>{meal.total_calories || meal.calories || 0} kcal</strong> from your
              daily nutrition totals and update your macro progress.
            </p>
          </div>

          <div className={styles.actionRow}>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={onClose}
              disabled={isDeleting}
              autoFocus
            >
              Cancel
            </button>
            <button
              type="button"
              className={styles.deleteConfirmBtn}
              onClick={onConfirm}
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting..." : "Delete Meal"}
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
