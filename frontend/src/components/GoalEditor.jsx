"use client";

import { useState } from "react";
import { TargetIcon, EditIcon, CloseIcon } from "@/components/ui/Icons";
import styles from "./GoalEditor.module.css";

export default function GoalEditor({ currentGoal = 2000, onUpdate }) {
  const [editing, setEditing] = useState(false);
  const [prevGoal, setPrevGoal] = useState(currentGoal);
  const [value, setValue] = useState(String(currentGoal ?? 2000));
  const [saving, setSaving] = useState(false);

  if (currentGoal !== prevGoal) {
    setPrevGoal(currentGoal);
    setValue(String(currentGoal ?? 2000));
  }

  const handleSave = async () => {
    const goal = parseInt(value, 10);
    if (Number.isNaN(goal) || goal < 100 || goal > 10000) return;
    setSaving(true);
    try {
      await onUpdate?.(goal);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSave();
    }
    if (e.key === "Escape") {
      setValue(String(currentGoal ?? 2000));
      setEditing(false);
    }
  };

  if (!editing) {
    return (
      <button
        type="button"
        className={styles.goalDisplay}
        onClick={() => setEditing(true)}
        title="Click to change daily calorie goal"
      >
        <span className={styles.goalLeft}>
          <TargetIcon size={16} color="var(--color-primary)" />
          <span className={styles.goalText}>
            Daily Target: <strong>{Number(currentGoal || 2000).toLocaleString()} kcal</strong>
          </span>
        </span>
        <span className={styles.editBadge}>
          <EditIcon size={14} color="var(--color-primary)" />
          <span>Edit</span>
        </span>
      </button>
    );
  }

  return (
    <div className={styles.editMode}>
      <input
        type="number"
        className={styles.input}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        min={100}
        max={10000}
        aria-label="Daily calorie target in kcal"
        autoFocus
        disabled={saving}
      />
      <span className={styles.kcalSuffix}>kcal</span>
      <button
        type="button"
        className={styles.saveBtn}
        onClick={handleSave}
        disabled={saving}
      >
        {saving ? "Saving..." : "Save"}
      </button>
      <button
        type="button"
        className={styles.cancelBtn}
        onClick={() => {
          setValue(String(currentGoal ?? 2000));
          setEditing(false);
        }}
        disabled={saving}
        aria-label="Cancel editing calorie goal"
      >
        <CloseIcon size={14} />
      </button>
    </div>
  );
}
