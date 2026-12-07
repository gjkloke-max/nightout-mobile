import { View, Text, StyleSheet } from 'react-native'
import { colors, fontSizes, fontFamilies, spacing } from '../../theme'

/**
 * What people say about the venue, as a row of short tags. Its heading is drawn the same way as the
 * other parts of the venue page (see VenueReviewList): Inter capitals and a rule to the right edge.
 */

export default function VenueCrowdSentimentSection({ crowdSentimentTags = [] }) {
  const themes = Array.isArray(crowdSentimentTags)
    ? crowdSentimentTags.filter((t) => t && typeof t === 'string')
    : []

  if (!themes.length) return null

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        <Text style={styles.title} accessibilityRole="header">
          Crowd Sentiment
        </Text>
        <View style={styles.titleRule} />
      </View>
      <View style={styles.chips}>
        {themes.map((theme, i) => (
          <View key={i} style={styles.chip}>
            <Text style={styles.chipText}>{theme.toUpperCase()}</Text>
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xl },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg, gap: 6 },
  title: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.25,
    color: colors.textPrimary,
    textTransform: 'uppercase',
  },
  titleRule: { flex: 1, height: 1, backgroundColor: colors.borderLight },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  // Square tags with a thin edge: labels, not buttons.
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderInput,
    backgroundColor: colors.backgroundElevated,
  },
  chipText: {
    fontSize: fontSizes.meta,
    lineHeight: 16,
    fontFamily: fontFamilies.interMedium,
    letterSpacing: 1.1,
    color: colors.textPrimary,
  },
})
