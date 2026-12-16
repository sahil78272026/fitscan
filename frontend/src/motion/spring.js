"use client";

import { useEffect, useRef, useState } from "react";

// Pure spring: value is a function of t only. No state, no clock, no Date.now()
// renderAt(0.5) must return the exact same frame every time.

export const PRESETS = {
  follow: { stiffness: 400, damping: 40, mass: 1 },
  settle: { stiffness: 170, damping: 26, mass: 1 },
  soft: { stiffness: 90, damping: 24, mass: 1 },
};

// Analytic damped harmonic oscillator
// from -> to, with optional initial velocity v0
export function spring(t, preset, from = 0, to = 1, v0 = 0) {
  if (t <= 0) return from;

  const { stiffness: k, damping: c, mass: m } = PRESETS[preset] || PRESETS.settle;
  const x0 = from - to;
  const w0 = Math.sqrt(k / m);
  const zeta = c / (2 * Math.sqrt(k * m));

  if (zeta < 1) {
    // underdamped: tiny overshoot
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const a = x0;
    const b = (v0 + zeta * w0 * x0) / wd;
    return to + Math.exp(-zeta * w0 * t) * (a * Math.cos(wd * t) + b * Math.sin(wd * t));
  }

  if (zeta === 1) {
    return to + Math.exp(-w0 * t) * (x0 + (v0 + w0 * x0) * t);
  }

  // overdamped: no overshoot
  const s = Math.sqrt(zeta * zeta - 1);
  const r1 = -w0 * (zeta - s);
  const r2 = -w0 * (zeta + s);
  const a = (v0 - r2 * x0) / (r1 - r2);
  const b = x0 - a;
  return to + a * Math.exp(r1 * t) + b * Math.exp(r2 * t);
}

export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const lerp = (a, b, p) => a + (b - a) * p;
export const innerRadius = (outer, padding) => Math.max(0, outer - padding);

/**
 * Deterministic Timeline Controller for Motion-UI Scenes.
 * - Fixed 1/60s dt playback (zero Date.now(), zero rAF accumulated state).
 * - Respects prefers-reduced-motion: reduce for initial live playback.
 * - Registers window.d3Motion = { renderAt } & globalThis.d3Motion = { renderAt }.
 * - renderAt(t) stops live ticks and returns computeFrameFn(clamped).
 */
export function useMotionScene(computeFrameFn, durationSeconds = 1.6, deps = []) {
  const [t, setT] = useState(0);
  const stepRef = useRef(null);
  const computeFrameRef = useRef(computeFrameFn);

  useEffect(() => {
    computeFrameRef.current = computeFrameFn;
  }, [computeFrameFn]);

  useEffect(() => {
    const clearStep = () => {
      if (stepRef.current) {
        clearInterval(stepRef.current);
        stepRef.current = null;
      }
    };

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const controller = {
      renderAt(targetT) {
        clearStep();
        const clamped = Math.max(0, Number(targetT) || 0);
        setT(clamped);
        return computeFrameRef.current(clamped);
      },
    };

    globalThis.d3Motion = controller;
    if (typeof window !== "undefined") {
      window.d3Motion = controller;
    }

    let reducedTimer = null;
    if (reducedMotion) {
      reducedTimer = setTimeout(() => {
        setT(durationSeconds);
      }, 0);
    } else {
      const dt = 1 / 60;
      let current = 0;
      stepRef.current = setInterval(() => {
        current = Math.min(durationSeconds, current + dt);
        setT(current);
        if (current >= durationSeconds) {
          clearStep();
        }
      }, 1000 / 60);
    }

    return () => {
      clearStep();
      if (reducedTimer) {
        clearTimeout(reducedTimer);
      }
      if (globalThis.d3Motion === controller) {
        delete globalThis.d3Motion;
      }
      if (typeof window !== "undefined" && window.d3Motion === controller) {
        delete window.d3Motion;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [durationSeconds, ...deps]);

  return computeFrameFn(t);
}
