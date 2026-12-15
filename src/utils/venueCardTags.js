/**
 * The two or three short tags on a venue's card ("Oaxacan · Tacos · Hidden Gem").
 *
 * They are worked out from the venue's tag tables by scripts/venue-card-tags in the web repo and
 * kept in `venue.card_tags`, so every card shows the same ones. Search does not read them.
 */

export const VENUE_CARD_TAGS_LIMIT = 3

/** The stored tags of a venue: text only, no repeats, at most three. Empty when it has none. */
export function storedCardTags(venue) {
  const stored = Array.isArray(venue?.card_tags) ? venue.card_tags : []
  const seen = new Set()
  const tags = []
  for (const tag of stored) {
    const label = typeof tag === 'string' ? tag.trim() : ''
    const key = label.toLowerCase()
    if (!label || seen.has(key)) continue
    seen.add(key)
    tags.push(label)
    if (tags.length === VENUE_CARD_TAGS_LIMIT) break
  }
  return tags
}

let columnMissing = false

function isMissingCardTagsColumn(error) {
  return !!error && String(error.code) === '42703' && /card_tags/.test(String(error.message || ''))
}

/**
 * Runs a venue query that asks for the card tags. `run` is given the text to add to its list of
 * venue columns (", card_tags") and returns the query. A database that does not have the column
 * yet (migrations/venue_card_tags.sql adds it) answers "column does not exist": the query is then
 * run again without it, and the column is left out for the rest of the session.
 */
export async function withCardTags(run) {
  if (!columnMissing) {
    const result = await run(', card_tags')
    if (!isMissingCardTagsColumn(result?.error)) return result
    columnMissing = true
  }
  return run('')
}

/** For tests. */
export function resetCardTagsColumnCheck() {
  columnMissing = false
}
