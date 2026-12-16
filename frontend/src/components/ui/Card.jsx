"use client";

import styles from "./ui.module.css";

export function Card({
  children,
  variant = "default",
  padding = "md",
  onClick,
  onPress,
  className = "",
  tabularNums = false,
  style,
  ariaLabel,
  ...props
}) {
  const handleClick = onClick || onPress;
  const padClass = typeof padding === "string" ? styles[`pad_${padding}`] || styles.pad_md : "";
  const customStyle = typeof padding === "number" ? { padding, ...style } : style;
  const classes = [
    styles.cardBase,
    styles[`card_${variant}`] || styles.card_default,
    padClass,
    handleClick ? styles.cardInteractive : "",
    tabularNums ? styles.tabularNums : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  if (handleClick) {
    return (
      <button
        type="button"
        className={classes}
        onClick={handleClick}
        style={customStyle}
        aria-label={ariaLabel}
        {...props}
      >
        {children}
      </button>
    );
  }

  return (
    <div className={classes} style={customStyle} {...props}>
      {children}
    </div>
  );
}

export default Card;
