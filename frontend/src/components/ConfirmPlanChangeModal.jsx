"use client";

import { useEffect, useId, useRef } from "react";
import { CloseIcon, SparkleIcon } from "@/components/ui/Icons";
import styles from "./ConfirmPlanChangeModal.module.css";

export default function ConfirmPlanChangeModal({
  isOpen,
  visible,
  onClose,
  onConfirm,
  currentPlan,
}) {
  const open = Boolean(isOpen ?? visible);
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore in non-DOM test environments
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  const handleBackdropClick = (e) => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    const clickedOutside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    if (clickedOutside) {
      onClose?.();
    }
  };

  const planTitle =
    currentPlan?.title ||
    currentPlan?.plan_name ||
    currentPlan?.name ||
    "Active Meal Plan";
  const planCalories =
    currentPlan?.daily_calories ?? currentPlan?.total_calories ?? 0;
  const planProtein =
    currentPlan?.protein_g ?? currentPlan?.total_protein ?? 0;

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={() => onClose?.()}
      onClick={handleBackdropClick}
    >
      <div className={styles.modal}>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="Close dialog"
        >
          <CloseIcon size={15} />
        </button>

        <div className={styles.header}>
          <div className={styles.iconCircle}>
            <SparkleIcon size={24} color="var(--color-primary)" />
          </div>
          <h1 id={titleId} className={styles.modalTitle}>
            Generate New AI Meal Plans?
          </h1>
          <p className={styles.modalSubtitle}>
            Powered by Google Gemini Nutrition Engine
          </p>
        </div>

        {currentPlan ? (
          <div className={styles.currentPlanCard}>
            <span className={styles.planCardLabel}>Currently Active Plan</span>
            <div className={styles.planCardTitle}>{planTitle}</div>
            <span className={styles.planCardMacros}>
              {planCalories} kcal • {planProtein}g Protein
            </span>
          </div>
        ) : null}

        <div className={styles.warningBox}>
          <div className={styles.warningTitleRow}>
            <SparkleIcon size={14} color="var(--color-primary)" />
            <span className={styles.warningTitle}>
              Personalized AI Meal Plan
            </span>
          </div>
          <p className={styles.warningDetail}>
            Tapping confirm will invoke Google Gemini AI to generate 3 fresh,
            tailored daily meal plans for your current calorie &amp; macro
            targets.
          </p>
          <p className={styles.warningNote}>
            Note: Meal plans can be regenerated once every 24 hours.
          </p>
        </div>

        <div className={styles.actionRow}>
          <button
            type="button"
            className={styles.cancelBtn}
            onClick={onClose}
            autoFocus
          >
            Keep Current Plan
          </button>
          <button
            type="button"
            className={styles.confirmBtn}
            onClick={onConfirm}
          >
            Yes, Generate Plans
          </button>
        </div>
      </div>
    </dialog>
  );
}
