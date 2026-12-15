/**
 * How close the chosen preferences are to opening For You: five short bars that fill, and a line
 * saying what is left. Shown where preferences are picked, and on the locked For You tab.
 */
import { useEffect, useRef } from 'react'
import { Animated, StyleSheet, Text, View } from 'react-native'
import { Check } from 'lucide-react-native'
import { colors, durations, easings, fontFamilies, fontSizes, spacing } from '../../theme'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { forYouUnlock, forYouUnlockLine } from '../../utils/forYouUnlock'

function Bar({ filled }) {
  const reduced = useReducedMotion()
  const fill = useRef(new Animated.Value(filled ? 1 : 0)).current
  useEffect(() => {
    Animated.timing(fill, {
      toValue: filled ? 1 : 0,
      duration: reduced ? 0 : durations.base,
      easing: easings.out,
      useNativeDriver: true,
    }).start()
  }, [filled, fill, reduced])
  return (
    <View style={styles.bar}>
      <Animated.View style={[styles.barFill, { opacity: fill }]} />
    </View>
  )
}

export default function ForYouMeter({ count, style, align = 'left' }) {
  const { chosen, unlocked, needed } = forYouUnlock(count)
  const line = forYouUnlockLine(count)
  return (
    <View
      style={style}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={line}
      accessibilityValue={{ min: 0, max: needed, now: Math.min(chosen, needed) }}
    >
      <View style={styles.bars}>
        {Array.from({ length: needed }, (_, i) => (
          <Bar key={i} filled={i < chosen} />
        ))}
      </View>
      <View style={[styles.lineRow, align === 'center' && styles.lineRowCentered]}>
        {unlocked ? <Check size={14} color={colors.browseAccent} strokeWidth={2.5} /> : null}
        <Text style={[styles.line, unlocked && styles.lineDone]}>{line}</Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 4, backgroundColor: colors.border, overflow: 'hidden' },
  barFill: { ...StyleSheet.absoluteFill, backgroundColor: colors.browseAccent },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.sm },
  lineRowCentered: { justifyContent: 'center' },
  line: {
    fontSize: fontSizes.xs,
    lineHeight: 18,
    fontFamily: fontFamilies.interMedium,
    color: colors.textSecondary,
  },
  lineDone: { color: colors.browseAccent, fontFamily: fontFamilies.interSemiBold },
})
