"use client";

import { useMemo } from "react";
import { PlusIcon } from "@/components/ui/Icons";
import styles from "./RecentMealsChips.module.css";

export default function RecentMealsChips({
  recentItems = [],
  currentMealType = "lunch",
  onSelectSuggestion,
  onQuickLog,
  disabled = false,
}) {
  const filteredItems = useMemo(() => {
    if (!Array.isArray(recentItems) || recentItems.length === 0) return [];

    const targetType = (currentMealType || "").toLowerCase().trim();
    const seenNames = new Set();
    const result = [];

    for (const item of recentItems) {
      if (!item || !item.name) continue;
      const itemType = (item.meal_type || "").toLowerCase().trim();

      if (!targetType || itemType === targetType) {
        const cleanName = item.name.trim();
        const key = cleanName.toLowerCase();
        if (!seenNames.has(key)) {
          seenNames.add(key);
          result.push({
            name: cleanName,
            calories: item.calories || 0,
            protein: item.protein || 0,
            carbs: item.carbs || 0,
            fat: item.fat || 0,
            meal_type: item.meal_type || targetType,
          });
        }
      }
    }

    return result.slice(0, 10);
  }, [recentItems, currentMealType]);

  if (filteredItems.length === 0) {
    return null;
  }

  return (
    <div className={styles.container}>
      <div className={styles.headerRow}>
        <span className={styles.sectionLabel}>PREVIOUSLY EATEN</span>
        <span className={styles.sectionHint}>Tap to add</span>
      </div>

      <div className={styles.scrollRow}>
        {filteredItems.map((item, idx) => (
          <div key={`${item.name}-${idx}`} className={styles.chip}>
            <button
              type="button"
              className={styles.chipMainBtn}
              onClick={() => onSelectSuggestion && onSelectSuggestion(item.name)}
              disabled={disabled}
              aria-label={`Previously eaten item: ${item.name}, ${item.calories} calories`}
            >
              <span className={styles.chipText}>{item.name}</span>
              {item.calories > 0 ? (
                <span className={styles.calBadge}>{item.calories}</span>
              ) : null}
            </button>

            {typeof onQuickLog === "function" ? (
              <button
                type="button"
                className={styles.quickAddBtn}
                onClick={() => onQuickLog(item)}
                disabled={disabled}
                aria-label={`Instant log ${item.name}`}
                title={`Quick log ${item.name}`}
              >
                <PlusIcon size={12} color="var(--color-primary)" />
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
