"use client";

import { useEffect, useRef, useState } from "react";
import { CloseIcon } from "@/components/ui/Icons";
import { formatPortion } from "@/lib/formatPortion";
import styles from "./PortionEditModal.module.css";

function PortionEditContent({ mealId, item, onClose, onSave }) {
  const initialQty = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
  const [qtyText, setQtyText] = useState(() =>
    Number.isInteger(initialQty)
      ? String(initialQty)
      : String(Number(initialQty.toFixed(2)))
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const baseQty = initialQty;
  const parsedQty = parseFloat(qtyText);
  const isValid = Number.isFinite(parsedQty) && parsedQty > 0 && parsedQty <= 10000;
  const ratio = isValid ? parsedQty / baseQty : 1;

  const unitLower = String(item.unit || "serving").trim().toLowerCase();
  const isWeightOrVol = ["g", "gm", "gms", "gram", "grams", "ml"].includes(unitLower);
  const step = isWeightOrVol ? 10 : 0.5;

  const previewCals = Math.max(0, Math.round((item.calories || 0) * ratio));
  const previewP = Number(((item.protein || 0) * ratio).toFixed(1));
  const previewC = Number(((item.carbs || 0) * ratio).toFixed(1));
  const previewF = Number(((item.fat || 0) * ratio).toFixed(1));

  const adjustBy = (delta) => {
    const current = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : baseQty;
    const next = Math.max(isWeightOrVol ? 5 : 0.25, Number((current + delta).toFixed(2)));
    setQtyText(String(next));
    setErrorMsg("");
  };

  const applyMultiplier = (mult) => {
    const next = Number((baseQty * mult).toFixed(2));
    setQtyText(String(Math.max(0.1, next)));
    setErrorMsg("");
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!isValid || saving || !onSave) return;
    setSaving(true);
    setErrorMsg("");
    try {
      await onSave(mealId, item.id, Number(parsedQty.toFixed(2)));
      onClose?.();
    } catch (err) {
      setErrorMsg(err?.message || "Could not update portion.");
      setSaving(false);
    }
  };

  return (
    <form className={styles.card} onSubmit={handleSave}>
      <div className={styles.headerRow}>
        <div>
          <span className={styles.title}>Adjust Portion</span>
          <h2 id="portion-edit-title" className={styles.itemName}>
            {item.name}
          </h2>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          disabled={saving}
          aria-label="Close portion editor"
        >
          <CloseIcon size={16} color="var(--color-text-secondary)" />
        </button>
      </div>

      <div className={styles.stepperRow}>
        <button
          type="button"
          className={styles.stepBtn}
          onClick={() => adjustBy(-step)}
          disabled={saving}
          aria-label="Decrease portion"
        >
          -
        </button>

        <div className={styles.inputWrap}>
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0.1"
            max="10000"
            className={styles.qtyInput}
            value={qtyText}
            onChange={(e) => {
              setQtyText(e.target.value);
              setErrorMsg("");
            }}
            aria-label="Portion quantity"
            autoFocus
          />
          <span className={styles.unitLabel}>{item.unit || "serving"}</span>
        </div>

        <button
          type="button"
          className={styles.stepBtn}
          onClick={() => adjustBy(step)}
          disabled={saving}
          aria-label="Increase portion"
        >
          +
        </button>
      </div>

      <div className={styles.chipRow}>
        {[0.5, 1, 1.5, 2].map((mult) => {
          const targetVal = Number((baseQty * mult).toFixed(2));
          const active = isValid && Math.abs(parsedQty - targetVal) < 0.01;
          return (
            <button
              key={mult}
              type="button"
              className={`${styles.chip} ${active ? styles.chipActive : ""}`}
              onClick={() => applyMultiplier(mult)}
              disabled={saving}
            >
              {mult}x
            </button>
          );
        })}
      </div>

      <div className={styles.previewBox}>
        <span className={styles.previewPortion}>
          {isValid
            ? `${formatPortion(parsedQty, item.unit)} · ${previewCals} kcal`
            : "Enter a valid portion greater than 0"}
        </span>
        <span className={styles.previewMacros}>
          P: {previewP}g · C: {previewC}g · F: {previewF}g
        </span>
      </div>

      {errorMsg ? <p className={styles.errorText}>{errorMsg}</p> : null}

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.cancelBtn}
          onClick={onClose}
          disabled={saving}
        >
          Cancel
        </button>
        <button
          type="submit"
          className={styles.saveBtn}
          disabled={!isValid || saving}
        >
          {saving ? "Saving..." : "Update Macros"}
        </button>
      </div>
    </form>
  );
}

export default function PortionEditModal({
  visible,
  isOpen,
  mealId,
  meal,
  item,
  onClose,
  onSave,
}) {
  const dialogRef = useRef(null);
  const pressedOutsideRef = useRef(false);
  const open = Boolean((visible ?? isOpen) && item);
  const resolvedMealId = mealId ?? meal?.id;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Ignore if already open
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handlePointerDown = (e) => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    pressedOutsideRef.current =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
  };

  const handlePointerUp = (e) => {
    const dialog = dialogRef.current;
    if (!dialog || !pressedOutsideRef.current) return;
    const rect = dialog.getBoundingClientRect();
    const releasedOutside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    pressedOutsideRef.current = false;
    if (releasedOutside) {
      onClose?.();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="portion-edit-title"
      closedby="any"
      onCancel={(e) => {
        e.preventDefault();
        onClose?.();
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      {open ? (
        <PortionEditContent
          key={`${resolvedMealId || "meal"}-${item.id || item.name}`}
          mealId={resolvedMealId}
          item={item}
          onClose={onClose}
          onSave={onSave}
        />
      ) : null}
    </dialog>
  );
}
