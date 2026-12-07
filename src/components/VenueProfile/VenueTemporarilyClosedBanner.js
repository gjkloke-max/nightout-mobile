import { View, Text, StyleSheet } from 'react-native'
import { AlertCircle } from 'lucide-react-native'
import { colors, fontFamilies, fontSizes, spacing } from '../../theme'

/** A plain burgundy band across the page, under the photograph: the venue is shut for now. */

export default function VenueTemporarilyClosedBanner() {
  return (
    <View style={styles.banner} accessibilityRole="text" accessibilityLabel="Temporarily closed">
      <AlertCircle size={20} color={colors.textOnDark} strokeWidth={1.75} />
      <View style={styles.textCol}>
        <Text style={styles.kicker}>TEMPORARILY CLOSED</Text>
        <Text style={styles.sub}>This venue is currently closed. Check back soon for updates.</Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 66,
    paddingVertical: spacing.base,
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.browseAccent,
  },
  textCol: { flex: 1, gap: 2 },
  kicker: {
    fontSize: fontSizes.xs,
    lineHeight: 16,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    color: colors.textOnDark,
  },
  sub: {
    fontSize: 13,
    fontFamily: fontFamilies.inter,
    lineHeight: 18,
    color: 'rgba(255,255,255,0.92)',
  },
})
