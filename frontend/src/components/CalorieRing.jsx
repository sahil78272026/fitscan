"use client";

import Link from "next/link";
import styles from "./CalorieRing.module.css";

/**
 * Resolves dynamic target color and status tokens according to Warm Botanical Linen spec.
 * - In Progress (< 90%): #4A7C3D (Soft Botanical Green)
 * - On Target / Goal Achieved (90% - 105%): #2E6B34 (Deep Rich Botanical Green)
 * - Exceeded / Over Budget (> 105%): #D95D4E (Terracotta Coral)
 */
export function getCalorieTargetStatus(consumed, goal) {
  const goalCals = Number(goal) > 0 ? Number(goal) : 2000;
  const consumedCals = Math.max(0, Number(consumed) || 0);
  const ratio = consumedCals / goalCals;
  const percent = Math.round(ratio * 100);
  const remaining = Math.max(0, goalCals - consumedCals);
  const surplus = consumedCals > goalCals ? consumedCals - goalCals : 0;

  if (ratio < 0.9) {
    return {
      status: "in_progress",
      color: "#4A7C3D",
      trackColor: "#EDF4E8",
      pillBg: "#EDF4E8",
      pillBorder: "rgba(74, 124, 61, 0.25)",
      pillText: "#4A7C3D",
      shadowColor: "rgba(74, 124, 61, 0.20)",
      badgeVariant: "primary",
      badgeLabel: `${percent}% Goal`,
      statusText: `${remaining.toLocaleString()} kcal left`,
      ratio,
      percent,
      surplus,
      remaining,
      consumedCals,
      goalCals,
    };
  }

  if (ratio <= 1.05) {
    return {
      status: "on_target",
      color: "#2E6B34",
      trackColor: "#EDF4E8",
      pillBg: "#EDF4E8",
      pillBorder: "rgba(46, 107, 52, 0.30)",
      pillText: "#2E6B34",
      shadowColor: "rgba(46, 107, 52, 0.22)",
      badgeVariant: "primary",
      badgeLabel: percent === 100 ? "Goal Achieved" : `${percent}% Goal`,
      statusText:
        surplus > 0
          ? `+${surplus.toLocaleString()} kcal (On Target)`
          : `${remaining.toLocaleString()} kcal left (On Target)`,
      ratio,
      percent,
      surplus,
      remaining,
      consumedCals,
      goalCals,
    };
  }

  return {
    status: "exceeded",
    color: "#D95D4E",
    trackColor: "#FCEBE8",
    pillBg: "#FCEBE8",
    pillBorder: "rgba(217, 93, 78, 0.35)",
    pillText: "#C04537",
    shadowColor: "rgba(217, 93, 78, 0.20)",
    badgeVariant: "danger",
    badgeLabel: `+${surplus.toLocaleString()} Over`,
    statusText: `+${surplus.toLocaleString()} kcal surplus`,
    ratio,
    percent,
    surplus,
    remaining,
    consumedCals,
    goalCals,
  };
}

export function CalorieRing({
  consumed = 0,
  goal = 2000,
  size = 156,
  strokeWidth = 9,
  onClick,
  onPress,
  href = null,
  accessibilityLabel,
  centerLabel = "KCAL CONSUMED",
  statusLabel = null,
  hideStatusPill = false,
}) {
  const target = getCalorieTargetStatus(consumed, goal);
  const ringRadius = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * ringRadius;
  const progressRatio = Math.min(target.ratio, 1);
  const strokeDashoffset = circumference * (1 - progressRatio);
  const resolvedStatusText = statusLabel || target.statusText;
  const innerSize = Math.max(80, size - strokeWidth * 3.5);
  const handleAction = onClick || onPress;

  const ariaText =
    accessibilityLabel ||
    `Calorie progress: ${Math.round(target.consumedCals)} of ${Math.round(target.goalCals)} kcal eaten.`;

  const ringNode = (
    <div
      className={styles.casing}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        boxShadow: `0 4px 12px ${target.shadowColor}`,
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className={styles.svg}
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={ringRadius}
          stroke={target.trackColor}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={ringRadius}
          stroke={target.color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="none"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className={styles.progressArc}
        />
      </svg>

      <div
        className={styles.innerWell}
        style={{
          width: `${innerSize}px`,
          height: `${innerSize}px`,
        }}
      >
        <span className={styles.valueText}>
          {Math.round(target.consumedCals).toLocaleString()}
        </span>
        <span className={styles.subText}>{centerLabel}</span>
        {!hideStatusPill ? (
          <span
            className={styles.statusPill}
            style={{
              backgroundColor: target.pillBg,
              borderColor: target.pillBorder,
              color: target.pillText,
            }}
          >
            {resolvedStatusText}
          </span>
        ) : null}
      </div>
    </div>
  );

  if (href) {
    return (
      <div className={styles.container}>
        <Link href={href} className={styles.interactiveWrap} aria-label={ariaText}>
          {ringNode}
        </Link>
      </div>
    );
  }

  if (handleAction) {
    return (
      <div className={styles.container}>
        <button
          type="button"
          onClick={handleAction}
          className={styles.interactiveWrap}
          aria-label={ariaText}
        >
          {ringNode}
        </button>
      </div>
    );
  }

  return (
    <div className={styles.container} aria-label={accessibilityLabel || undefined}>
      {ringNode}
    </div>
  );
}

export default CalorieRing;
