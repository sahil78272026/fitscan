"use client";

import { useState, useSyncExternalStore } from "react";
import { CloseIcon } from "@/components/ui/Icons";
import styles from "./InAppBrowserBanner.module.css";

const IN_APP_RE = /Instagram|FBAN|FBAV|FB_IAB|BytedanceWebview|TikTok|Line\/|;\s*wv\)/i;

function subscribeNoop() {
  return () => {};
}

function getBrowserEnvSnapshot() {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return "none";
  }
  const ua = navigator.userAgent || "";
  if (!IN_APP_RE.test(ua)) return "none";
  if (/android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  return "other";
}

function getServerSnapshot() {
  return "none";
}

export default function InAppBrowserBanner() {
  const env = useSyncExternalStore(
    subscribeNoop,
    getBrowserEnvSnapshot,
    getServerSnapshot
  );
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);

  if (dismissed || env === "none") return null;

  const isAndroid = env === "android";
  const isIos = env === "ios";

  const handleOpenChrome = () => {
    const { host, pathname, search, hash } = window.location;
    const intentUrl = `intent://${host}${pathname}${search}${hash}#Intent;scheme=https;package=com.android.chrome;end`;
    window.location.href = intentUrl;
  };

  const handleOpenSafari = () => {
    const url = window.location.href;
    // Try copying link as a reliable fallback if the iOS WebView blocks scheme jump
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(() => setCopied(true)).catch(() => {});
    }
    const safariUrl = url.replace(/^https?:\/\//i, "x-safari-https://");
    window.location.href = safariUrl;
  };

  return (
    <div className={styles.banner} role="region" aria-label="Open in external browser">
      <div className={styles.textCol}>
        <span className={styles.title}>
          {isAndroid
            ? "Faster Google Sign-In in Chrome"
            : isIos
              ? "Faster Google Sign-In in Safari"
              : "Open in your browser"}
        </span>
        <span className={styles.sub}>
          {isIos
            ? copied
              ? "Link copied — tap ••• and choose Open in Safari."
              : "Tap ••• → Open in Safari to keep your Google session."
            : "Avoid typing your email & password manually."}
        </span>
      </div>

      <div className={styles.actions}>
        {isAndroid ? (
          <button
            type="button"
            className={styles.actionBtn}
            onClick={handleOpenChrome}
          >
            Open in Chrome
          </button>
        ) : isIos ? (
          <button
            type="button"
            className={styles.actionBtn}
            onClick={handleOpenSafari}
          >
            {copied ? "Copied" : "Open in Safari"}
          </button>
        ) : null}

        <button
          type="button"
          className={styles.closeBtn}
          onClick={() => setDismissed(true)}
          aria-label="Dismiss browser notice"
        >
          <CloseIcon size={14} color="var(--color-text-secondary)" />
        </button>
      </div>
    </div>
  );
}
