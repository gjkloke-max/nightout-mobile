/**
 * The neighborhoods a person can choose as home.
 *
 * Home is one of the city's community areas (`neighborhoods`), the same thing every location rule
 * in search and the Concierge already works from. Their official names are not always the ones
 * people use (Wicker Park is in West Town, River North in the Near North Side), so each option also
 * carries the familiar names inside it, to show under it and to search by.
 */
import { supabase } from '../lib/supabase'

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
  const includes = Array.isArray(row?.includes) ? row.includes.filter((n) => typeof n === 'string' && n.trim()) : []
  return {
    id: row.neighborhood_id,
    /** The stored name, exactly as the database has it. */
    name: row.name,
    label: displayNeighborhoodName(row.name),
    includes,
    searchText: [row.name, ...includes].join(' ').toLowerCase(),
  }
}

/**
 * Every home option, by name. With the `list_home_neighborhoods` function in the database each one
 * comes with the familiar names inside it; without it the plain list still works.
 */
export async function listHomeNeighborhoods() {
  const rich = await supabase.rpc('list_home_neighborhoods')
  if (!rich.error && Array.isArray(rich.data) && rich.data.length > 0) {
    return rich.data.map(toOption)
  }
  const plain = await supabase.from('neighborhoods').select('neighborhood_id, name').order('name', { ascending: true })
  if (plain.error) throw plain.error
  return (plain.data || []).map(toOption)
}

/** The options matching what has been typed: the official name or any familiar name inside it. */
export function filterHomeNeighborhoods(options, query) {
  const words = String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return options
  return options.filter((option) => words.every((word) => option.searchText.includes(word)))
}
