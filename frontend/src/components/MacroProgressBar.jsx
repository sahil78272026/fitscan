"use client";

import styles from "./MacroProgressBar.module.css";

export default function MacroProgressBar({ summary }) {
  if (!summary) return null;

  const {
    total_protein = 0,
    protein_goal = 150,
    remaining_protein = Math.max(0, (protein_goal || 150) - total_protein),
    total_carbs = 0,
    carbs_goal = 200,
    remaining_carbs = Math.max(0, (carbs_goal || 200) - total_carbs),
    total_fat = 0,
    fat_goal = 65,
    remaining_fat = Math.max(0, (fat_goal || 65) - total_fat),
  } = summary;

  const proteinPct = Math.min(100, Math.round((total_protein / (protein_goal || 1)) * 100));
  const carbsPct = Math.min(100, Math.round((total_carbs / (carbs_goal || 1)) * 100));
  const fatPct = Math.min(100, Math.round((total_fat / (fat_goal || 1)) * 100));

  return (
    <div className={styles.macroCard}>
      <div className={styles.summaryRow}>
        <div className={styles.summaryItem}>
          <span className={styles.summaryVal} style={{ color: "var(--color-protein)" }}>
            {total_protein}g
          </span>
          <span className={styles.summaryLbl}>Protein ({protein_goal}g)</span>
        </div>
        <div className={styles.summaryDivider} />
        <div className={styles.summaryItem}>
          <span className={styles.summaryVal} style={{ color: "var(--color-carbs)" }}>
            {total_carbs}g
          </span>
          <span className={styles.summaryLbl}>Carbs ({carbs_goal}g)</span>
        </div>
        <div className={styles.summaryDivider} />
        <div className={styles.summaryItem}>
          <span className={styles.summaryVal} style={{ color: "var(--color-fat-text)" }}>
            {total_fat}g
          </span>
          <span className={styles.summaryLbl}>Fat ({fat_goal}g)</span>
        </div>
      </div>

      <div className={styles.tracksList}>
        <div className={styles.trackItem}>
          <div className={styles.trackHeader}>
            <span className={styles.trackName} style={{ color: "var(--color-protein)" }}>
              Protein
            </span>
            <span className={styles.trackMeta}>
              {remaining_protein}g left · {proteinPct}%
            </span>
          </div>
          <div className={styles.track}>
            <div
              className={styles.fill}
              style={{ width: `${proteinPct}%`, backgroundColor: "var(--color-protein)" }}
            />
          </div>
        </div>

        <div className={styles.trackItem}>
          <div className={styles.trackHeader}>
            <span className={styles.trackName} style={{ color: "var(--color-carbs)" }}>
              Carbs
            </span>
            <span className={styles.trackMeta}>
              {remaining_carbs}g left · {carbsPct}%
            </span>
          </div>
          <div className={styles.track}>
            <div
              className={styles.fill}
              style={{ width: `${carbsPct}%`, backgroundColor: "var(--color-carbs)" }}
            />
          </div>
        </div>

        <div className={styles.trackItem}>
          <div className={styles.trackHeader}>
            <span className={styles.trackName} style={{ color: "var(--color-fat-text)" }}>
              Fat
            </span>
            <span className={styles.trackMeta}>
              {remaining_fat}g left · {fatPct}%
            </span>
          </div>
          <div className={styles.track}>
            <div
              className={styles.fill}
              style={{ width: `${fatPct}%`, backgroundColor: "var(--color-fat)" }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
