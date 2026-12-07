import { StyleSheet, Text, View } from 'react-native'
import { colors, fontFamilies } from '../../theme'

/**
 * The Brio rating: a burgundy block with the score in Fraunces. One component so that the badge is
 * the same shape, weight and colour on every card, row and review in the app.
 *
 * `value` is the text to show, already formatted ("9.1", or "—" for a venue with no rating yet).
 */
export default function RatingBadge({ value, size = 'md', style }) {
  const text = value == null || value === '' ? '—' : String(value)
  const dims = SIZES[size] || SIZES.md
  const hasScore = text !== '—'
  return (
    <View
      style={[styles.badge, dims.box, hasScore ? null : styles.badgeEmpty, style]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={hasScore ? `Rated ${text} out of 10` : 'No rating yet'}
    >
      <Text style={[styles.text, dims.text, hasScore ? null : styles.textEmpty]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {text}
      </Text>
    </View>
  )
}

const SIZES = {
  sm: { box: { minWidth: 34, height: 22, paddingHorizontal: 5 }, text: { fontSize: 12, lineHeight: 16 } },
  md: { box: { minWidth: 40, height: 26, paddingHorizontal: 6 }, text: { fontSize: 14, lineHeight: 18 } },
  lg: { box: { minWidth: 52, height: 34, paddingHorizontal: 8 }, text: { fontSize: 18, lineHeight: 22 } },
}

const styles = StyleSheet.create({
  badge: {
    backgroundColor: colors.browseAccent,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  // No rating yet: the same block, in outline, so it does not shout a dash.
  badgeEmpty: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: colors.borderInput,
  },
  textEmpty: { color: colors.textMuted },
  text: {
    fontFamily: fontFamilies.frauncesSemiBold,
    color: colors.textOnDark,
    letterSpacing: 0.1,
    textAlign: 'center',
    includeFontPadding: false,
  },
})
