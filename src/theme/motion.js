/**
 * Motion: one set of timings and curves for the whole app, so that every press, sheet and
 * appearing list moves the same way. Built on React Native's own Animated (native driver).
 *
 * Short and quiet by design: nothing here should be noticed as "an animation".
 */
import { Easing } from 'react-native'

export const durations = {
  /** Press feedback, selection changes */
  instant: 90,
  fast: 160,
  /** Content appearing, cross-fades */
  base: 220,
  /** Sheets and drawers coming in */
  sheetIn: 320,
  /** Sheets and drawers leaving: a little quicker than they arrived */
  sheetOut: 240,
}

export const easings = {
  /** Things arriving: quick start, soft landing */
  out: Easing.out(Easing.cubic),
  /** Things leaving */
  in: Easing.in(Easing.cubic),
  inOut: Easing.inOut(Easing.cubic),
  /** iOS sheet curve (close to UIKit's default spring settle) */
  sheet: Easing.bezier(0.32, 0.72, 0, 1),
}

/** Springs for Animated.spring (native driver). */
export const springs = {
  /** A control settling back after a press */
  press: { speed: 40, bounciness: 4 },
  /** A small confirming pop: a saved heart, a selected chip */
  pop: { speed: 28, bounciness: 10 },
  /** Larger surfaces moving into place */
  settle: { speed: 18, bounciness: 2 },
}

/** How far a pressed control shrinks. Larger surfaces move less. */
export const pressScale = {
  control: 0.96,
  card: 0.985,
  icon: 0.9,
}
