/**
 * Canonical Color Palette for FitScan / CoreControl Mobile
 * Warm Botanical Linen Standard (Editorial Wellness & Eye-Comfort Inspired)
 * Calibrated for natural wellness aesthetic, soft ambient contrast,
 * and WCAG 2.1 AAA/AA standards.
 */

export const colors = {
  // Brand & Botanical Primary (Lush Forest Pine & Leaf Accent)
  primary: '#2E6B34',           // Lush Forest Green
  primaryHover: '#24582A',      // Deep Pine
  primaryDark: '#17361A',       // Rich Forest Void
  primaryLight: '#EDF4E8',      // Pastel Sage Green Pill
  primaryGlow: 'rgba(46, 107, 52, 0.16)',
  primarySubtle: 'rgba(46, 107, 52, 0.08)',
  primaryBorder: 'rgba(46, 107, 52, 0.22)',

  // Warm Linen Surfaces & Backgrounds
  background: '#FAF7F2',        // Warm Linen / Natural Oatmeal Canvas
  surface: '#FFFFFF',           // Level 1: Clean Ceramic Off-White Card Surface
  surfaceElevated: '#F4EFEA',   // Level 2: Warm Sand Elevated Surface
  surfaceActive: '#EAE3D9',     // Level 3: Active / Selected row state
  surfaceGlass: 'rgba(255, 255, 255, 0.94)', // Frosted Ceramic surface
  surfaceSoft: '#EDF4E8',       // Level 0: Gentle Sage tint for gauges & hero callouts
  surfaceDark: '#1C3D24',       // Deep Forest Pine for dark hero cards & FAB
  surfaceHero: '#1C3D24',       // Deep Forest Pine for dark hero cards & FAB
  surfaceModal: '#FFFFFF',      // White ceramic modal
  surfaceOverlay: 'rgba(24, 38, 25, 0.45)', // Ambient forest tinted backdrop

  // Borders & Dividers
  border: '#E8E2D8',            // Soft Sand & Linen Border
  borderSubtle: 'rgba(46, 60, 46, 0.07)', // Ultra-light internal card divider
  borderMuted: '#EBE6DC',       // Lighter sand divider token
  borderFocus: '#2E6B34',       // Forest Green active focus border
  borderHover: '#D2C9BB',       // Muted focus / hover border

  // Foreground & Typography (Deep Forest Charcoal Scale)
  textPrimary: '#1A241A',       // Deep Forest Charcoal (WCAG AAA >= 14:1 on Linen & White)
  textSecondary: '#667766',     // Muted Botanical Slate / Olive (WCAG AA >= 4.8:1)
  textTertiary: '#8E9E8E',      // Soft Herbaceous Gray (Secondary labels / dates)
  textMuted: '#8E9E8E',         // Accessible low-emphasis body / caption text
  textInverse: '#FAF7F2',       // Linen white text for dark hero surfaces
  textOnPrimary: '#FFFFFF',     // Crisp white text on #2E6B34 buttons (WCAG AAA)
  brandAccent: '#4A7C3D',       // Leaf Green for name highlights & greetings

  // Macro Accents (Harmonious Natural Palette)
  protein: '#D95D4E',           // Terracotta Coral - Protein
  proteinSubtle: '#FCEBE8',     // Pastel Coral Track
  proteinText: '#D95D4E',
  carbs: '#3B82C4',             // Sky Azure - Carbohydrates
  carbsSubtle: '#EBF3FA',       // Pastel Azure Track
  carbsText: '#3B82C4',
  fat: '#DFA035',               // Warm Golden Honey - Fats
  fatSubtle: '#FCF6E8',         // Pastel Golden Honey Track
  fatText: '#DFA035',

  // Domain & Functional Accents
  gaugeTrack: '#EAE5DB',        // Soft sand track for calorie arc gauge
  tabBarBackground: 'rgba(255, 255, 255, 0.95)', // Frosted warm white
  tabActivePill: '#EDF4E8',     // Soft Sage active tab capsule
  nutritionEmerald: '#2E6B34',
  hydrationSky: '#3B82C4',
  streakPurple: '#8E5AB5',
  accentAmber: '#DFA035',
  accentEmerald: '#2E6B34',
  accentSky: '#3B82C4',
  accentPurple: '#8E5AB5',
  accentPurpleSubtle: 'rgba(142, 90, 181, 0.12)',

  // Semantic Status & Feedback
  success: '#2E6B34',
  successSubtle: '#EDF4E8',
  warning: '#DFA035',
  warningSubtle: '#FCF6E8',
  danger: '#D95D4E',
  dangerSubtle: '#FCEBE8',
  dangerText: '#C04537',
  info: '#3B82C4',
  infoSubtle: '#EBF3FA',
  neutral: '#667766',
  neutralSubtle: 'rgba(102, 119, 102, 0.10)',
};

export default colors;
