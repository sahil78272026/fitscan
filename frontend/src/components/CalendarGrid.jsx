"use client";

import { useMemo, useSyncExternalStore } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/Icons";
import styles from "./CalendarGrid.module.css";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const DAY_HEADERS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function formatDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function subscribeNoop() {
  return () => {};
}

function getClientTodayStr() {
  return formatDateStr(new Date());
}

export default function CalendarGrid({
  year,
  month,
  calendarData,
  selectedDate,
  selectedDateStr,
  calendarGoal = 2000,
  onDateSelect,
  onSelectDate,
  onMonthChange,
  onChangeMonth,
}) {
  const todayStr = useSyncExternalStore(subscribeNoop, getClientTodayStr, () => "");

  const handleSelectDate = onSelectDate ?? onDateSelect;
  const handleMonthChange = onChangeMonth ?? onMonthChange;

  const activeSelectedStr = useMemo(() => {
    if (selectedDateStr) return selectedDateStr;
    if (selectedDate instanceof Date && !Number.isNaN(selectedDate.getTime())) {
      return formatDateStr(selectedDate);
    }
    return "";
  }, [selectedDateStr, selectedDate]);

  const dataMap = useMemo(() => {
    const map = {};
    if (calendarData?.days) {
      calendarData.days.forEach((d) => {
        map[d.date] = d;
      });
    }
    return map;
  }, [calendarData]);

  const gridDays = useMemo(() => {
    const firstDay = new Date(year, month - 1, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month, 0).getDate();
    const days = [];

    for (let i = 0; i < startOffset; i++) {
      days.push({ isEmpty: true, key: `empty-${i}` });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(year, month - 1, day, 12, 0, 0);
      days.push({
        isEmpty: false,
        day,
        date,
        dateStr: formatDateStr(date),
        key: `${year}-${month}-${day}`,
      });
    }

    return days;
  }, [year, month]);

  const prevMonth = () => {
    if (!handleMonthChange) return;
    if (month === 1) handleMonthChange(year - 1, 12);
    else handleMonthChange(year, month - 1);
  };

  const nextMonth = () => {
    if (!handleMonthChange) return;
    if (month === 12) handleMonthChange(year + 1, 1);
    else handleMonthChange(year, month + 1);
  };

  const getStatusClass = (dayData) => {
    if (!dayData || !dayData.total_calories) return null;
    const goal = dayData.calorie_goal || calendarGoal || 2000;
    const pct = dayData.total_calories / goal;
    if (pct > 1) return "over";
    if (pct > 0.7) return "good";
    return "light";
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <button
          type="button"
          className={styles.navBtn}
          onClick={prevMonth}
          aria-label="Previous month"
        >
          <ChevronLeftIcon size={16} color="var(--color-text-primary)" />
        </button>
        <span className={styles.monthLabel}>
          {MONTH_NAMES[month - 1]} {year}
        </span>
        <button
          type="button"
          className={styles.navBtn}
          onClick={nextMonth}
          aria-label="Next month"
        >
          <ChevronRightIcon size={16} color="var(--color-text-primary)" />
        </button>
      </div>

      <div className={styles.dayHeaders}>
        {DAY_HEADERS.map((d) => (
          <span key={d} className={styles.dayHeader}>
            {d}
          </span>
        ))}
      </div>

      <div className={styles.grid}>
        {gridDays.map((item) => {
          if (item.isEmpty) {
            return <div key={item.key} className={styles.emptyCell} aria-hidden="true" />;
          }

          const { day, date, dateStr } = item;
          const dayData = dataMap[dateStr];
          const totalCals = dayData?.total_calories || 0;
          const isSelected = Boolean(activeSelectedStr && activeSelectedStr === dateStr);
          const isToday = Boolean(todayStr && todayStr === dateStr);
          const status = getStatusClass(dayData);

          return (
            <button
              key={item.key}
              type="button"
              className={`${styles.cell} ${isSelected ? styles.selected : ""} ${
                isToday && !isSelected ? styles.today : ""
              } ${status && !isSelected ? styles[status] : ""}`}
              onClick={() => handleSelectDate?.(date)}
              aria-label={`${MONTH_NAMES[month - 1]} ${day}, ${year}${
                totalCals > 0 ? `, ${totalCals} kcal` : ""
              }`}
              aria-pressed={isSelected}
            >
              <span className={styles.cellNum}>{day}</span>
              {totalCals > 0 ? (
                <span className={styles.cellCalories}>{totalCals}</span>
              ) : (
                <span className={styles.cellPlaceholder} aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>

      <div className={styles.legendRow}>
        <div className={styles.legendItem}>
          <span className={`${styles.legendDot} ${styles.legendDotSuccess}`} />
          <span className={styles.legendText}>On Target</span>
        </div>
        <div className={styles.legendItem}>
          <span className={`${styles.legendDot} ${styles.legendDotWarning}`} />
          <span className={styles.legendText}>Under</span>
        </div>
        <div className={styles.legendItem}>
          <span className={`${styles.legendDot} ${styles.legendDotDanger}`} />
          <span className={styles.legendText}>Over Goal</span>
        </div>
      </div>
    </div>
  );
}
