"use client";

import styles from "./ui.module.css";

export function Badge({
  children,
  label,
  icon = null,
  variant = "neutral",
  size = "md",
  selected = false,
  onClick,
  onPress,
  tabularNums = true,
  className = "",
  ...props
}) {
  const handleClick = onClick || onPress;
  const content = children ?? label;

  const classes = [
    styles.badgeBase,
    styles[`badgeSize_${size}`] || styles.badgeSize_md,
    styles[`badgeVariant_${variant}`] || styles.badgeVariant_neutral,
    selected ? styles.badgeSelected : "",
    handleClick ? styles.badgeInteractive : "",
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
        aria-pressed={selected}
        {...props}
      >
        {icon}
        {content}
      </button>
    );
  }

  return (
    <span className={classes} {...props}>
      {icon}
      {content}
    </span>
  );
}

export default Badge;
