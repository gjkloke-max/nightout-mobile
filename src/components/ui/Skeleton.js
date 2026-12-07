import { useEffect, useRef } from 'react'
import { Animated, StyleSheet, View } from 'react-native'
import { colors, spacing } from '../../theme'
import { easings } from '../../theme/motion'
import { useReducedMotion } from '../../hooks/useReducedMotion'

/**
 * A placeholder block that breathes while content loads. One shared pulse drives every block on
 * screen so they move together.
 */
const pulse = new Animated.Value(0)
let running = 0
let loop = null

function usePulse(enabled) {
  useEffect(() => {
    if (!enabled) return undefined
    running += 1
    if (running === 1) {
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 800, easing: easings.inOut, useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 0, duration: 800, easing: easings.inOut, useNativeDriver: true }),
        ]),
      )
      loop.start()
    }
    return () => {
      running -= 1
      if (running === 0 && loop) {
        loop.stop()
        loop = null
        pulse.setValue(0)
      }
    }
  }, [enabled])
}

export function SkeletonBlock({ style }) {
  const reduced = useReducedMotion()
  usePulse(!reduced)
  const opacity = reduced ? 0.7 : pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.45] })
  return <Animated.View style={[styles.block, style, { opacity }]} />
}

/** A venue row while a list loads: the same shape as VenueRow, so nothing jumps when it arrives. */
export function VenueRowSkeleton({ imageWidth = 104, imageHeight = 124 }) {
  return (
    <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SkeletonBlock style={{ width: imageWidth, height: imageHeight }} />
      <View style={styles.rowBody}>
        <SkeletonBlock style={styles.lineTitle} />
        <SkeletonBlock style={styles.lineMeta} />
        <SkeletonBlock style={styles.lineTags} />
      </View>
    </View>
  )
}

/** Several venue rows, for a list that has not arrived yet. */
export function VenueListSkeleton({ count = 5, imageWidth, imageHeight, style }) {
  const reduced = useReducedMotion()
  const appear = useRef(new Animated.Value(0)).current
  useEffect(() => {
    // Held back a moment: a list that arrives quickly never shows its placeholder at all.
    const anim = Animated.timing(appear, { toValue: 1, duration: reduced ? 0 : 200, delay: 120, useNativeDriver: true })
    anim.start()
    return () => anim.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <Animated.View style={[style, { opacity: appear }]} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: count }, (_, i) => (
        <VenueRowSkeleton key={i} imageWidth={imageWidth} imageHeight={imageHeight} />
      ))}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  block: { backgroundColor: colors.border, borderRadius: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.base,
    paddingVertical: spacing.md + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  rowBody: { flex: 1, gap: 10 },
  lineTitle: { height: 20, width: '70%' },
  lineMeta: { height: 9, width: '34%' },
  lineTags: { height: 12, width: '52%' },
})
