"use client";

import { useEffect, useId, useRef } from "react";
import { CheckIcon, CrownIcon } from "@/components/ui/Icons";
import styles from "./ProCelebrationModal.module.css";

const PRO_BENEFITS = [
  {
    title: "Snap & Log in 3 Seconds",
    desc: "Photo or text to instant calories & macros.",
  },
  {
    title: "Hit Your Protein & Calorie Goals",
    desc: "Smart portion tracking built for real results.",
  },
  {
    title: "Meals Tailored to Your Budget",
    desc: "Indian & global plans that adapt as you progress.",
  },
  {
    title: "Never Lose Your Streak",
    desc: "Full meal history, reminders, and progress insights.",
  },
];

export default function ProCelebrationModal({ visible, onDismiss }) {
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (visible) {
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
  }, [visible]);

  if (!visible) return null;

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onDismiss?.();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onDismiss?.();
        }
      }}
    >
      <div className={styles.card}>
        <div className={styles.flareWrap}>
          <span className={styles.flareRing} aria-hidden="true" />
          <div className={styles.crownCircle}>
            <CrownIcon size={30} color="var(--color-primary)" />
          </div>
        </div>

        <div className={styles.congratsPill}>CONGRATULATIONS</div>
        <h2 id={titleId} className={styles.title}>
          Welcome to CoreControl Pro
        </h2>
        <p className={styles.subtitle}>
          You&apos;re all set. Here is what you can do now:
        </p>

        <div className={styles.benefitsCard}>
          {PRO_BENEFITS.map((item) => (
            <div key={item.title} className={styles.benefitRow}>
              <div className={styles.benefitCheck}>
                <CheckIcon size={15} color="var(--color-primary)" />
              </div>
              <div className={styles.benefitTextCol}>
                <strong>{item.title}</strong>
                <p>{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          className={styles.ctaBtn}
          onClick={onDismiss}
        >
          Start Exploring Pro
        </button>
      </div>
    </dialog>
  );
}
