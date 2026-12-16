"use client";

import { spring, clamp01, innerRadius, useMotionScene } from "@/motion/spring";
import MotionProBadge from "@/components/MotionProBadge";
import styles from "./MotionProfileElements.module.css";

// Concentric Geometry Math (innerRadius = outerRadius - padding)
const CARD_OUTER_R = 24;
const CARD_PAD = 12;
// outer 24 - pad 12 = inner 12
export const CARD_INNER_R = innerRadius(CARD_OUTER_R, CARD_PAD);

// ============================================================================
// Pure Deterministic Scene Math — renderAt(t)
// ============================================================================

export function computeProfileFrame(t) {
  const safeT = Math.max(0, Number(t) || 0);
  return {
    t: safeT,
    userOpacity: clamp01(spring(safeT, "soft", 0, 1)),
    userTranslateY: spring(safeT, "settle", 14, 0),
    tileAnim: (idx) => {
      const mt = Math.max(0, safeT - 0.08 - idx * 0.04);
      return {
        opacity: clamp01(spring(mt, "soft", 0, 1)),
        translateY: spring(mt, "settle", 12, 0),
      };
    },
  };
}

export function useProfileMotionScene(durationSeconds = 1.2) {
  return useMotionScene(computeProfileFrame, durationSeconds);
}

export function MotionProfileUserCard({
  name = "",
  contact = "",
  avatarUrl = null,
  isPro = false,
  isTrialActive = false,
  trialLabel = "",
  onPressUpgrade,
  frame,
}) {
  const safeFrame = frame || computeProfileFrame(1.2);
  const initial = (name || contact || "U")[0].toUpperCase();

  return (
    <section
      className={styles.userCard}
      aria-label="Account Profile"
      style={{
        opacity: safeFrame.userOpacity,
        transform: `translateY(${safeFrame.userTranslateY}px)`,
      }}
    >
      <div className={styles.avatarRing}>
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatarUrl}
            alt={name || "Profile avatar"}
            className={styles.avatarImage}
          />
        ) : (
          <span className={styles.avatarText}>{initial}</span>
        )}
      </div>

      <div className={styles.userInfo}>
        <div className={styles.userHeaderRow}>
          <h2 className={styles.userName}>{name || "CoreControl User"}</h2>
          {isPro ? <MotionProBadge /> : null}
        </div>
        <p className={styles.userContact}>{contact || "Account Active"}</p>

        {!isPro ? (
          <div className={styles.subStatusRow}>
            <span className={styles.trialPill}>
              <span className={styles.trialPillText}>
                {isTrialActive ? trialLabel : "Trial Expired"}
              </span>
            </span>
            {onPressUpgrade ? (
              <button
                type="button"
                className={styles.upgradeBtn}
                onClick={onPressUpgrade}
              >
                <span className={styles.upgradeBtnText}>Upgrade →</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function MotionProfileMetricsGrid({ metrics = [], frame }) {
  const safeFrame = frame || computeProfileFrame(1.2);

  return (
    <section className={styles.metricsCard} aria-label="Body and Nutrition Metrics">
      <div className={styles.metricsGrid}>
        {metrics.map((m, idx) => {
          const anim = safeFrame.tileAnim(idx);
          return (
            <div
              key={m.label}
              className={styles.metricTile}
              style={{
                opacity: anim.opacity,
                transform: `translateY(${anim.translateY}px)`,
              }}
            >
              <span className={styles.metricLabel}>{m.label}</span>
              <span
                className={`${styles.metricValue} ${m.tabular ? styles.tabular : ""}`}
              >
                {m.value}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
