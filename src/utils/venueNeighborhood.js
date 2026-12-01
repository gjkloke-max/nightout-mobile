/**
 * The neighborhood shown for a venue.
 *
 * A venue has two. `venue.neighborhood_name` is the city's official community area ("NEAR NORTH
 * SIDE", "WEST TOWN"). Its micro neighborhood is the name people actually use (River North, Wicker
 * Park); those live in `venue_micro_neighborhoods`, one row per venue marked primary. Everywhere a
 * venue's neighborhood is shown we show the micro neighborhood, and fall back to the community area
 * for a venue that has none.
 *
 * The web app has the same file (src/utils/venueNeighborhood.js); keep the two in step.
 */

/** Add to a `venue` select so each venue comes back with its micro neighborhoods. */
export const VENUE_MICRO_NEIGHBORHOOD_SELECT = 'venue_micro_neighborhoods(is_primary, micro_neighborhoods(name))'

function cleanName(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/**
 * A venue's primary micro neighborhood, or null. Reads either shape a venue arrives in: a plain
 * `micro_neighborhood_name` (search results, rows we build ourselves) or the embedded
 * `venue_micro_neighborhoods` rows from VENUE_MICRO_NEIGHBORHOOD_SELECT.
 */
export function venueMicroNeighborhoodName(venue) {
  const direct = cleanName(venue?.micro_neighborhood_name)
  if (direct) return direct
  const rows = venue?.venue_micro_neighborhoods
  if (!Array.isArray(rows) || rows.length === 0) return null
  const named = rows
    .map((row) => {
      const micro = Array.isArray(row?.micro_neighborhoods) ? row.micro_neighborhoods[0] : row?.micro_neighborhoods
      return { primary: row?.is_primary === true, name: cleanName(micro?.name) }
    })
    .filter((row) => row.name)
  if (named.length === 0) return null
  // The primary one; with none marked, the first by name so the answer does not depend on row order.
  named.sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name))
  return named[0].name
}

/** The neighborhood to show: the micro neighborhood, else the community area, else ''. */
export function venueNeighborhoodLabel(venue) {
  return venueMicroNeighborhoodName(venue) || cleanName(venue?.neighborhood_name) || ''
}
