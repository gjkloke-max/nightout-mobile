/**
 * Where the phone is, for "near me" in search and the Concierge.
 *
 * Only ever read when location access is already allowed: asking a question or running a search
 * never brings up the permission prompt (the map's "you are here" dot is what asks for it).
 */
import * as Location from 'expo-location'

/** A position this recent is used as it is. */
const FRESH_MS = 5 * 60 * 1000

/** @returns {Promise<{ lat: number, lng: number }|null>} */
export async function grantedDeviceLocation() {
  try {
    const { status } = await Location.getForegroundPermissionsAsync()
    if (status !== 'granted') return null
    const pos =
      (await Location.getLastKnownPositionAsync({ maxAge: FRESH_MS })) ||
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }))
    return pos?.coords ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : null
  } catch {
    return null
  }
}
