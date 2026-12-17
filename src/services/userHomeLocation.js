/**
 * The home a person saved: reading it for recommendations, and saving the choice made in the
 * home picker (a neighborhood, or an address the neighborhood is found from).
 */
import { supabase } from '../lib/supabase'
import { fetchMyProfile } from './myProfile'
import { displayNeighborhoodName, resolveHomeFromPoint } from './homeNeighborhoods'

const LOCATION_SOURCE_MANUAL_NEIGHBORHOOD = 'manual_neighborhood'
const LOCATION_SOURCE_DERIVED_ADDRESS = 'derived_address'

async function getNeighborhoodCentroid(neighborhoodId) {
  const { data, error } = await supabase.rpc('get_neighborhood_centroid', {
    p_neighborhood_id: neighborhoodId,
  })
  if (error || !data || !Array.isArray(data) || data.length === 0) return null
  const row = data[0]
  return { lat: row.lat, lng: row.lng }
}

/**
 * A home as the person chose it. The picker (components/HomeNeighborhoodPicker) gives one of:
 *   { kind: 'none' }                                   no home: lives outside the city, or cleared
 *   { kind: 'neighborhood', microName, lat, lng, areaId, areaName }
 *   { kind: 'address', address, lat, lng, microName, areaId, areaName }
 * `microName` is the neighborhood shown to the person (Wicker Park). `areaId` and `areaName` are
 * the community area the point is in (West Town), which is what the profile stores as its home
 * neighborhood. For an address outside the city all three are null and the point alone is kept.
 */
export const HOME_NONE = Object.freeze({ kind: 'none' })

/** "1234 N Damen Ave, Chicago, IL 60622, USA" → "Chicago"; a short form to show for an address. */
export function cityOfAddress(address) {
  const parts = String(address || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length && /^(usa|united states)$/i.test(parts[parts.length - 1])) parts.pop()
  if (parts.length >= 3) return parts[parts.length - 2]
  return parts[0] || ''
}

/** The first line of an address: "1234 N Damen Ave". */
export function streetOfAddress(address) {
  return String(address || '').split(',')[0].trim()
}

/** What the home field shows for a choice; '' when nothing is chosen. */
export function homeChoiceLabel(home) {
  if (!home || home.kind === 'none') return ''
  return home.microName || cityOfAddress(home.address) || displayNeighborhoodName(home.areaName || '')
}

/**
 * The choice a saved profile holds, for showing it again. The neighborhood is looked up from the
 * saved point, so a home saved by an earlier version of the app shows its neighborhood too.
 * @param {object|null} profile - the person's own profiles row
 */
export async function homeChoiceFromProfile(profile) {
  if (!profile) return HOME_NONE
  const lat = profile.home_lat != null ? parseFloat(profile.home_lat) : null
  const lng = profile.home_lng != null ? parseFloat(profile.home_lng) : null
  const areaId = profile.home_neighborhood_id ?? null
  const areaName = profile.home_neighborhood_name ?? null
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    if (!areaName) return HOME_NONE
    // A neighborhood with no point (very old rows): shown by the name it has.
    return { kind: 'neighborhood', microName: displayNeighborhoodName(areaName), lat: null, lng: null, areaId, areaName }
  }
  let microName = null
  try {
    microName = (await resolveHomeFromPoint(lat, lng))?.microName ?? null
  } catch (e) {
    console.warn('[home] neighborhood lookup failed', e?.message || e)
  }
  const address = profile.location_source === LOCATION_SOURCE_DERIVED_ADDRESS ? String(profile.home_address || '').trim() : ''
  if (address) return { kind: 'address', address, lat, lng, microName, areaId, areaName }
  return {
    kind: 'neighborhood',
    microName: microName || displayNeighborhoodName(areaName || ''),
    lat,
    lng,
    areaId,
    areaName,
  }
}

/**
 * Save a chosen home on the person's profile, or clear it for { kind: 'none' }.
 * @param {string} userId
 * @param {object} home - a choice as described above
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
export async function saveUserHome(userId, home) {
  if (!userId) return { success: false, error: 'userId required' }
  const kind = home?.kind
  let patch
  if (kind === 'none') {
    patch = {
      home_neighborhood_id: null,
      home_neighborhood_name: null,
      home_lat: null,
      home_lng: null,
      location_source: null,
      home_address: null,
      derived_neighborhood_id: null,
      derived_neighborhood_name: null,
    }
  } else if ((kind === 'neighborhood' || kind === 'address') && Number.isFinite(home.lat) && Number.isFinite(home.lng)) {
    const fromAddress = kind === 'address'
    patch = {
      home_neighborhood_id: home.areaId ?? null,
      home_neighborhood_name: home.areaName ?? null,
      home_lat: home.lat,
      home_lng: home.lng,
      location_source: fromAddress ? LOCATION_SOURCE_DERIVED_ADDRESS : LOCATION_SOURCE_MANUAL_NEIGHBORHOOD,
      home_address: fromAddress ? String(home.address || '').trim() || null : null,
      derived_neighborhood_id: fromAddress ? home.areaId ?? null : null,
      derived_neighborhood_name: fromAddress ? home.areaName ?? null : null,
    }
  } else {
    return { success: false, error: 'A home needs a place' }
  }
  const { error } = await supabase
    .from('profiles')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', userId)
  if (error) {
    console.error('saveUserHome error:', error)
    return { success: false, error: error.message }
  }
  return { success: true }
}

/**
 * @param {string} userId
 * @returns {Promise<{ homeNeighborhoodId: number|null, homeNeighborhoodName: string|null, lat: number|null, lng: number|null }>}
 */
export async function getUserHomeLocation(userId) {
  if (!userId) {
    return { homeNeighborhoodId: null, homeNeighborhoodName: null, lat: null, lng: null }
  }

  // Home location is private: read the signed-in user's own row (get_my_profile).
  const { data: mine, error } = await fetchMyProfile(
    supabase,
    'id, home_neighborhood_id, home_neighborhood_name, home_lat, home_lng',
  )
  const data = mine && mine.id === userId ? mine : null

  if (error) {
    console.error('getUserHomeLocation error:', error)
    return { homeNeighborhoodId: null, homeNeighborhoodName: null, lat: null, lng: null }
  }

  if (!data) {
    return { homeNeighborhoodId: null, homeNeighborhoodName: null, lat: null, lng: null }
  }

  let lat = data.home_lat != null ? parseFloat(data.home_lat) : null
  let lng = data.home_lng != null ? parseFloat(data.home_lng) : null

  if ((lat == null || lng == null) && data.home_neighborhood_id != null) {
    const centroid = await getNeighborhoodCentroid(data.home_neighborhood_id)
    if (centroid) {
      lat = centroid.lat
      lng = centroid.lng
    }
  }

  return {
    homeNeighborhoodId: data.home_neighborhood_id ?? null,
    homeNeighborhoodName: data.home_neighborhood_name ?? null,
    lat,
    lng,
  }
}
