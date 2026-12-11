"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui";
import {
  SunriseIcon,
  SunIcon,
  SunsetIcon,
  MoonIcon,
  FlameIcon,
} from "@/components/ui/Icons";
import { getGreetingDetails } from "@/lib/personalizationEngine";
import styles from "./DynamicGreetingHeader.module.css";

function subscribeHour() {
  return () => {};
}

function getClientHour() {
  return new Date().getHours();
}

function getServerHour() {
  return 9;
}

function AmbientGreetingIcon({ period = "morning" }) {
  switch (period) {
    case "morning":
    case "sunrise":
      return <SunriseIcon size={20} color="var(--color-primary)" />;
    case "afternoon":
    case "sun":
      return <SunIcon size={20} color="var(--color-primary)" />;
    case "evening":
    case "sunset":
      return <SunsetIcon size={20} color="var(--color-primary)" />;
    case "night":
    case "moon":
      return <MoonIcon size={20} color="var(--color-hydration-sky)" />;
    default:
      return <SunIcon size={20} color="var(--color-primary)" />;
  }
}

export default function DynamicGreetingHeader({
  user,
  userSettings,
  summary,
  adherenceStats,
  streakHref = "/streak",
}) {
  const hour = useSyncExternalStore(subscribeHour, getClientHour, getServerHour);

  const { greeting, subGreeting, icon, timePeriod } = getGreetingDetails({
    user,
    userSettings,
    summary,
    hour,
  });

  const goalType = (userSettings?.goal_type || "fat_loss").replace(/_/g, " ").toUpperCase();
  const dietType = (userSettings?.diet_type || "veg").replace(/_/g, " ").toUpperCase();
  const streakDays = adherenceStats?.current_streak ?? 0;

  return (
    <section className={styles.container} aria-label="Personalized greeting">
      <div className={styles.topRow}>
        <div className={styles.greetingCol}>
          <div className={styles.titleRow}>
            <h2 className={styles.greetingText}>{greeting}</h2>
            <span className={styles.ambientIcon}>
              <AmbientGreetingIcon period={timePeriod || icon} />
            </span>
          </div>
          <p className={styles.subGreetingText}>{subGreeting}</p>
        </div>

        <div className={styles.actionsCol}>
          <Link
            href={streakHref}
            className={styles.streakPill}
            aria-label={`Streak ${streakDays} days, tap for achievements`}
          >
            <FlameIcon size={13} color="var(--color-primary)" />
            <span className={styles.streakCount}>{streakDays}d</span>
          </Link>
        </div>
      </div>

      <div className={styles.tagsRow}>
        <Badge label={goalType} variant="primary" size="sm" />
        <Badge label={dietType} variant="protein" size="sm" />
        {summary?.calorie_goal ? (
          <Badge label={`${summary.calorie_goal} kcal target`} variant="neutral" size="sm" />
        ) : null}
      </div>
    </section>
  );
}
