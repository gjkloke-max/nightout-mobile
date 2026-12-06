/**
 * Shared utilities for venue profile components.
 */

export function truncateToWords(text, maxWords = 45) {
  if (!text || typeof text !== 'string') return ''
  const words = text.trim().split(/\s+/)
  if (words.length <= maxWords) return text.trim()
  return words.slice(0, maxWords).join(' ') + '…'
}

export function cleanUrl(url) {
  if (!url || typeof url !== 'string') return url
  try {
    const u = new URL(url)
    return `${u.protocol}//${u.host}${u.pathname}`
  } catch (e) {
    return url.split('?')[0].split('#')[0]
  }
}

export function buildCrowdSentimentSourceText(venue, reviews = []) {
  const fromSearch = (venue?.search_text || '').trim()
  if (fromSearch) return fromSearch

  const reviewTexts = (reviews || [])
    .map((r) => r?.review_text)
    .filter((t) => t && typeof t === 'string')
  const summary = [venue?.compact_summary, venue?.review_summary, venue?.editorial_summary]
    .filter((s) => s && typeof s === 'string')
    .join(' ')
  return [...reviewTexts, summary].filter(Boolean).join(' ')
}

export { deriveCrowdSentiment } from './crowdSentimentTags.js'

export function filterGenericVenueType(typeName) {
  if (!typeName || typeof typeName !== 'string') return ''
  const lower = typeName.trim().toLowerCase()
  const generic = ['restaurant', 'food', 'point_of_interest', 'point of interest', 'establishment', 'store']
  if (generic.includes(lower)) return ''
  return typeName.trim()
}

export function formatFullAddress(venue) {
  const state = Array.isArray(venue?.state) ? venue.state[0] : venue?.state
  const address = [venue?.address_1, venue?.address_2].filter(Boolean).join(', ')
  const cityState = [venue?.city, state?.state_code, venue?.zip].filter(Boolean).join(', ')
  return [address, cityState].filter(Boolean).join(', ')
}

/** @returns {{ lat: number, lng: number } | null} */
export function parseVenueLatLng(venue) {
  if (!venue) return null
  const parseCoord = (v) => {
    if (v == null) return NaN
    if (typeof v === 'string' && v.trim() === '') return NaN
    const n = Number(v)
    return Number.isFinite(n) ? n : NaN
  }
  const lat = parseCoord(venue.latitude)
  const lng = parseCoord(venue.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}

export function formatPriceLevel(priceLevel) {
  const n = Number(priceLevel)
  if (n === 1) return '$'
  if (n === 2) return '$$'
  if (n === 3) return '$$$'
  if (n === 4) return '$$$$'
  return null
}

export function isVenueTemporarilyClosed(venue) {
  if (!venue) return false
  if (venue.status === 'temporarily_closed') return true
  const bs = String(venue.business_status || '').toUpperCase()
  return bs === 'CLOSED_TEMPORARILY'
}

const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

// Written as character codes so no editor or formatter can swap them for ordinary spaces.
const THIN_SPACE = String.fromCharCode(0x2009)
const NARROW_NO_BREAK_SPACE = String.fromCharCode(0x202f)
const NO_BREAK_SPACE = String.fromCharCode(0xa0)

/** Every venue is in Chicago, so "today" is the day it is there, wherever the reader is. */
export const VENUE_TIME_ZONE = 'America/Chicago'

/**
 * Stored opening hours as a list of days. The text is Google's week list joined with "; "
 * ("Monday: Closed; Tuesday: 11:30 AM – 2:30 PM, 4:00 – 9:30 PM; ..."). Same rule as the website's
 * venueProfileUtils.js.
 *
 * @returns {Array<{ day: string, hours: string[] }> | null} the days in the order stored, each with
 *   its opening periods; null when the text is not a list of named days (hours typed by hand on the
 *   admin page), so the caller can show it as written.
 */
export function parseVenueHours(text) {
  if (!text || typeof text !== 'string') return null
  const parts = text
    .split(';')
    // Google separates the dash with thin spaces and "AM"/"PM" with a narrow no-break space. The
    // first becomes an ordinary space; the second an ordinary no-break space, which every font has
    // and which keeps "9:30 PM" on one line.
    .map((p) => p.split(THIN_SPACE).join(' ').split(NARROW_NO_BREAK_SPACE).join(NO_BREAK_SPACE).trim())
    .filter(Boolean)
  if (parts.length === 0) return null
  const days = []
  for (const part of parts) {
    const m = part.match(/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s*:\s*(.+)$/i)
    if (!m) return null
    const day = WEEK_DAYS.find((d) => d.toLowerCase() === m[1].toLowerCase())
    const hours = m[2].split(',').map((s) => s.trim()).filter(Boolean)
    if (hours.length === 0) return null
    days.push({ day, hours })
  }
  return days
}

/** The name of the day it is now in Chicago ("Monday" ... "Sunday"). */
export function venueWeekdayName(now = new Date()) {
  try {
    const name = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: VENUE_TIME_ZONE }).format(now)
    if (WEEK_DAYS.includes(name)) return name
  } catch {
    /* no time zone data on this device: fall through to the phone's own day */
  }
  return WEEK_DAYS[(now.getDay() + 6) % 7]
}
