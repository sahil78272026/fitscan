"use client";

import Link from "next/link";
import { ChevronLeftIcon } from "./Icons";
import styles from "./ui.module.css";

export function ScreenHeader({
  title,
  subtitle = null,
  onBack = null,
  backHref = null,
  backTitle = null,
  rightAction = null,
  showBorder = true,
  className = "",
  maxWidth = null,
}) {
  return (
    <header
      className={`${styles.screenHeader} ${!showBorder ? styles.screenHeaderNoBorder : ""} ${className}`}
    >
      <div
        className={styles.screenHeaderInner}
        style={maxWidth ? { maxWidth } : undefined}
      >
        <div className={styles.headerLeft}>
          {backHref ? (
            <Link
              href={backHref}
              className={styles.headerBackBtn}
              aria-label={backTitle ? `Back to ${backTitle}` : "Go back"}
            >
              <ChevronLeftIcon size={20} />
              {backTitle ? <span>{backTitle}</span> : null}
            </Link>
          ) : onBack ? (
            <button
              type="button"
              onClick={onBack}
              className={styles.headerBackBtn}
              aria-label={backTitle ? `Back to ${backTitle}` : "Go back"}
            >
              <ChevronLeftIcon size={20} />
              {backTitle ? <span>{backTitle}</span> : null}
            </button>
          ) : null}
        </div>

        <div className={styles.headerCenter}>
          <h1 className={styles.headerTitle}>{title}</h1>
          {subtitle ? <p className={`${styles.headerSubtitle} ${styles.tabularNums}`}>{subtitle}</p> : null}
        </div>

        <div className={styles.headerRight}>{rightAction}</div>
      </div>
    </header>
  );
}

export default ScreenHeader;
