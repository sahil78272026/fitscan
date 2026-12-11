"use client";

import { useState } from "react";
import Link from "next/link";
import { CloseIcon, ChevronRightIcon } from "@/components/ui/Icons";
import { getActiveMilestones } from "@/lib/personalizationEngine";
import styles from "./ContextualMilestoneCard.module.css";

export default function ContextualMilestoneCard({
  adherenceStats,
  weightData,
  summary,
  userSettings,
  achievementsHref = "/streak",
}) {
  const [dismissedIds, setDismissedIds] = useState(() => new Set());

  const milestones = getActiveMilestones({
    adherenceStats,
    weightData,
    summary,
    userSettings,
  });

  const activeMilestones = milestones.filter((m) => !dismissedIds.has(m.id));
  if (activeMilestones.length === 0) return null;

  const current = activeMilestones[0];
  const isCelebration =
    current.variant === "celebration" || current.variant === "macro_success";

  const handleDismiss = () => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(current.id);
      return next;
    });
  };

  return (
    <aside
      className={`${styles.card} ${isCelebration ? styles.celebrationCard : ""}`}
      aria-label="Active milestone"
    >
      <div className={styles.contentRow}>
        <div className={styles.iconBox}>
          <span className={styles.iconText}>{current.icon}</span>
        </div>

        <div className={styles.textCol}>
          <div className={styles.titleRow}>
            <span className={styles.titleText}>{current.title}</span>
            {isCelebration ? <span className={styles.badgeText}>UNLOCKED</span> : null}
          </div>
          <p className={styles.subtitleText}>{current.subtitle}</p>

          <Link
            href={achievementsHref}
            className={styles.actionBtn}
            aria-label="View achievements and streak details"
          >
            <span>View Achievements</span>
            <ChevronRightIcon size={13} color="var(--color-primary)" />
          </Link>
        </div>

        <button
          type="button"
          className={styles.dismissBtn}
          onClick={handleDismiss}
          aria-label="Dismiss milestone notification"
        >
          <CloseIcon size={13} color="var(--color-text-secondary)" />
        </button>
      </div>
    </aside>
  );
}
