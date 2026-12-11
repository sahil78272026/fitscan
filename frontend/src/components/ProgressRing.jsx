"use client";

import CalorieRing, { getCalorieTargetStatus } from "./CalorieRing";
import styles from "./ProgressRing.module.css";

export default function ProgressRing({ consumed = 0, goal = 2000, onClick, href }) {
  const target = getCalorieTargetStatus(consumed, goal);

  return (
    <div className={styles.container}>
      <CalorieRing
        consumed={consumed}
        goal={goal}
        size={156}
        onClick={onClick}
        href={href}
      />
      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={styles.statValue} style={{ color: target.color }}>
            {target.status === "exceeded"
              ? `+${target.surplus.toLocaleString()}`
              : target.remaining.toLocaleString()}
          </span>
          <span className={styles.statLabel}>
            {target.status === "exceeded" ? "over" : "remaining"}
          </span>
        </div>
        <div className={styles.divider} />
        <div className={styles.stat}>
          <span className={styles.statValue}>{target.percent}%</span>
          <span className={styles.statLabel}>consumed</span>
        </div>
      </div>
    </div>
  );
}
