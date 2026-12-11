"use client";

import {
  FlameIcon,
  ZapIcon,
  TargetIcon,
  TrophyIcon,
  CheckIcon,
} from "@/components/ui/Icons";
import styles from "./AdherenceWidget.module.css";

const DEFAULT_SEVEN_DAY_GRID = [
  { day_name: "Mon", status: "no_log", date: "1", calories: 0 },
  { day_name: "Tue", status: "no_log", date: "2", calories: 0 },
  { day_name: "Wed", status: "no_log", date: "3", calories: 0 },
  { day_name: "Thu", status: "no_log", date: "4", calories: 0 },
  { day_name: "Fri", status: "no_log", date: "5", calories: 0 },
  { day_name: "Sat", status: "no_log", date: "6", calories: 0 },
  { day_name: "Sun", status: "no_log", date: "7", calories: 0 },
];

function renderBadgeIcon(badge) {
  const color = badge.unlocked ? "var(--color-primary)" : "var(--color-text-muted)";
  const iconHint = typeof badge.icon === "string" ? badge.icon : "";

  if (badge.id === "streak_3" || iconHint.includes("fire") || iconHint.includes("flame")) {
    return <FlameIcon size={18} color={color} />;
  }
  if (badge.id === "streak_7" || iconHint.includes("zap") || iconHint.includes("bolt")) {
    return <ZapIcon size={18} color={badge.unlocked ? "var(--color-fat-text)" : color} />;
  }
  if (badge.id === "macro_master" || iconHint.includes("target")) {
    return <TargetIcon size={18} color={color} />;
  }
  return <TrophyIcon size={18} color={badge.unlocked ? "var(--color-fat-text)" : color} />;
}

function getStatusText(status) {
  switch (status) {
    case "close":
      return "~";
    case "off_target":
      return "!";
    default:
      return "-";
  }
}

export default function AdherenceWidget({ stats }) {
  const {
    current_streak = 0,
    weekly_adherence_score = 0,
    seven_day_grid = DEFAULT_SEVEN_DAY_GRID,
    badges = [],
  } = stats || {};

  const grid =
    Array.isArray(seven_day_grid) && seven_day_grid.length > 0
      ? seven_day_grid
      : DEFAULT_SEVEN_DAY_GRID;

  return (
    <section className={styles.card} aria-label="Streak and adherence summary">
      {/* Top Row: Streak & Adherence Score */}
      <div className={styles.topRow}>
        <div className={styles.streakBadge}>
          <FlameIcon size={20} color="var(--color-primary)" />
          <div className={styles.streakTextCol}>
            <span className={styles.streakNumber}>{current_streak} Day Streak</span>
            <span className={styles.streakSub}>Keep logging daily!</span>
          </div>
        </div>

        <div className={styles.scoreBox}>
          <span className={styles.scoreVal}>{Math.round(weekly_adherence_score)}%</span>
          <span className={styles.scoreLbl}>7-Day Adherence</span>
        </div>
      </div>

      {/* 7-Day Consistency Dots */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>7-Day Consistency</h3>
        <div className={styles.gridRow}>
          {grid.map((day, index) => {
            const status = day.status || "no_log";
            const statusClass = styles[`status_${status}`] || styles.status_no_log;
            const titleText =
              day.calories !== undefined
                ? `${day.day_name}: ${day.calories} kcal (${status.replace("_", " ")})`
                : `${day.day_name}: ${status.replace("_", " ")}`;

            return (
              <div
                key={day.date || `${day.day_name}-${index}`}
                className={styles.dayCol}
                title={titleText}
              >
                <span className={styles.dayName}>{day.day_name}</span>
                <div className={`${styles.statusBadge} ${statusClass}`}>
                  {status === "on_target" ? (
                    <CheckIcon size={13} color="#FFFFFF" />
                  ) : (
                    <span className={styles.statusSymbol}>{getStatusText(status)}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Badges & Achievements */}
      {Array.isArray(badges) && badges.length > 0 ? (
        <div className={styles.section}>
          <h3 className={styles.sectionTitle}>Badges &amp; Achievements</h3>
          <div className={styles.badgesGrid}>
            {badges.map((b) => (
              <div
                key={b.id}
                className={`${styles.badgeCard} ${
                  b.unlocked ? styles.badgeUnlocked : styles.badgeLocked
                }`}
                title={b.description || b.title}
              >
                <div className={styles.badgeIconBox}>{renderBadgeIcon(b)}</div>
                <div className={styles.badgeInfo}>
                  <span
                    className={`${styles.badgeTitle} ${
                      !b.unlocked ? styles.textMuted : ""
                    }`}
                  >
                    {b.title}
                  </span>
                  <span className={styles.badgeDesc}>
                    {b.unlocked ? "Unlocked" : "Locked"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
