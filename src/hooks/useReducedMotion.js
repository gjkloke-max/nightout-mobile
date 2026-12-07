import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

/**
 * Whether the person has asked the system for less motion. Movement is then replaced by an
 * immediate change or a plain fade.
 */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    let alive = true
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        if (alive) setReduced(Boolean(on))
      })
      .catch(() => {})
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => setReduced(Boolean(on)))
    return () => {
      alive = false
      sub?.remove?.()
    }
  }, [])
  return reduced
}
