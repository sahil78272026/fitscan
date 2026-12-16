"use client";

import { useEffect, useRef, useState } from "react";
import { spring, clamp01 } from "@/motion/spring";
import styles from "./MotionProBadge.module.css";

export function computeProShineFrame(t) {
  const safeT = Math.max(0, Number(t) || 0);
  // 2.6s repeating shine cycle: 0.75s sweep + 1.85s rest
  const cycle = safeT % 2.6;
  const sweepT = clamp01(cycle / 0.75);
  const sheenProgress = spring(sweepT, "soft", 0, 1);
  const translateX = -28 + sheenProgress * 76;
  const haloOpacity = 0.18 + 0.16 * Math.sin(safeT * Math.PI * 1.1);

  return {
    translateX,
    haloOpacity,
  };
}

export function MotionProBadge({ compact = false }) {
  const [t, setT] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => {
    const dt = 1 / 60;
    let current = 0;

    timerRef.current = setInterval(() => {
      current += dt;
      setT(current);
    }, 1000 / 60);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const frame = computeProShineFrame(t);

  return (
    <span
      className={styles.outerHalo}
      style={{
        borderColor: `rgba(46, 107, 52, ${frame.haloOpacity.toFixed(2)})`,
      }}
    >
      <span className={`${styles.badge} ${compact ? styles.badgeCompact : ""}`}>
        <span
          aria-hidden="true"
          className={styles.sheenBand}
          style={{
            transform: `translateX(${frame.translateX}px) rotate(22deg)`,
          }}
        />
        <span className={`${styles.text} ${compact ? styles.textCompact : ""}`}>
          PRO
        </span>
      </span>
    </span>
  );
}

export default MotionProBadge;
