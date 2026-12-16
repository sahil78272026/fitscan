"use client";

import { useEffect, useRef, useState } from "react";
import { spring, clamp01 } from "./spring";
import styles from "./RecedeExit.module.css";

export const EXIT_DURATION = 0.38;

/**
 * Pure deterministic recede-and-collapse frame as a function of t.
 * Pulls the item backwards (scale 1 -> 0.90, opacity 1 -> 0) and collapses space.
 */
export function computeRecedeFrame(t) {
  const safeT = Math.max(0, Number(t) || 0);
  return {
    scale: spring(safeT, "settle", 1, 0.90),
    opacity: clamp01(spring(safeT, "soft", 1, 0)),
    translateY: spring(safeT, "settle", 0, -6),
    collapseRatio: clamp01(spring(Math.max(0, safeT - 0.08), "settle", 1, 0)),
  };
}

export function RecedeExit({ exiting, onExited, className = "", style, children }) {
  const [t, setT] = useState(0);
  const [measuredHeight, setMeasuredHeight] = useState(null);
  const containerRef = useRef(null);
  const timerRef = useRef(null);
  const calledExitRef = useRef(false);
  const onExitedRef = useRef(onExited);

  useEffect(() => {
    onExitedRef.current = onExited;
  }, [onExited]);

  useEffect(() => {
    if (!exiting) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      calledExitRef.current = false;
      const resetTimer = setTimeout(() => {
        setT(0);
        setMeasuredHeight(null);
      }, 0);
      return () => clearTimeout(resetTimer);
    }

    const node = containerRef.current;
    const initialH = node
      ? Math.max(node.scrollHeight || 0, node.getBoundingClientRect().height || 0)
      : null;

    const dt = 1 / 60;
    let current = 0;

    timerRef.current = setInterval(() => {
      if (current === 0 && initialH && initialH > 0) {
        setMeasuredHeight(initialH);
      }
      current = Math.min(EXIT_DURATION, current + dt);
      setT(current);
      if (current >= EXIT_DURATION) {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        if (!calledExitRef.current && onExitedRef.current) {
          calledExitRef.current = true;
          onExitedRef.current();
        }
      }
    }, 1000 / 60);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [exiting]);

  if (!exiting) {
    return (
      <div
        ref={containerRef}
        className={`${styles.root} ${className}`.trim()}
        style={style}
      >
        {children}
      </div>
    );
  }

  const frame = computeRecedeFrame(t);
  const collapseStyle =
    measuredHeight !== null
      ? {
          maxHeight: `${Math.max(0, measuredHeight * frame.collapseRatio)}px`,
        }
      : {};

  return (
    <div
      ref={containerRef}
      className={`${styles.root} ${styles.exiting} ${className}`.trim()}
      style={{
        ...style,
        ...collapseStyle,
        opacity: frame.opacity,
        transform: `translateY(${frame.translateY}px) scale(${frame.scale})`,
      }}
    >
      {children}
    </div>
  );
}

export default RecedeExit;
