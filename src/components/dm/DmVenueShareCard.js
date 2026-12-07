import { StyleSheet } from 'react-native'
import { colors, spacing } from '../../theme'
import VenueRow from '../ui/VenueRow'

function formatRating(rating10) {
  if (rating10 == null || Number.isNaN(Number(rating10))) return null
  return Number(rating10).toFixed(1)
}

/**
 * A venue shared in a message: the app's venue row, compact, on a plain bordered panel. The same
 * card is shown in the thread and in the sheet where the share is written.
 *
 * @param {object} props
 * @param {object} props.snapshot
 * @param {'sheet' | 'thread'} [props.variant] Where it is shown. Both places draw the same card;
 *        the caller sizes it with `style`.
 * @param {() => void} [props.onPress]
 */
export default function DmVenueShareCard({ snapshot, onPress, style }) {
  if (!snapshot?.venueId) return null
  const rating = formatRating(snapshot.rating10)
  const tags = Array.isArray(snapshot.tags) ? snapshot.tags.filter(Boolean).slice(0, 2) : []

  return (
    <VenueRow
      size="compact"
      divider={false}
      name={snapshot.name || 'Venue'}
      photoUrl={snapshot.photoUrl}
      rating={rating}
      neighborhood={snapshot.neighborhood}
      tags={tags.map((t) => String(t))}
      onPress={onPress}
      accessibilityHint={onPress ? `Open ${snapshot.name || 'venue'}` : undefined}
      style={[styles.card, style]}
    />
  )
}

const styles = StyleSheet.create({
  card: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.backgroundElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
  },
})
