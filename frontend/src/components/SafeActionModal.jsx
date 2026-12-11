"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangleIcon, CloseIcon } from "@/components/ui/Icons";
import styles from "./SafeActionModal.module.css";

function SafeActionModalBody({
  onClose,
  onConfirm,
  title,
  description,
  itemizedWarnings,
  requiredKeyword,
  confirmButtonText,
  requiresEmail,
  requiresPassword,
  userEmail,
  loading,
  titleId,
}) {
  const [typedKeyword, setTypedKeyword] = useState("");
  const [typedEmail, setTypedEmail] = useState("");
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const normalizedExpectedEmail = (userEmail || "").trim().toLowerCase();
  const isKeywordMatched = typedKeyword.trim() === requiredKeyword;
  const isEmailMatched = !requiresEmail
    ? true
    : normalizedExpectedEmail
      ? typedEmail.trim().toLowerCase() === normalizedExpectedEmail
      : typedEmail.trim().includes("@");
  const isSubmitDisabled =
    !isKeywordMatched ||
    !isEmailMatched ||
    (requiresPassword && !password.trim()) ||
    isSubmitting ||
    loading;

  const handleExecute = async (e) => {
    e.preventDefault();
    if (!isKeywordMatched) {
      setLocalError(`Please type "${requiredKeyword}" in all caps to confirm.`);
      return;
    }

    if (requiresEmail && !isEmailMatched) {
      setLocalError(
        normalizedExpectedEmail
          ? `Please type your account email (${userEmail}) to confirm.`
          : "Please enter your valid account email to confirm."
      );
      return;
    }

    if (requiresPassword && !password.trim()) {
      setLocalError("Please enter your account password to verify your identity.");
      return;
    }

    setLocalError(null);
    setIsSubmitting(true);
    try {
      await onConfirm({
        confirmation: typedKeyword.trim(),
        email: typedEmail.trim(),
        password: password.trim(),
      });
    } catch (err) {
      setLocalError(err?.message || "Verification or action failed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleExecute} className={styles.card}>
      <button
        type="button"
        className={styles.closeBtn}
        onClick={onClose}
        disabled={isSubmitting || loading}
        aria-label="Close confirmation dialog"
      >
        <CloseIcon size={16} />
      </button>

      <div className={styles.headerRow}>
        <div className={styles.iconCircle}>
          <AlertTriangleIcon size={22} color="var(--color-danger-text)" />
        </div>
        <div className={styles.headerCol}>
          <h1 id={titleId} className={styles.title}>
            {title}
          </h1>
          <span className={styles.badge}>PERMANENT ACTION</span>
        </div>
      </div>

      <p className={styles.description}>{description}</p>

      {itemizedWarnings.length > 0 ? (
        <div className={styles.warningBox}>
          <p className={styles.warningTitle}>THE FOLLOWING WILL BE PERMANENTLY ERASED:</p>
          <ul className={styles.warningList}>
            {itemizedWarnings.map((warning, idx) => (
              <li key={idx} className={styles.warningItem}>
                {warning}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {localError ? (
        <div className={styles.errorBanner} role="alert">
          {localError}
        </div>
      ) : null}

      <div className={styles.inputGroup}>
        <label htmlFor={`${titleId}-keyword`} className={styles.inputLabel}>
          Type <span className={styles.keywordHighlight}>{requiredKeyword}</span> to confirm:
        </label>
        <input
          id={`${titleId}-keyword`}
          type="text"
          className={`${styles.textInput} ${isKeywordMatched ? styles.textInputMatched : ""}`}
          placeholder={`Type ${requiredKeyword}`}
          value={typedKeyword}
          onChange={(e) => {
            setTypedKeyword(e.target.value.toUpperCase());
            if (localError) setLocalError(null);
          }}
          autoComplete="off"
          autoCapitalize="characters"
        />
      </div>

      {requiresEmail ? (
        <div className={styles.inputGroup}>
          <label htmlFor={`${titleId}-email`} className={styles.inputLabel}>
            Type your email {userEmail ? `(${userEmail})` : ""} to confirm:
          </label>
          <input
            id={`${titleId}-email`}
            type="email"
            className={`${styles.textInput} ${
              isEmailMatched && typedEmail.trim().length > 0 ? styles.textInputMatched : ""
            }`}
            placeholder={userEmail || "Enter your account email"}
            value={typedEmail}
            onChange={(e) => {
              setTypedEmail(e.target.value);
              if (localError) setLocalError(null);
            }}
            autoComplete="email"
          />
        </div>
      ) : null}

      {requiresPassword ? (
        <div className={styles.inputGroup}>
          <label htmlFor={`${titleId}-password`} className={styles.inputLabel}>
            Confirm your password {userEmail ? `(${userEmail})` : ""}:
          </label>
          <input
            id={`${titleId}-password`}
            type="password"
            className={styles.textInput}
            placeholder="Account password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (localError) setLocalError(null);
            }}
            autoComplete="current-password"
          />
        </div>
      ) : null}

      <div className={styles.actionsRow}>
        <button
          type="button"
          className={styles.cancelBtn}
          onClick={onClose}
          disabled={isSubmitting || loading}
          autoFocus
        >
          Cancel
        </button>
        <button
          type="submit"
          className={styles.confirmBtn}
          disabled={isSubmitDisabled}
        >
          {isSubmitting || loading ? "Processing..." : confirmButtonText}
        </button>
      </div>
    </form>
  );
}

export default function SafeActionModal({
  visible = false,
  isOpen = false,
  onClose,
  onConfirm,
  title = "Destructive Action",
  description = "This action cannot be undone.",
  itemizedWarnings = [],
  requiredKeyword = "DELETE",
  confirmButtonText = "Confirm Permanent Deletion",
  requiresEmail = true,
  requiresPassword = false,
  userEmail = "",
  loading = false,
}) {
  const open = Boolean(isOpen || visible);
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          // Fallback if showModal fails in non-DOM test environment
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  const handleBackdropClick = (e) => {
    if (loading) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const rect = dialog.getBoundingClientRect();
    const clickedOutside =
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom;
    if (clickedOutside && onClose) {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (loading) {
          e.preventDefault();
          return;
        }
        onClose?.();
      }}
      onClick={handleBackdropClick}
    >
      <SafeActionModalBody
        key={`${requiredKeyword}:${userEmail}`}
        onClose={onClose}
        onConfirm={onConfirm}
        title={title}
        description={description}
        itemizedWarnings={itemizedWarnings}
        requiredKeyword={requiredKeyword}
        confirmButtonText={confirmButtonText}
        requiresEmail={requiresEmail}
        requiresPassword={requiresPassword}
        userEmail={userEmail}
        loading={loading}
        titleId={titleId}
      />
    </dialog>
  );
}
