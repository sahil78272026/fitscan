"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CheckCircleIcon,
  CloseIcon,
  InfoIcon,
  AlertTriangleIcon,
} from "@/components/ui/Icons";
import { spring, clamp01 } from "@/motion/spring";

const ToastContext = createContext({
  showToast: () => {},
  hideToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

const DEFAULT_TITLES = {
  success: "Success",
  error: "Error",
  warning: "Notice",
  info: "Update",
};

export function ToastProvider({ children }) {
  const [toastConfig, setToastConfig] = useState(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [animT, setAnimT] = useState(0);
  const timerRef = useRef(null);
  const leaveTimerRef = useRef(null);
  const animIntervalRef = useRef(null);
  const remainingRef = useRef(3200);
  const startedAtRef = useRef(0);
  const isMountedRef = useRef(true);

  const stopAnimInterval = useCallback(() => {
    if (animIntervalRef.current) {
      clearInterval(animIntervalRef.current);
      animIntervalRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    stopAnimInterval();
  }, [stopAnimInterval]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearTimers();
    };
  }, [clearTimers]);

  const runSpringAnim = useCallback(
    (duration, onDone) => {
      stopAnimInterval();
      let cur = 0;
      setAnimT(0);
      animIntervalRef.current = setInterval(() => {
        cur = Math.min(duration, cur + 1 / 60);
        if (isMountedRef.current) {
          setAnimT(cur);
        }
        if (cur >= duration) {
          stopAnimInterval();
          onDone?.();
        }
      }, 1000 / 60);
    },
    [stopAnimInterval]
  );

  const hideToast = useCallback(() => {
    clearTimers();
    setIsLeaving(true);
    runSpringAnim(0.22, () => {
      if (isMountedRef.current) {
        setToastConfig(null);
        setIsLeaving(false);
      }
    });
  }, [clearTimers, runSpringAnim]);

  const startAutoHide = useCallback(
    (ms) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      remainingRef.current = ms;
      startedAtRef.current = Date.now();
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        if (isMountedRef.current) {
          hideToast();
        }
      }, ms);
    },
    [hideToast]
  );

  const pauseAutoHide = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(800, remainingRef.current - elapsed);
    }
  }, []);

  const resumeAutoHide = useCallback(() => {
    if (toastConfig && !timerRef.current && !isLeaving) {
      startAutoHide(remainingRef.current || 2200);
    }
  }, [toastConfig, isLeaving, startAutoHide]);

  const showToast = useCallback(
    (input, legacyType = "success") => {
      clearTimers();
      setIsLeaving(false);

      let normalized;
      if (typeof input === "string") {
        const type = legacyType || "success";
        normalized = {
          id: Date.now(),
          type,
          title: DEFAULT_TITLES[type] || "Update",
          message: input,
          badge: "",
          calories: null,
          macros: null,
          duration: 3200,
        };
      } else if (input && typeof input === "object") {
        const type = input.type || "success";
        normalized = {
          id: Date.now(),
          type,
          title: input.title || DEFAULT_TITLES[type] || "Event Recorded",
          message: input.message || input.subtitle || "",
          badge: input.badge || "",
          calories: input.calories ?? null,
          macros: input.macros ?? null,
          duration: input.duration ?? 3200,
        };
      } else {
        return;
      }

      setToastConfig(normalized);
      runSpringAnim(0.32);
      startAutoHide(normalized.duration);
    },
    [clearTimers, runSpringAnim, startAutoHide]
  );

  const contextValue = useMemo(
    () => ({ showToast, hideToast }),
    [showToast, hideToast]
  );

  const borderColor =
    toastConfig?.type === "error"
      ? "rgba(217, 93, 78, 0.42)"
      : toastConfig?.type === "warning"
        ? "rgba(223, 160, 53, 0.42)"
        : toastConfig?.type === "info"
          ? "rgba(59, 130, 196, 0.40)"
          : "var(--color-primary-border)";

  const toastOpacity = isLeaving
    ? clamp01(spring(animT, "soft", 1, 0))
    : clamp01(spring(animT, "soft", 0, 1));
  const toastTranslateY = isLeaving
    ? spring(animT, "settle", 0, -10)
    : spring(animT, "settle", -10, 0);

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div
        role="region"
        aria-label="Notifications"
        style={{
          position: "fixed",
          top: "max(14px, env(safe-area-inset-top, 14px))",
          left: "50%",
          transform: "translateX(-50%)",
          width: "calc(100% - 32px)",
          maxWidth: "460px",
          zIndex: 9999,
          pointerEvents: "none",
        }}
      >
        {toastConfig ? (
          <div
            key={toastConfig.id}
            role="status"
            aria-live="polite"
            onMouseEnter={pauseAutoHide}
            onMouseLeave={resumeAutoHide}
            onFocus={pauseAutoHide}
            onBlur={resumeAutoHide}
            style={{
              pointerEvents: "auto",
              display: "flex",
              alignItems: "center",
              gap: "12px",
              /* outer 20 - pad 10 = inner 10 */
              padding: "10px 14px",
              borderRadius: "20px",
              background: "var(--color-surface)",
              border: `1px solid ${borderColor}`,
              opacity: toastOpacity,
              transform: `translateY(${toastTranslateY}px)`,
            }}
          >
            <div style={{ flexShrink: 0, display: "flex", alignItems: "center" }}>
              {toastConfig.type === "error" ? (
                <AlertTriangleIcon size={20} color="var(--color-danger-text)" />
              ) : toastConfig.type === "warning" ? (
                <AlertTriangleIcon size={20} color="var(--color-warning)" />
              ) : toastConfig.type === "info" ? (
                <InfoIcon size={20} color="var(--color-info)" />
              ) : (
                <CheckCircleIcon size={20} color="var(--color-success)" />
              )}
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  marginBottom: toastConfig.message || toastConfig.macros ? "2px" : 0,
                }}
              >
                <span
                  style={{
                    fontSize: "14px",
                    fontWeight: 700,
                    color: "var(--color-text-primary)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {toastConfig.title}
                </span>
                {toastConfig.badge ? (
                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      color: "var(--color-primary)",
                      background: "var(--color-primary-light)",
                      border: "1px solid var(--color-primary-border)",
                      /* outer 20 - pad 10 = inner 10 */
                      borderRadius: "10px",
                      padding: "2px 7px",
                      textTransform: "uppercase",
                      flexShrink: 0,
                    }}
                  >
                    {toastConfig.badge}
                  </span>
                ) : null}
              </div>

              {toastConfig.message ? (
                <p
                  style={{
                    fontSize: "12px",
                    color: "var(--color-text-secondary)",
                    lineHeight: 1.4,
                    margin: 0,
                  }}
                >
                  {toastConfig.message}
                </p>
              ) : null}

              {toastConfig.macros ? (
                <div style={{ display: "flex", gap: "10px", marginTop: "4px", fontVariantNumeric: "tabular-nums" }}>
                  {toastConfig.macros.protein !== undefined ? (
                    <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--color-text-secondary)" }}>
                      P: {toastConfig.macros.protein}g
                    </span>
                  ) : null}
                  {toastConfig.macros.carbs !== undefined ? (
                    <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--color-text-secondary)" }}>
                      C: {toastConfig.macros.carbs}g
                    </span>
                  ) : null}
                  {toastConfig.macros.fat !== undefined ? (
                    <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--color-text-secondary)" }}>
                      F: {toastConfig.macros.fat}g
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            {toastConfig.calories ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "var(--color-primary-light)",
                  border: "1px solid var(--color-primary-border)",
                  /* outer 20 - pad 10 = inner 10 */
                  borderRadius: "10px",
                  padding: "4px 8px",
                  flexShrink: 0,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                <span style={{ fontSize: "13px", fontWeight: 800, color: "var(--color-primary)", lineHeight: 1.1 }}>
                  +{toastConfig.calories}
                </span>
                <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--color-brand-accent)", lineHeight: 1.1 }}>
                  kcal
                </span>
              </div>
            ) : null}

            <button
              type="button"
              onClick={hideToast}
              aria-label="Close notification"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "32px",
                height: "32px",
                borderRadius: "9999px",
                border: "none",
                background: "transparent",
                color: "var(--color-text-secondary)",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <CloseIcon size={16} />
            </button>
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}

export default ToastContext;
