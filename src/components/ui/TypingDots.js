import { useEffect, useRef } from 'react'
import { Animated, StyleSheet, View } from 'react-native'
import { colors } from '../../theme'
import { easings } from '../../theme/motion'
import { useReducedMotion } from '../../hooks/useReducedMotion'

const DOTS = [0, 1, 2]

/**
 * "Someone is writing": three dots that rise and fade in turn. Shown while the concierge is
 * working on an answer. With Reduce Motion on, the dots sit still.
 */
export default function TypingDots({ color = colors.textSecondary, style }) {
  const reduced = useReducedMotion()
  const values = useRef(DOTS.map(() => new Animated.Value(0))).current

  useEffect(() => {
    if (reduced) return undefined
    const loop = Animated.loop(
      Animated.stagger(
        140,
        values.map((v) =>
          Animated.sequence([
            Animated.timing(v, { toValue: 1, duration: 280, easing: easings.out, useNativeDriver: true }),
            Animated.timing(v, { toValue: 0, duration: 380, easing: easings.inOut, useNativeDriver: true }),
            Animated.delay(240),
          ]),
        ),
      ),
    )
    loop.start()
    return () => loop.stop()
  }, [reduced, values])

  return (
    <View style={[styles.row, style]} accessibilityRole="progressbar" accessibilityLabel="Concierge is writing">
      {values.map((v, i) => (
        <Animated.View
          key={DOTS[i]}
          style={[
            styles.dot,
            { backgroundColor: color },
            reduced
              ? { opacity: 0.6 }
              : {
                  opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }),
                  transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }],
                },
          ]}
        />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 22 },
  dot: { width: 6, height: 6, borderRadius: 3 },
})
