// Pure spring: value is a function of t only. No state, no clock, no Date.now()
// renderAt(0.5) must return the exact same frame every time.

export const PRESETS = {
  follow: { stiffness: 400, damping: 40, mass: 1 },
  settle: { stiffness: 170, damping: 26, mass: 1 },
  soft: { stiffness: 90, damping: 24, mass: 1 },
} as const;

export type Preset = keyof typeof PRESETS;

// Analytic damped harmonic oscillator
// from -> to, with optional initial velocity v0
export function spring(
  t: number,
  preset: Preset,
  from = 0,
  to = 1,
  v0 = 0
): number {
  if (t <= 0) return from;

  const { stiffness: k, damping: c, mass: m } = PRESETS[preset];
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

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;