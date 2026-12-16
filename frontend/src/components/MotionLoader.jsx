"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { spring, clamp01, innerRadius } from "@/motion/spring";
import styles from "./MotionLoader.module.css";

export const FITNESS_MESSAGES = [
  "Fuel consistency beats perfection.",
  "Small daily protein wins compound.",
  "Hydrate, hit your macros, recover strong.",
  "Every logged meal sharpens your baseline.",
  "Strength is built in the kitchen and the gym.",
];

const CARD_OUTER_R = 24;
const CARD_PAD = 16;
// outer 24 - pad 16 = inner 8
export const CARD_INNER_R = innerRadius(CARD_OUTER_R, CARD_PAD);

export function computeLoaderFrame(t, fadingOut = false, fadeT = 0) {
  const safeT = Math.max(0, Number(t) || 0);
  const safeFadeT = Math.max(0, Number(fadeT) || 0);
  const enterOpacity = clamp01(spring(safeT, "soft", 0, 1));
  const enterScale = spring(safeT, "settle", 0.94, 1);

  const exitOpacity = fadingOut ? clamp01(spring(safeFadeT, "soft", 1, 0)) : 1;
  const exitScale = fadingOut ? spring(safeFadeT, "settle", 1, 0.96) : 1;

  // Continuous smooth ring rotation & breathing pulse
  const rotationDeg = (safeT * 210) % 360;
  const haloOpacity = 0.16 + 0.16 * Math.sin(safeT * Math.PI * 1.4);

  return {
    opacity: enterOpacity * exitOpacity,
    scale: fadingOut ? exitScale : enterScale,
    rotationDeg,
    haloOpacity,
  };
}

export function MotionLoadingOverlay({ visible, seed = 0 }) {
  const [prevVisible, setPrevVisible] = useState(visible);
  const [mounted, setMounted] = useState(visible);
  const [fadingOut, setFadingOut] = useState(false);
  const [t, setT] = useState(0);
  const [fadeT, setFadeT] = useState(0);
  const loopRef = useRef(null);
  const fadeRef = useRef(null);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setMounted(true);
      setFadingOut(false);
      setFadeT(0);
      setT(0);
    } else if (mounted) {
      setFadingOut(true);
      setFadeT(0);
    }
  }

  const message = useMemo(
    () => FITNESS_MESSAGES[Math.abs(Number(seed) || 0) % FITNESS_MESSAGES.length],
    [seed]
  );

  useEffect(() => {
    if (visible) {
      if (fadeRef.current) {
        clearInterval(fadeRef.current);
        fadeRef.current = null;
      }
      if (!loopRef.current) {
        let cur = 0;
        loopRef.current = setInterval(() => {
          cur += 1 / 60;
          setT(cur);
        }, 1000 / 60);
      }
      return;
    }

    if (mounted) {
      let ft = 0;
      if (fadeRef.current) clearInterval(fadeRef.current);
      fadeRef.current = setInterval(() => {
        ft = Math.min(0.32, ft + 1 / 60);
        setFadeT(ft);
        if (ft >= 0.32) {
          if (fadeRef.current) {
            clearInterval(fadeRef.current);
            fadeRef.current = null;
          }
          if (loopRef.current) {
            clearInterval(loopRef.current);
            loopRef.current = null;
          }
          setMounted(false);
          setFadingOut(false);
        }
      }, 1000 / 60);
    }
  }, [visible, mounted]);

  useEffect(() => {
    return () => {
      if (loopRef.current) clearInterval(loopRef.current);
      if (fadeRef.current) clearInterval(fadeRef.current);
    };
  }, []);

  if (!mounted) return null;

  const frame = computeLoaderFrame(t, fadingOut, fadeT);
  const ringSize = 64;
  const strokeW = 3.5;
  const r = (ringSize - strokeW * 2) / 2;
  const circ = 2 * Math.PI * r;

  return (
    <div
      className={styles.overlay}
      role="status"
      aria-live="polite"
      aria-label={message}
      style={{
        opacity: frame.opacity,
        pointerEvents: fadingOut ? "none" : "auto",
      }}
    >
      <div
        className={styles.card}
        style={{
          transform: `scale(${frame.scale})`,
        }}
      >
        <div className={styles.ringBox}>
          <svg
            width={ringSize}
            height={ringSize}
            viewBox={`0 0 ${ringSize} ${ringSize}`}
            className={styles.ringSvg}
            aria-hidden="true"
          >
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={r + 4}
              stroke="var(--color-primary, #2E6B34)"
              strokeWidth={1.5}
              strokeOpacity={frame.haloOpacity}
              fill="none"
            />
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={r}
              stroke="var(--color-surface-active, #EAE3D9)"
              strokeWidth={strokeW}
              fill="none"
            />
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={r}
              stroke="var(--color-primary, #2E6B34)"
              strokeWidth={strokeW}
              strokeDasharray={`${circ * 0.34} ${circ * 0.66}`}
              strokeLinecap="round"
              fill="none"
              transform={`rotate(${frame.rotationDeg} ${ringSize / 2} ${ringSize / 2})`}
            />
          </svg>
          <div className={styles.iconCore}>
            <svg
              width={20}
              height={20}
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M6 5v14M18 5v14M2 8v8M22 8v8M6 12h12"
                stroke="var(--color-primary, #2E6B34)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>

        <div className={styles.eyebrowPill}>
          <span className={styles.eyebrowText}>CORECONTROL</span>
        </div>

        <p className={styles.message}>{message}</p>
      </div>
    </div>
  );
}

export default MotionLoadingOverlay;
