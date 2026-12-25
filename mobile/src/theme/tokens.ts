// tokens.ts — React Native
// Change accent once. Everything else stays neutral.

export const colors = {
  bg: "#0A0A0A",
  surface: "#141414",
  raised: "#1C1C1C",
  raised2: "#242424",
  border: "rgba(255,255,255,0.08)",
  text: "#F5F5F5",
  text2: "#A3A3A3",
  text3: "#737373",

  accent: "#D9FF3D",
  accentText: "#0A0A0A",
} as const;

export const radii = {
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 28,
} as const;

// Concentric helpers — never guess inner radius
// inner = outer - padding
export const innerRadius = (outer: number, padding: number) => outer - padding;

// Example: card outer 24, padding 8 => 16
export const card = {
  outer: radii.xl,
  padding: 8,
  inner: innerRadius(radii.xl, 8), // 16
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const font = {
  // Use tabular numbers for prices / timers
  // In RN, set fontVariant: ['tabular-nums'] on Text styles
  tabular: { fontVariant: ["tabular-nums"] as ["tabular-nums"] },
};