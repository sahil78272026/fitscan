import { Platform } from 'react-native';

/**
 * Cross-Platform Elevation & Shadow System for FitScan Mobile
 * Warm Botanical Linen Standard (Soft Ambient Diffusion)
 * Uses Platform.select to provide subtle organic shadow properties (shadowColor: '#1A241A', low opacity)
 * and Android native elevation with visual parity.
 */

export const shadows = {
  none: {},
  sm: Platform.select({
    ios: {
      shadowColor: '#1A241A',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 3.0,
    },
    android: { elevation: 1 },
    default: { elevation: 1 },
  }),
  md: Platform.select({
    ios: {
      shadowColor: '#1A241A',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.07,
      shadowRadius: 8.0,
    },
    android: { elevation: 2 },
    default: { elevation: 2 },
  }),
  lg: Platform.select({
    ios: {
      shadowColor: '#1A241A',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.10,
      shadowRadius: 16.0,
    },
    android: { elevation: 4 },
    default: { elevation: 4 },
  }),
  primaryGlow: Platform.select({
    ios: {
      shadowColor: '#2E6B34',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.20,
      shadowRadius: 8.0,
    },
    android: { elevation: 3 },
    default: { elevation: 3 },
  }),
  emeraldGlow: Platform.select({
    ios: {
      shadowColor: '#2E6B34',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.20,
      shadowRadius: 8.0,
    },
    android: { elevation: 3 },
    default: { elevation: 3 },
  }),
  iceBlueGlow: Platform.select({
    ios: {
      shadowColor: '#3B82C4',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.20,
      shadowRadius: 8.0,
    },
    android: { elevation: 3 },
    default: { elevation: 3 },
  }),
  purpleGlow: Platform.select({
    ios: {
      shadowColor: '#8E5AB5',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.20,
      shadowRadius: 8.0,
    },
    android: { elevation: 3 },
    default: { elevation: 3 },
  }),
  floatingBar: Platform.select({
    ios: {
      shadowColor: '#1A241A',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.08,
      shadowRadius: 16.0,
    },
    android: { elevation: 6 },
    default: { elevation: 6 },
  }),
};

export default shadows;
