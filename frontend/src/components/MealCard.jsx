"use client";

import { useState } from "react";
import ConfirmDeleteMealModal from "./ConfirmDeleteMealModal";
import styles from "./MealCard.module.css";

function formatPortion(quantity, unit) {
  const num = typeof quantity === "number" ? quantity : parseFloat(quantity);
  const hasQty = Number.isFinite(num) && num > 0;
  const qtyStr = hasQty
    ? Number.isInteger(num)
      ? String(num)
      : String(Number(num.toFixed(2)))
    : "";
  const rawUnit = typeof unit === "string" ? unit.trim() : "";
  const lowerUnit = rawUnit.toLowerCase();

  if (hasQty && rawUnit) {
    if (lowerUnit === "grams" || lowerUnit === "gram" || lowerUnit === "gms" || lowerUnit === "gm" || lowerUnit === "g") {
      return `${qtyStr}g`;
    }
    if (lowerUnit === "ml" || lowerUnit === "kg" || lowerUnit === "l") {
      return `${qtyStr}${lowerUnit}`;
    }
    return `${qtyStr} ${rawUnit}`;
  }
  if (rawUnit) return rawUnit;
  if (hasQty) return `${qtyStr}×`;
  return "";
}

function renderMealIcon(mealType) {
  const type = (mealType || "").toLowerCase();
  if (type === "breakfast") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2v6"/>
        <path d="m4.93 10.93 4.24-4.24"/>
        <path d="M2 18h20"/>
        <path d="M20 18a8 8 0 0 0-16 0"/>
      </svg>
    );
  }
  if (type === "lunch") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="4"/>
        <path d="M12 2v2"/>
        <path d="M12 20v2"/>
        <path d="m4.93 4.93 1.41 1.41"/>
        <path d="m17.66 17.66 1.41 1.41"/>
        <path d="M2 12h2"/>
        <path d="M20 12h2"/>
        <path d="m6.34 17.66-1.41 1.41"/>
        <path d="m19.07 4.93-1.41 1.41"/>
      </svg>
    );
  }
  if (type === "dinner") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>
      </svg>
    );
  }
  if (type === "snack") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 8h1a4 4 0 1 1 0 8h-1"/>
        <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>
        <line x1="6" y1="2" x2="6" y2="4"/>
        <line x1="10" y1="2" x2="10" y2="4"/>
        <line x1="14" y1="2" x2="14" y2="4"/>
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/>
      <path d="M7 2v20"/>
      <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>
    </svg>
  );
}

export default function MealCard({ meal, onDelete, onUpdateItemPortion }) {
  const [expanded, setExpanded] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [editingItemId, setEditingItemId] = useState(null);
  const [editQty, setEditQty] = useState("");
  const [savingPortion, setSavingPortion] = useState(false);

  const startEditPortion = (e, item) => {
    e.stopPropagation();
    if (!onUpdateItemPortion || !item?.id) return;
    const q = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
    setEditingItemId(item.id);
    setEditQty(Number.isInteger(q) ? String(q) : String(Number(q.toFixed(2))));
  };

  const handleSavePortion = async (e, item) => {
    e.stopPropagation();
    const parsed = parseFloat(editQty);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10000 || savingPortion) return;
    setSavingPortion(true);
    try {
      await onUpdateItemPortion(meal.id, item.id, Number(parsed.toFixed(2)));
      setEditingItemId(null);
    } finally {
      setSavingPortion(false);
    }
  };

  const handleDeleteClick = (e) => {
    e.stopPropagation();
    setShowConfirmModal(true);
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(meal.id);
    } finally {
      setDeleting(false);
      setShowConfirmModal(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setExpanded((prev) => !prev);
    }
  };

  const timeStr = new Date(meal.logged_at).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const getMealPriority = (m) => {
    const type = (m.meal_type || "").toLowerCase();
    const protein = Number(m.total_protein) || 0;
    const calories = Number(m.total_calories) || 0;
    if (type === "dinner" || protein >= 35 || calories >= 550) return "high";
    if (type === "snack" || calories < 300) return "low";
    return "medium";
  };

  const priority = getMealPriority(meal);
  const priorityClass =
    priority === "high"
      ? styles.cardPriorityHigh
      : priority === "low"
      ? styles.cardPriorityLow
      : styles.cardPriorityMedium;

  const priorityBadge =
    priority === "high"
      ? "Recovery Anchor"
      : priority === "low"
      ? "Snack"
      : "Balanced";

  return (
    <div
      className={`${styles.card} ${priorityClass} ${expanded ? styles.expanded : ""} ${deleting ? styles.deleting : ""}`}
      onClick={() => setExpanded(!expanded)}
      onKeyDown={handleKeyDown}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      aria-label={`${meal.meal_type} meal, ${meal.total_calories} kcal. ${expanded ? "Collapse" : "Expand"} details.`}
    >
      <div className={styles.header}>
        <div className={styles.left}>
          {meal.image_url ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={meal.image_url}
              alt={meal.meal_type}
              className={styles.mealThumb}
            />
          ) : (
            <span className={styles.icon}>{renderMealIcon(meal.meal_type)}</span>
          )}
          <div className={styles.info}>
            <div className={styles.typeRow}>
              <span className={styles.mealType}>{meal.meal_type}</span>
              <span className={styles.priorityBadge}>{priorityBadge}</span>
            </div>
            <div className={styles.glanceableMacros}>
              P: {meal.total_protein || 0}g • C: {meal.total_carbs || 0}g • F: {meal.total_fat || 0}g
            </div>
            <span className={styles.time}>{timeStr}</span>
          </div>
        </div>
        <div className={styles.right}>
          <span className={styles.calories}>{meal.total_calories}</span>
          <span className={styles.kcalLabel}>kcal</span>
          {onDelete && (
            <button
              className={styles.deleteBtn}
              onClick={handleDeleteClick}
              disabled={deleting}
              title="Delete meal"
              aria-label={`Delete ${meal.meal_type} meal`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3,6 5,6 21,6" />
                <path d="M19,6v14a2,2,0,0,1-2,2H7a2,2,0,0,1-2-2V6m3,0V4a2,2,0,0,1,2-2h4a2,2,0,0,1,2,2v2" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className={styles.items}>
          {meal.image_url && (
            <div className={styles.imageContainer}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={meal.image_url}
                alt={meal.raw_input || meal.meal_type}
                className={styles.expandedImage}
              />
            </div>
          )}
          <div className={styles.rawInput}>&ldquo;{meal.raw_input}&rdquo;</div>

          {/* Macro breakdown summary */}
          <div className={styles.macroSummaryRow}>
            <span style={{ color: "#38BDF8" }}>P: {meal.total_protein || 0}g</span>
            <span style={{ color: "#10B981" }}>C: {meal.total_carbs || 0}g</span>
            <span style={{ color: "#F59E0B" }}>F: {meal.total_fat || 0}g</span>
          </div>

          {(meal.food_items || []).map((item) => {
            const portionLabel = formatPortion(item.quantity, item.unit);
            const isEditing = editingItemId === item.id;
            const baseQty = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
            const parsedQty = parseFloat(editQty);
            const ratio = isEditing && Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty / baseQty : 1;
            const displayCalories = isEditing ? Math.max(0, Math.round((item.calories || 0) * ratio)) : item.calories;
            const displayProtein = isEditing ? Number(((item.protein || 0) * ratio).toFixed(1)) : (item.protein || 0);
            const displayCarbs = isEditing ? Number(((item.carbs || 0) * ratio).toFixed(1)) : (item.carbs || 0);
            const displayFat = isEditing ? Number(((item.fat || 0) * ratio).toFixed(1)) : (item.fat || 0);

            return (
              <div key={item.id} className={styles.foodItemWrapper} onClick={(e) => e.stopPropagation()}>
                <div className={styles.foodItem}>
                  <div className={styles.foodItemLeft}>
                    <div className={styles.foodNameRow}>
                      <span className={styles.foodName}>{item.name}</span>
                      {portionLabel && (
                        onUpdateItemPortion && item.id ? (
                          <button
                            type="button"
                            className={`${styles.foodPortion} ${styles.foodPortionEditable}`}
                            onClick={(e) => startEditPortion(e, item)}
                            title="Adjust portion"
                          >
                            {portionLabel} ✎
                          </button>
                        ) : (
                          <span className={styles.foodPortion}>{portionLabel}</span>
                        )
                      )}
                    </div>
                    <span className={styles.foodMacros}>
                      P: {displayProtein}g · C: {displayCarbs}g · F: {displayFat}g
                    </span>
                  </div>
                  <span className={styles.foodCalories}>{displayCalories} kcal</span>
                </div>

                {isEditing && (
                  <div className={styles.portionEditor}>
                    <div className={styles.portionQuickBtns}>
                      {[0.5, 1, 1.5, 2].map((mult) => (
                        <button
                          key={mult}
                          type="button"
                          className={styles.portionQuickBtn}
                          onClick={() => setEditQty(String(Number((baseQty * mult).toFixed(2))))}
                        >
                          {mult}×
                        </button>
                      ))}
                    </div>
                    <div className={styles.portionInputRow}>
                      <input
                        type="number"
                        step="0.25"
                        min="0.1"
                        max="10000"
                        className={styles.portionInput}
                        value={editQty}
                        onChange={(e) => setEditQty(e.target.value)}
                      />
                      <span className={styles.portionUnit}>{item.unit || "serving"}</span>
                      <button
                        type="button"
                        className={styles.portionSaveBtn}
                        onClick={(e) => handleSavePortion(e, item)}
                        disabled={savingPortion || !Number.isFinite(parsedQty) || parsedQty <= 0}
                      >
                        {savingPortion ? "..." : "Save"}
                      </button>
                      <button
                        type="button"
                        className={styles.portionCancelBtn}
                        onClick={() => setEditingItemId(null)}
                        disabled={savingPortion}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className={styles.expandHint}>
        <svg
          className={styles.chevron}
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="6,9 12,15 18,9" />
        </svg>
      </div>

      {showConfirmModal && (
        <ConfirmDeleteMealModal
          isOpen={showConfirmModal}
          onClose={() => setShowConfirmModal(false)}
          onConfirm={handleConfirmDelete}
          meal={meal}
          isDeleting={deleting}
        />
      )}
    </div>
  );
}
