"use client";

import { spring, clamp01 } from "@/motion/spring";
import styles from "./HealthPointsCard.module.css";

export function computeHealthPoints({
  eatenCals = 0,
  goalCals = 2000,
  protein = 0,
  proteinGoal = 150,
  mealCount = 0,
  waterMl = 0,
  waterGoal = 2500,
  steps = 0,
  stepsGoal = 8000,
} = {}) {
  let caloriePts = 0;
  if (eatenCals > 0 && goalCals > 0) {
    const diffRatio = Math.abs(eatenCals - goalCals) / goalCals;
    if (diffRatio <= 0.15) {
      caloriePts = 35;
    } else {
      caloriePts = Math.max(8, Math.round(35 * Math.max(0, 1 - (diffRatio - 0.15) * 1.4)));
    }
  }

  const proteinPts =
    proteinGoal > 0 ? Math.round(Math.min(1, Math.max(0, protein / proteinGoal)) * 30) : 0;

  const consistencyPts =
    mealCount >= 3 ? 20 : mealCount === 2 ? 15 : mealCount === 1 ? 10 : 0;

  const waterScore = waterGoal > 0 ? Math.min(1, Math.max(0, waterMl / waterGoal)) * 8 : 0;
  const stepsScore = stepsGoal > 0 ? Math.min(1, Math.max(0, steps / stepsGoal)) * 7 : 0;
  const vitalityPts = Math.round(waterScore + stepsScore);

  const total = Math.min(100, caloriePts + proteinPts + consistencyPts + vitalityPts);
  const tier =
    total >= 85 ? "Optimal" : total >= 65 ? "Strong" : total >= 40 ? "Building" : "Starting";

  return { total, caloriePts, proteinPts, consistencyPts, vitalityPts, tier };
}

export default function HealthPointsCard({
  t = 1.4,
  eatenCals = 0,
  goalCals = 2000,
  protein = 0,
  proteinGoal = 150,
  mealCount = 0,
  waterMl = 0,
  waterGoal = 2500,
  steps = 0,
  stepsGoal = 8000,
}) {
  const safeT = Math.max(0, (Number(t) || 0) - 0.14);
  const progress = clamp01(spring(safeT, "settle", 0, 1));
  const opacity = clamp01(spring(safeT, "soft", 0, 1));
  const translateY = spring(safeT, "settle", 14, 0);

  const hp = computeHealthPoints({
    eatenCals,
    goalCals,
    protein,
    proteinGoal,
    mealCount,
    waterMl,
    waterGoal,
    steps,
    stepsGoal,
  });

  const animatedTotal = Math.round(hp.total * progress);
  const animatedFillPct = Math.min(100, hp.total * progress);

  const pillars = [
    { label: "Calories", pts: Math.round(hp.caloriePts * progress), max: 35 },
    { label: "Protein", pts: Math.round(hp.proteinPts * progress), max: 30 },
    { label: "Meals", pts: Math.round(hp.consistencyPts * progress), max: 20 },
    { label: "Hydration & Steps", pts: Math.round(hp.vitalityPts * progress), max: 15 },
  ];

  return (
    <section
      className={styles.card}
      aria-label="Daily Health Points"
      style={{
        opacity,
        transform: `translateY(${translateY}px)`,
      }}
    >
      <div className={styles.headerRow}>
        <div>
          <span className={styles.kicker}>DAILY SCORE</span>
          <h2 className={styles.title}>Health Points</h2>
        </div>
        <div className={styles.scoreWrap}>
          <span className={`${styles.scoreValue} tabularNums`}>
            {animatedTotal}
            <span className={styles.scoreMax}> / 100</span>
          </span>
          <span className={styles.tierPill}>{hp.tier}</span>
        </div>
      </div>

      <div className={styles.trackOuter} aria-hidden="true">
        <div className={styles.trackFill} style={{ width: `${animatedFillPct}%` }} />
      </div>

      <div className={styles.pillarsGrid}>
        {pillars.map((p) => (
          <div key={p.label} className={styles.pillarTile}>
            <span className={styles.pillarLabel}>{p.label}</span>
            <span className={`${styles.pillarPts} tabularNums`}>
              {p.pts}
              <span className={styles.pillarMax}>/{p.max}</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
