"use client";

import { useState, useSyncExternalStore } from "react";
import { Badge } from "@/components/ui";
import {
  CloseIcon,
  EditIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from "@/components/ui/Icons";
import { formatPortion } from "@/lib/formatPortion";
import ConfirmDeleteMealModal from "./ConfirmDeleteMealModal";
import PortionEditModal from "./PortionEditModal";
import styles from "./MealCard.module.css";

const MEAL_TYPE_COLORS = {
  breakfast: "#DFA035",
  lunch: "#3B82C4",
  dinner: "#8E5AB5",
  snack: "#2E6B34",
};

export function getMealPriority(meal) {
  if (meal?.criticality) {
    const c = String(meal.criticality).toLowerCase();
    if (c === "high") return { label: "Key Recovery", variant: "primary" };
    if (c === "low") return { label: "Light Fuel", variant: "neutral" };
    return { label: "Core Staple", variant: "protein" };
  }
  const type = (meal?.meal_type || "").toLowerCase();
  const protein = Number(meal?.total_protein || meal?.protein || 0);
  const calories = Number(meal?.total_calories || meal?.calories || 0);

  if (type === "dinner" || protein >= 35 || calories >= 550) {
    return { label: "Key Recovery", variant: "primary" };
  }
  if (type === "snack" || calories < 300) {
    return { label: "Light Snack", variant: "neutral" };
  }
  return { label: "Balanced", variant: "protein" };
}

function subscribeStorage() {
  return () => {};
}

function getLocalCachedMealImage(mealId) {
  if (typeof window === "undefined" || !mealId) return null;
  const key = `fitscan_local_meal_img_${mealId}`;
  try {
    return sessionStorage.getItem(key) || localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

const MEAL_TYPES = ["breakfast", "lunch", "snack", "dinner"];

export default function MealCard({
  meal,
  isToday = true,
  onDelete,
  onPreviewImage,
  onUpdateItemPortion,
  onUpdateMeal,
  onUpdateMealType,
  defaultExpanded = false,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [deleting, setDeleting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [updatingType, setUpdatingType] = useState(false);

  const localUri = useSyncExternalStore(
    subscribeStorage,
    () => (meal && !meal.image_url && meal.id ? getLocalCachedMealImage(meal.id) : null),
    () => null
  );

  if (!meal) return null;

  const handleUpdatePortion = onUpdateItemPortion ?? onUpdateMeal;
  const activeImageUrl = meal.image_url || localUri;
  const mealTypeKey = (meal.meal_type || "lunch").toLowerCase();
  const categoryColor = MEAL_TYPE_COLORS[mealTypeKey] || "#2E6B34";

  const dateVal = meal.logged_at || meal.created_at;
  let mealTimeStr = "";
  if (dateVal) {
    const d = new Date(dateVal);
    if (!Number.isNaN(d.getTime())) {
      mealTimeStr = d.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      });
    }
  }

  const priority = getMealPriority(meal);
  const protein = Math.max(0, Number(meal.total_protein || meal.protein || 0));
  const carbs = Math.max(0, Number(meal.total_carbs || meal.carbs || 0));
  const fat = Math.max(0, Number(meal.total_fat || meal.fat || 0));

  const proteinCals = protein * 4;
  const carbsCals = carbs * 4;
  const fatCals = fat * 9;
  const totalMacroCals = proteinCals + carbsCals + fatCals;

  const proteinFlex = totalMacroCals > 0 ? Math.max(0.08, proteinCals / totalMacroCals) : 1;
  const carbsFlex = totalMacroCals > 0 ? Math.max(0.08, carbsCals / totalMacroCals) : 1;
  const fatFlex = totalMacroCals > 0 ? Math.max(0.08, fatCals / totalMacroCals) : 1;

  const foodItems = Array.isArray(meal.food_items) ? meal.food_items : [];

  const handleDeleteClick = (e) => {
    e.stopPropagation();
    setShowConfirmModal(true);
  };

  const handleConfirmDelete = async () => {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(meal.id);
    } finally {
      setDeleting(false);
      setShowConfirmModal(false);
    }
  };

  return (
    <article
      className={`${styles.card} ${deleting ? styles.deleting : ""}`}
      style={{ borderLeftColor: categoryColor }}
    >
      <div
        className={styles.cardHeaderArea}
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        aria-label={`${meal.meal_type || "Meal"} card, tap to ${expanded ? "collapse" : "expand"}`}
        onClick={() => setExpanded((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setExpanded((prev) => !prev);
          }
        }}
      >
        <div className={styles.topRow}>
          {activeImageUrl ? (
            <button
              type="button"
              className={styles.thumbWrapper}
              onClick={(e) => {
                e.stopPropagation();
                onPreviewImage?.(activeImageUrl);
              }}
              aria-label="View full meal photo"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeImageUrl}
                alt={meal.raw_input || meal.meal_type || "Meal"}
                className={styles.thumb}
              />
              <span className={styles.zoomBadge}>VIEW</span>
            </button>
          ) : (
            <div
              className={styles.typeBadgePlaceholder}
              style={{ borderColor: `${categoryColor}55` }}
            >
              <span className={styles.typeBadgeLetter} style={{ color: categoryColor }}>
                {mealTypeKey.charAt(0).toUpperCase()}
              </span>
            </div>
          )}

          <div className={styles.mainInfo}>
            <div className={styles.badgeRow}>
              <Badge
                label={(meal.meal_type || "MEAL").toUpperCase()}
                variant="primary"
                size="sm"
              />
              <Badge label={priority.label} variant={priority.variant} size="sm" />
              {mealTimeStr ? <span className={styles.timeText}>• {mealTimeStr}</span> : null}
            </div>

            <p className={`${styles.rawInputText} ${expanded ? styles.rawInputExpanded : ""}`}>
              {meal.raw_input || "Logged Meal"}
            </p>

            <div className={styles.macroPillsRow}>
              <span className={styles.macroPillProtein}>P: {protein}g</span>
              <span className={styles.macroDivider}>·</span>
              <span className={styles.macroPillCarbs}>C: {carbs}g</span>
              <span className={styles.macroDivider}>·</span>
              <span className={styles.macroPillFat}>F: {fat}g</span>
            </div>
          </div>

          <div className={styles.rightCol}>
            <span className={styles.calorieNumber}>
              {meal.total_calories || meal.calories || 0}
            </span>
            <span className={styles.calorieUnit}>kcal</span>

            <div className={styles.actionIconRow}>
              {isToday && onDelete ? (
                <button
                  type="button"
                  onClick={handleDeleteClick}
                  className={styles.deleteBtn}
                  disabled={deleting}
                  aria-label={`Delete meal ${meal.raw_input || ""}`}
                  title="Delete meal"
                >
                  <CloseIcon size={12} color="var(--color-danger-text)" />
                </button>
              ) : null}
              <span className={styles.expandChevron} aria-hidden="true">
                {expanded ? (
                  <ChevronUpIcon size={15} color="var(--color-text-secondary)" />
                ) : (
                  <ChevronDownIcon size={15} color="var(--color-text-secondary)" />
                )}
              </span>
            </div>
          </div>
        </div>

        <div className={styles.macroRatioBarContainer} aria-hidden="true">
          <div
            className={styles.macroBarSegment}
            style={{ flexGrow: proteinFlex, backgroundColor: "var(--color-protein)" }}
          />
          <div
            className={styles.macroBarSegment}
            style={{ flexGrow: carbsFlex, backgroundColor: "var(--color-carbs)" }}
          />
          <div
            className={styles.macroBarSegment}
            style={{ flexGrow: fatFlex, backgroundColor: "var(--color-fat)" }}
          />
        </div>
      </div>

      {expanded ? (
        <div className={styles.expandedBody}>
          {onUpdateMealType ? (
            <div className={styles.mealTypeEditRow}>
              <span className={styles.mealTypeEditLabel}>MEAL TYPE</span>
              <div className={styles.mealTypeTrack} role="tablist" aria-label="Update meal type">
                {MEAL_TYPES.map((t) => {
                  const isActive = mealTypeKey === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      disabled={updatingType || isActive}
                      className={`${styles.mealTypePill} ${isActive ? styles.mealTypePillActive : ""}`}
                      onClick={async () => {
                        setUpdatingType(true);
                        try {
                          await onUpdateMealType(meal.id, t);
                        } finally {
                          setUpdatingType(false);
                        }
                      }}
                    >
                      {t.charAt(0).toUpperCase() + t.slice(1)}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          {activeImageUrl ? (
            <button
              type="button"
              className={styles.imageBannerContainer}
              onClick={() => onPreviewImage?.(activeImageUrl)}
              aria-label="View enlarged meal photo"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeImageUrl}
                alt={meal.raw_input || meal.meal_type || "Meal"}
                className={styles.imageBanner}
              />
              <span className={styles.imageBannerOverlay}>Tap to enlarge photo</span>
            </button>
          ) : null}

          {foodItems.length > 0 ? (
            <div className={styles.foodItemsBox}>
              <div className={styles.foodItemsHeader}>
                <span className={styles.foodItemsHeaderTitle}>ITEMIZED FOOD BREAKDOWN</span>
                <span className={styles.foodItemsCount}>
                  {foodItems.length} {foodItems.length === 1 ? "item" : "items"}
                </span>
              </div>

              {foodItems.map((item, idx) => {
                const portionLabel = formatPortion(item.quantity, item.unit);
                const canEdit = Boolean(isToday && handleUpdatePortion && item.id);
                return (
                  <div key={item.id || idx} className={styles.foodItemRow}>
                    <div className={styles.foodItemLeft}>
                      <div className={styles.foodItemNameRow}>
                        <span className={styles.foodItemName}>{item.name}</span>
                        {portionLabel ? (
                          canEdit ? (
                            <button
                              type="button"
                              className={`${styles.foodItemPortion} ${styles.foodItemPortionEditable}`}
                              onClick={() => setEditingItem(item)}
                              aria-label={`Edit portion for ${item.name}`}
                              title="Edit portion"
                            >
                              <span>{portionLabel}</span>
                              <EditIcon size={11} color="var(--color-primary)" />
                            </button>
                          ) : (
                            <span className={styles.foodItemPortion}>{portionLabel}</span>
                          )
                        ) : null}
                      </div>
                      <span className={styles.foodItemMacros}>
                        P: {item.protein || 0}g · C: {item.carbs || 0}g · F: {item.fat || 0}g
                      </span>
                    </div>
                    <span className={styles.foodItemCals}>{item.calories} kcal</span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      <PortionEditModal
        visible={Boolean(editingItem)}
        mealId={meal.id}
        meal={meal}
        item={editingItem}
        onClose={() => setEditingItem(null)}
        onSave={handleUpdatePortion}
      />

      <ConfirmDeleteMealModal
        isOpen={showConfirmModal}
        onClose={() => setShowConfirmModal(false)}
        onConfirm={handleConfirmDelete}
        meal={meal}
        isDeleting={deleting}
      />
    </article>
  );
}
