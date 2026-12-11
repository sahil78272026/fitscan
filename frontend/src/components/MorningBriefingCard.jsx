"use client";

import {
  SunIcon,
  SunriseIcon,
  LightbulbIcon,
  CloseIcon,
} from "@/components/ui/Icons";
import styles from "./MorningBriefingCard.module.css";

export default function MorningBriefingCard({
  briefingData,
  onDismiss,
  onLogBreakfast,
}) {
  if (!briefingData || !briefingData.briefing) return null;

  const { greeting, status_badge, feedback, improvements, focus_today } =
    briefingData.briefing;

  const cleanGreeting = greeting
    ? greeting.replace(/[^\x00-\x7F]/g, "").trim()
    : "Good morning";

  const getBadgeClass = (badge) => {
    const b = (badge || "").toLowerCase();
    if (b.includes("target")) return styles.badgeSuccess;
    if (b.includes("protein")) return styles.badgeWarning;
    if (b.includes("surplus")) return styles.badgeAlert;
    return styles.badgeInfo;
  };

  return (
    <aside className={styles.card} aria-label="Morning Nutrition Briefing">
      <div className={styles.header}>
        <div className={styles.greetingGroup}>
          <div className={styles.sunIconContainer}>
            <SunIcon size={18} color="var(--color-warning)" />
          </div>
          <div className={styles.titleContainer}>
            <h3 className={styles.greetingText}>{cleanGreeting || "Good morning"}</h3>
            <p className={styles.subGreeting}>Yesterday&apos;s Recap &amp; Today&apos;s Tips</p>
          </div>
        </div>

        <div className={styles.headerActions}>
          {status_badge ? (
            <span className={`${styles.statusBadge} ${getBadgeClass(status_badge)}`}>
              {status_badge}
            </span>
          ) : null}
          {onDismiss ? (
            <button
              type="button"
              className={styles.dismissBtn}
              onClick={onDismiss}
              aria-label="Dismiss morning briefing"
              title="Dismiss for today"
            >
              <CloseIcon size={12} color="var(--color-text-secondary)" />
            </button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <div className={styles.feedbackContainer}>
          <p className={styles.feedbackText}>{feedback}</p>
        </div>
      ) : null}

      {Array.isArray(improvements) && improvements.length > 0 ? (
        <div className={styles.improvementsBox}>
          <div className={styles.improvementsHeader}>
            <LightbulbIcon size={14} color="var(--color-primary)" />
            <span className={styles.improvementsTitle}>Today&apos;s Improvements:</span>
          </div>
          <ul className={styles.improvementsList}>
            {improvements.map((tip, idx) => (
              <li key={idx} className={styles.improvementItem}>
                {tip}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <footer className={styles.footer}>
        {focus_today ? (
          <div className={styles.focusToday}>
            <span className={styles.focusLabel}>Target Focus: </span>
            <span>{focus_today}</span>
          </div>
        ) : (
          <div style={{ flex: 1 }} />
        )}
        {onLogBreakfast ? (
          <button
            type="button"
            className={styles.actionBtn}
            onClick={onLogBreakfast}
          >
            <SunriseIcon size={13} color="#FFFFFF" />
            <span>Log Breakfast</span>
          </button>
        ) : null}
      </footer>
    </aside>
  );
}
