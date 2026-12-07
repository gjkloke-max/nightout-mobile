import { useEffect, useRef } from 'react'
import { Animated } from 'react-native'
import { durations, easings } from '../../theme/motion'
import { useReducedMotion } from '../../hooks/useReducedMotion'

/**
 * Content that arrives instead of popping in: a short fade with a few points of upward travel.
 * Used when loaded content replaces a loading state. `delay` staggers neighbouring items; keep it
 * small (a list should feel like one thing arriving, not a parade).
 */
export default function FadeInView({ children, style, delay = 0, rise = 6, duration = durations.base, ...rest }) {
  const shown = useRef(new Animated.Value(0)).current
  const reduced = useReducedMotion()

  useEffect(() => {
    const anim = Animated.timing(shown, {
      toValue: 1,
      duration: reduced ? durations.fast : duration,
      delay: reduced ? 0 : delay,
      easing: easings.out,
      useNativeDriver: true,
    })
    anim.start()
    return () => anim.stop()
    // Runs once, when the content first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const translateY = reduced ? 0 : shown.interpolate({ inputRange: [0, 1], outputRange: [rise, 0] })
  return (
    <Animated.View {...rest} style={[style, { opacity: shown, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  )
}
