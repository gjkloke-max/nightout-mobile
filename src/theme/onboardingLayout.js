/**
 * Shared onboarding chrome: back row, title block, scroll content insets.
 * Keeps Get Started / About You / Preferences headers aligned.
 *
 * Also the one set of form pieces (label, field, messages, primary button) that Sign In, Reset
 * Password and the onboarding steps all draw from, so they read as one flow.
 */
import { StyleSheet } from 'react-native'
import { authColors, authFonts, authSpacing } from './authTheme'

export const ONBOARDING_MAX_WIDTH = 520

/** Height of every primary button from the landing screen to the last onboarding step. */
export const AUTH_BUTTON_HEIGHT = 54

/** Base content style for onboarding ScrollViews (merge with extra padding e.g. keyboard). */
export function onboardingScrollContentBase(insets, extraBottom = 0) {
  return {
    paddingHorizontal: authSpacing.lg,
    // Stack header covers status bar; keep only the gap under the bar (same visual rhythm as pre-header insets+md).
    paddingTop: authSpacing.md,
    paddingBottom: insets.bottom + authSpacing.xl + extraBottom,
    maxWidth: ONBOARDING_MAX_WIDTH,
    width: '100%',
    alignSelf: 'center',
  }
}

export const onboardingHeaderStyles = StyleSheet.create({
  title: {
    fontFamily: authFonts.fraunces,
    fontSize: 40,
    lineHeight: 46,
    color: authColors.textPrimary,
    marginBottom: authSpacing.sm,
  },
  sub: {
    fontFamily: authFonts.inter,
    fontSize: 16,
    lineHeight: 22,
    color: authColors.textSecondary,
    marginBottom: authSpacing.xl,
  },
})

export const authFormStyles = StyleSheet.create({
  /** Field label: small Inter capitals, as labels are everywhere else in the app. */
  label: {
    fontFamily: authFonts.interSemi,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: authColors.textSecondary,
    marginBottom: 8,
  },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: authColors.border,
    paddingHorizontal: authSpacing.md,
    paddingVertical: 14,
    fontSize: 16,
    fontFamily: authFonts.inter,
    color: authColors.inputText,
    marginBottom: authSpacing.md,
    backgroundColor: authColors.surface,
  },
  /** The field being typed in: the outline darkens, nothing else moves. */
  inputFocused: { borderColor: authColors.textPrimary },
  inputError: { borderColor: authColors.error },
  /** A message about one field, directly under it. */
  fieldError: {
    fontFamily: authFonts.inter,
    fontSize: 13,
    lineHeight: 18,
    color: authColors.error,
    marginTop: -authSpacing.xs,
    marginBottom: authSpacing.md,
  },
  /** Space under a form-level message (ErrorNotice or the note below). */
  notice: { marginBottom: authSpacing.lg },
  /** A neutral confirmation, drawn like ErrorNotice without the red. */
  note: {
    paddingVertical: 12,
    paddingHorizontal: authSpacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: authColors.borderStrong,
    backgroundColor: authColors.surface,
    marginBottom: authSpacing.lg,
  },
  noteText: {
    fontFamily: authFonts.inter,
    fontSize: 14,
    lineHeight: 20,
    color: authColors.textPrimary,
  },
  primaryBtn: {
    height: AUTH_BUTTON_HEIGHT,
    width: '100%',
    paddingHorizontal: authSpacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: authColors.accent,
  },
  /** Wraps a primary button that cannot be used yet (PressableScale owns the button's own opacity). */
  primaryBtnOff: { opacity: 0.45 },
  primaryBtnInner: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontFamily: authFonts.interSemi,
    fontSize: 16,
    lineHeight: 22,
    color: authColors.onAccent,
  },
  /** The arrow on a "Continue" button: at the right edge, with the word staying centred. */
  primaryBtnChevron: { position: 'absolute', right: 0 },
  /** A text link that is a full touch target ("Forgot password?", "Skip for now"). */
  link: {
    minHeight: 44,
    justifyContent: 'center',
  },
  linkText: {
    fontFamily: authFonts.interMedium,
    fontSize: 14,
    lineHeight: 20,
    color: authColors.textSecondary,
  },
  linkAccent: {
    fontFamily: authFonts.interSemi,
    color: authColors.accent,
  },
})
