"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import styles from "./RulerScale.module.css";

const TICK_SPACING = 10;

export default function RulerScale({
  value,
  min,
  max,
  step = 1,
  unit = "",
  majorStep = 5,
  onChange,
  formatValue,
  formatTick,
  accessibilityLabel = "Scale selector",
}) {
  const scrollerRef = useRef(null);
  const lastReportedRef = useRef(null);
  const isPointerDownRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartScrollRef = useRef(0);
  const settleTimerRef = useRef(null);

  const totalSteps = Math.max(1, Math.round((max - min) / step));
  const clampedValue = Math.min(max, Math.max(min, Number(value) || min));
  const currentIdx = Math.round((clampedValue - min) / step);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || isPointerDownRef.current) return;
    if (
      lastReportedRef.current !== null &&
      Math.abs(lastReportedRef.current - clampedValue) < step * 0.25
    ) {
      return;
    }
    lastReportedRef.current = clampedValue;
    el.scrollLeft = currentIdx * TICK_SPACING;
  }, [currentIdx, clampedValue, step]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    };
  }, []);

  const reportFromScroll = useCallback(
    (scrollLeft) => {
      const idx = Math.min(
        totalSteps,
        Math.max(0, Math.round(scrollLeft / TICK_SPACING))
      );
      const nextVal = Number((min + idx * step).toFixed(2));
      if (lastReportedRef.current !== nextVal) {
        lastReportedRef.current = nextVal;
        if (onChange) onChange(nextVal);
      }
    },
    [totalSteps, min, step, onChange]
  );

  const handleScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    reportFromScroll(el.scrollLeft);
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      lastReportedRef.current = null;
    }, 180);
  }, [reportFromScroll]);

  const handlePointerDown = (e) => {
    const el = scrollerRef.current;
    if (!el || e.pointerType === "touch") return;
    isPointerDownRef.current = true;
    dragStartXRef.current = e.clientX;
    dragStartScrollRef.current = el.scrollLeft;
    el.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (!isPointerDownRef.current) return;
    const el = scrollerRef.current;
    if (!el) return;
    const dx = e.clientX - dragStartXRef.current;
    el.scrollLeft = dragStartScrollRef.current - dx;
  };

  const handlePointerUp = () => {
    isPointerDownRef.current = false;
  };

  const ticks = useMemo(() => {
    return Array.from({ length: totalSteps + 1 }).map((_, idx) => {
      const val = Number((min + idx * step).toFixed(2));
      const isMajor = Math.abs(val % majorStep) < 0.001;
      return (
        <div key={idx} className={styles.tickCol}>
          {isMajor ? (
            <span className={styles.tickLabel}>
              {formatTick ? formatTick(val) : step < 1 ? val.toFixed(0) : val}
            </span>
          ) : null}
          <span
            className={`${styles.tickBar} ${
              isMajor ? styles.tickBarMajor : styles.tickBarMinor
            }`}
          />
        </div>
      );
    });
  }, [totalSteps, min, step, majorStep, formatTick]);

  const displayVal = formatValue
    ? formatValue(clampedValue)
    : step < 1
      ? clampedValue.toFixed(1)
      : String(Math.round(clampedValue));

  return (
    <div className={styles.wrap} aria-label={accessibilityLabel}>
      <div className={styles.valueRow}>
        <span className={styles.valueNum}>{displayVal}</span>
        {unit && !formatValue ? <span className={styles.valueUnit}>{unit}</span> : null}
      </div>

      <div className={styles.rulerTrack}>
        <span aria-hidden="true" className={styles.centerNeedleCap} />
        <span aria-hidden="true" className={styles.centerNeedle} />
        <span aria-hidden="true" className={styles.edgeFadeLeft} />
        <span aria-hidden="true" className={styles.edgeFadeRight} />
        <div
          ref={scrollerRef}
          className={styles.scroller}
          onScroll={handleScroll}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <div className={styles.tickRow}>{ticks}</div>
        </div>
      </div>
    </div>
  );
}
