/**
 * Auth / onboarding — values from Figma "April Design Pages" (cream canvas, light surfaces).
 */
import { colors } from './colors'

export const authColors = {
  canvas: '#F7F5F2',
  surface: '#FFFFFF',
  textPrimary: '#2C2C2C',
  textSecondary: '#6B6B6B',
  textMuted: '#9B9B9B',
  border: '#E0E0E0',
  /** Outline of a white button on the cream canvas (Google) */
  borderStrong: '#D5D2CC',
  /** Thin rules drawn straight on the cream canvas */
  hairline: '#DDD9D2',
  /** The app's one accent: the same burgundy as everywhere else */
  accent: colors.browseAccent,
  appleButton: '#2C2C2C',
  onAccent: '#FFFFFF',
  onApple: '#FFFFFF',
  /** Typed input text (not placeholder) */
  inputText: '#2C2C2C',
  placeholder: '#9B9B9B',
  error: '#B91C1C',
}

export const authFonts = {
  fraunces: 'Fraunces_400Regular',
  frauncesSemiBold: 'Fraunces_600SemiBold',
  frauncesItalic: 'Fraunces_400Regular_Italic',
  inter: 'Inter_400Regular',
  interMedium: 'Inter_500Medium',
  interSemi: 'Inter_600SemiBold',
}

export const authSpacing = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
}

export const authRadii = {
  input: 0,
  button: 0,
}
