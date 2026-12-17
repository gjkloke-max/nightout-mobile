/**
 * The neighborhoods a person can choose as home, and finding the neighborhood an address is in.
 *
 * The list is the names people use (Wicker Park, River North, Boystown): the city's
 * `micro_neighborhoods`, which between them cover all of Chicago. Each comes with the point a home
 * there is given and the community area that point is in, because the profile keeps a home point
 * and its community area: every "near home" rule in search and the Concierge works from those.
 *
 * Both calls need the functions in the web repo's migrations/home_micro_neighborhoods.sql.
 */
import { supabase } from '../lib/supabase'

const num = (value) => {
  const n = typeof value === 'number' ? value : parseFloat(value)
  return Number.isFinite(n) ? n : null
}

/** "NEAR NORTH SIDE" → "Near North Side", "MCKINLEY PARK" → "McKinley Park", "O'HARE" → "O'Hare". */
export function displayNeighborhoodName(name) {
  if (typeof name !== 'string') return ''
  return name
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) =>
      word
        // The first letter, and a letter straight after an apostrophe or hyphen.
        .replace(/(^|['’-])([a-z])/g, (_, lead, letter) => lead + letter.toUpperCase())
        .replace(/^Mc([a-z])/, (_, letter) => `Mc${letter.toUpperCase()}`),
    )
    .join(' ')
}

function toOption(row) {
  const name = String(row.name || '').trim()
  return {
    id: row.micro_neighborhood_id,
    name,
    lat: num(row.lat),
    lng: num(row.lng),
    areaId: row.neighborhood_id ?? null,
    areaName: row.neighborhood_name ?? null,
    nameText: name.toLowerCase(),
    // The city's file gives some neighborhoods a second name (Douglas: Bronzeville). It is searched
    // as well, never shown.
    otherText: String(row.other_names || '').toLowerCase(),
  }
}

/** Every neighborhood a home can be in, by name. */
export async function listHomeNeighborhoods() {
  const { data, error } = await supabase.rpc('list_home_micro_neighborhoods')
  if (error) throw error
  return (data || []).map(toOption).filter((o) => o.name && o.lat != null && o.lng != null)
}

/**
 * The neighborhoods matching what has been typed. Those whose own name matches come first; a
 * neighborhood found only by its second name follows.
 */
export function filterHomeNeighborhoods(options, query) {
  const words = String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return options
  const byName = options.filter((o) => words.every((w) => o.nameText.includes(w)))
  const byOther = options.filter((o) => !byName.includes(o) && words.every((w) => o.otherText.includes(w)))
  return [...byName, ...byOther]
}

/**
 * The neighborhood and community area a point is in.
 * @returns {Promise<{ microName: string|null, areaId: number|null, areaName: string|null }|null>}
 *   null when the point is outside the city. Throws when the lookup itself fails.
 */
export async function resolveHomeFromPoint(lat, lng) {
  const { data, error } = await supabase.rpc('resolve_home_from_coordinates', { p_lat: lat, p_lng: lng })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row) return null
  return {
    microName: row.micro_name ? String(row.micro_name) : null,
    areaId: row.neighborhood_id ?? null,
    areaName: row.neighborhood_name ? String(row.neighborhood_name) : null,
  }
}
