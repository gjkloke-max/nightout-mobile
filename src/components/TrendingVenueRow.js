import VenueRow from './ui/VenueRow'
import { deriveBrowseTagPair } from '../utils/browseVenueTags'
import { venueNeighborhoodLabel } from '../utils/venueNeighborhood'

function formatRating10(venue) {
  const r = venue?.rating10
  if (r == null || Number.isNaN(Number(r))) return '—'
  return Number(r).toFixed(1)
}

/**
 * A saved place on the profile: the same row as the Browse lists (photo, name, rating,
 * neighbourhood, two tags), drawn by the shared VenueRow.
 */
export default function TrendingVenueRow({ venue, onPress }) {
  const { primary: tagPrimary, secondary: tagSecondary } = deriveBrowseTagPair(venue || {})
  return (
    <VenueRow
      name={venue?.name}
      photoUrl={venue?.primary_photo_url}
      rating={formatRating10(venue)}
      neighborhood={venueNeighborhoodLabel(venue)}
      tags={[tagPrimary, tagSecondary]}
      size="standard"
      onPress={onPress}
    />
  )
}
