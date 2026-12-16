"use client";

import styles from "./ui.module.css";

export function Button({
  children,
  title,
  onClick,
  onPress,
  variant = "primary",
  size = "md",
  pill = false,
  fullWidth = false,
  loading = false,
  disabled = false,
  icon = null,
  iconPosition = "left",
  type = "button",
  tabularNums = false,
  className = "",
  ...props
}) {
  const handleClick = onClick || onPress;
  const isDisabled = disabled || loading;
  const content = children ?? title;

  const classes = [
    styles.btnBase,
    styles[`btnSize_${size}`] || styles.btnSize_md,
    styles[`btnVariant_${variant}`] || styles.btnVariant_primary,
    pill ? styles.btnPill : "",
    fullWidth ? styles.btnFullWidth : "",
    tabularNums ? styles.tabularNums : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type={type}
      className={classes}
      onClick={!isDisabled ? handleClick : undefined}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <span className={styles.spinner} aria-hidden="true" />
      ) : (
        <>
          {icon && iconPosition === "left" ? icon : null}
          {content}
          {icon && iconPosition === "right" ? icon : null}
        </>
      )}
    </button>
  );
}

export default Button;
