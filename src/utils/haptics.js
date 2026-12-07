/**
 * Haptic feedback, used sparingly: a tap the finger should feel, not a buzz for every touch.
 *
 * - selection(): moving between choices (tabs, segmented controls, chips, toggles)
 * - tap(): a control that does something now (send, open a sheet, floating button)
 * - success(): something was saved or completed (favourite, added to a list, review posted)
 * - warning(): a destructive confirmation or a refusal
 *
 * Every call is safe to make anywhere: a device without a haptic engine, or a platform that does
 * not support a given kind, does nothing.
 */
import { Platform } from 'react-native'
import * as Haptics from 'expo-haptics'

const quiet = (run) => {
  try {
    const result = run()
    if (result && typeof result.catch === 'function') result.catch(() => {})
  } catch {
    // No haptic engine: nothing to do.
  }
}

export function selection() {
  quiet(() => Haptics.selectionAsync())
}

export function tap() {
  quiet(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light))
}

export function success() {
  // Android's notification pattern is long and coarse on many phones; a light impact reads better.
  if (Platform.OS === 'android') return tap()
  quiet(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
}

export function warning() {
  if (Platform.OS === 'android') return tap()
  quiet(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning))
}

export const haptics = { selection, tap, success, warning }
