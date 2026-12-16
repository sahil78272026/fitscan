"use client";

import { useState } from "react";
import { spring, clamp01, innerRadius, useMotionScene } from "@/motion/spring";
import RecedeExit from "@/motion/RecedeExit";
import styles from "./MotionProgressElements.module.css";

// Concentric Geometry Math (innerRadius = outerRadius - padding)
const CARD_OUTER_R = 24;
const CARD_PAD = 12;
// outer 24 - pad 12 = inner 12
export const CARD_INNER_R = innerRadius(CARD_OUTER_R, CARD_PAD);

// ============================================================================
// Pure Deterministic Scene Math — renderAt(t)
// ============================================================================

export function computeProgressFrame(t) {
  const safeT = Math.max(0, Number(t) || 0);

  const heroOpacity = clamp01(spring(safeT, "soft", 0, 1));
  const heroTranslateY = spring(safeT, "settle", 14, 0);
  const weightCountProgress = clamp01(spring(Math.max(0, safeT - 0.08), "settle", 0, 1));

  const entryT = Math.max(0, safeT - 0.14);
  const entryOpacity = clamp01(spring(entryT, "soft", 0, 1));
  const entryTranslateY = spring(entryT, "settle", 14, 0);

  const historyT = Math.max(0, safeT - 0.22);
  const historyOpacity = clamp01(spring(historyT, "soft", 0, 1));
  const historyTranslateY = spring(historyT, "settle", 14, 0);

  return {
    t: safeT,
    heroOpacity,
    heroTranslateY,
    weightCountProgress,
    entryOpacity,
    entryTranslateY,
    historyOpacity,
    historyTranslateY,
  };
}

export function useProgressMotionScene(durationSeconds = 1.2) {
  return useMotionScene(computeProgressFrame, durationSeconds);
}

// ============================================================================
// 1. Weight Hero & Metrics Card
// ============================================================================

export function MotionProgressHeroCard({
  currentWeight = 0,
  startWeight = null,
  netChange = null,
  goalType = "fat_loss",
  frame,
}) {
  const safeFrame = frame || computeProgressFrame(1.2);
  const numericWeight = Number(currentWeight) || 0;
  const animatedWeight = (numericWeight * safeFrame.weightCountProgress).toFixed(1);

  const netLabel =
    netChange !== null && netChange !== undefined
      ? `${netChange > 0 ? "+" : ""}${netChange} kg`
      : "--";

  return (
    <section
      className={styles.card}
      aria-label="Current Weight Overview"
      style={{
        opacity: safeFrame.heroOpacity,
        transform: `translateY(${safeFrame.heroTranslateY}px)`,
      }}
    >
      <div className={styles.heroTopRow}>
        <span className={styles.heroLabel}>CURRENT WEIGHT</span>
        <span className={styles.goalPill}>
          <span className={styles.goalPillText}>
            {(goalType || "fat_loss").replace(/_/g, " ").toUpperCase()}
          </span>
        </span>
      </div>

      <div className={styles.weightDisplayRow}>
        <span className={styles.weightVal}>{animatedWeight}</span>
        <span className={styles.weightUnit}>kg</span>
      </div>

      <p className={styles.heroSubtext}>Target pace ~0.4 kg / week</p>

      {/* Concentric 3-tile metrics row: outer 24, pad 12 => inner 12 */}
      <div className={styles.statsGrid}>
        <div className={styles.statTile}>
          <span className={styles.statLabel}>Start</span>
          <span className={styles.statVal}>
            {startWeight ? `${startWeight} kg` : "--"}
          </span>
        </div>

        <div className={styles.statTile}>
          <span className={styles.statLabel}>Current</span>
          <span className={styles.statVal}>
            {currentWeight ? `${currentWeight} kg` : "--"}
          </span>
        </div>

        <div className={styles.statTile}>
          <span className={styles.statLabel}>Net Change</span>
          <span className={`${styles.statVal} ${styles.statAccentVal}`}>
            {netLabel}
          </span>
        </div>
      </div>
    </section>
  );
}

// ============================================================================
// 2. Log Weight Entry Card
// ============================================================================

export function MotionWeightEntryCard({
  weightInput = "",
  onChangeWeight,
  weightError = "",
  submitting = false,
  onSave,
  frame,
}) {
  const safeFrame = frame || computeProgressFrame(1.2);
  const [focused, setFocused] = useState(false);

  return (
    <section
      className={styles.card}
      aria-label="Log Weight Entry"
      style={{
        opacity: safeFrame.entryOpacity,
        transform: `translateY(${safeFrame.entryTranslateY}px)`,
      }}
    >
      <h2 className={styles.cardSectionTitle}>Log Weight Entry</h2>
      <form
        className={styles.entryRow}
        onSubmit={(e) => {
          e.preventDefault();
          if (onSave && !submitting) onSave();
        }}
      >
        <input
          type="number"
          step="0.1"
          min="20"
          max="350"
          className={`${styles.entryInput} ${focused ? styles.entryInputFocused : ""}`}
          placeholder="Enter weight in kg (e.g. 74.5)"
          value={weightInput}
          onChange={(e) => onChangeWeight && onChangeWeight(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-label="Weight in kilograms"
        />
        <button
          type="submit"
          className={`${styles.saveBtn} ${submitting ? styles.btnDisabled : ""}`}
          disabled={submitting}
          aria-label="Save weight entry"
        >
          <span className={styles.saveBtnText}>
            {submitting ? "Saving..." : "Save"}
          </span>
        </button>
      </form>
      {weightError ? <p className={styles.errorText}>{weightError}</p> : null}
    </section>
  );
}

// ============================================================================
// 3. Weight History Card
// ============================================================================

export function MotionWeightHistoryCard({
  logs = [],
  timeframe = 30,
  deletingIds = [],
  onDelete,
  frame,
}) {
  const safeFrame = frame || computeProgressFrame(1.2);
  const reversed = logs.slice().reverse();

  return (
    <section
      className={styles.card}
      aria-label="Weight History"
      style={{
        opacity: safeFrame.historyOpacity,
        transform: `translateY(${safeFrame.historyTranslateY}px)`,
      }}
    >
      <div className={styles.historyHeader}>
        <h2 className={styles.cardSectionTitle}>History (Past {timeframe} Days)</h2>
        <span className={styles.countBadge}>
          <span className={styles.countBadgeText}>
            {logs.length} {logs.length === 1 ? "entry" : "entries"}
          </span>
        </span>
      </div>

      {reversed.length === 0 ? (
        <p className={styles.emptyText}>No weight entries logged for this timeframe.</p>
      ) : (
        <div className={styles.historyList}>
          {reversed.map((item) => (
            <RecedeExit key={item.id} exiting={deletingIds.includes(item.id)}>
              <div className={styles.historyRow}>
                <span className={styles.historyDate}>{item.logged_date}</span>
                <div className={styles.historyRight}>
                  <span className={styles.historyVal}>{item.weight_kg} kg</span>
                  <button
                    type="button"
                    className={styles.deleteBtn}
                    onClick={() => onDelete && onDelete(item.id)}
                    aria-label={`Delete weight entry ${item.weight_kg} kg on ${item.logged_date}`}
                  >
                    <span className={styles.deleteBtnText}>Delete</span>
                  </button>
                </div>
              </div>
            </RecedeExit>
          ))}
        </div>
      )}
    </section>
  );
}
