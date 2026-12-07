import { useEffect, useRef, useState } from 'react'
import { Platform, View, Text, StyleSheet } from 'react-native'
import MapView, { Marker } from 'react-native-maps'
import { MapPinOff } from 'lucide-react-native'
import { colors, fontFamilies, fontSizes, spacing } from '../../theme'
import { EmptyState } from '../ui/StateViews'

function formatRating10(venue) {
  const r = venue?.rating10
  if (r == null || Number.isNaN(Number(r))) return '—'
  return Number(r).toFixed(1)
}

function pickCoord(...vals) {
  for (const v of vals) {
    if (v == null || v === '') continue
    const n = Number(v)
    if (!Number.isNaN(n) && Number.isFinite(n)) return n
  }
  return null
}

/**
 * Shared interactive map for Browse (Smart Search + Trending/For You).
 * Matches marker + user-location behavior across those flows.
 */
/** Ignore map onPress briefly after a marker press (both can fire on some platforms). */
const MARKER_MAP_PRESS_GUARD_MS = 450

/**
 * Android draws each pin once into an image and shows the image. iOS shows the view itself.
 *
 * On Android (seen on version code 9) the pins came out as bare numbers: the white disc and its
 * border were missing from the image while the rating text was there. So on Android the pin keeps
 * redrawing for a short while after it appears or changes, and is frozen only once it has had time
 * to draw completely; the disc is a plain bordered view with no drop shadow, which an image of a
 * view cannot carry anyway; and its wrappers are marked so they are kept as real views.
 */
const IS_ANDROID = Platform.OS === 'android'
const ANDROID_PIN_SETTLE_MS = 800

export default function BrowseVenueMapView({
  venues,
  mapRef,
  onMarkerPress,
  /** Called when user taps empty map (not a venue pin) — clear selection */
  onMapBackgroundPress,
  selectedVenueId,
  userMapCoords,
  initialRegion,
  mapViewKey,
}) {
  const lastMarkerPressAt = useRef(0)

  const withCoords = (venues || []).filter(
    (v) => pickCoord(v.latitude) != null && pickCoord(v.longitude) != null
  )

  // Anything that changes how a pin looks: which venues are shown, and which one is selected (the
  // selected pin gains a ring). Each change lets Android redraw the pins, then freezes them again.
  const pinsKey = `${withCoords.map((v) => `${v.venue_id}:${formatRating10(v)}`).join(',')}|${selectedVenueId ?? ''}|${mapViewKey ?? ''}`
  const [pinsSettled, setPinsSettled] = useState(!IS_ANDROID)
  useEffect(() => {
    if (!IS_ANDROID) return undefined
    setPinsSettled(false)
    const timer = setTimeout(() => setPinsSettled(true), ANDROID_PIN_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [pinsKey])
  // iOS never needed tracking; Android tracks until the pins have settled.
  const tracksViewChanges = IS_ANDROID ? !pinsSettled : false

  if (withCoords.length === 0) {
    return (
      <EmptyState icon={MapPinOff} message="No location data for these venues." style={styles.mapEmpty} />
    )
  }

  const handleMapPress = () => {
    if (!onMapBackgroundPress) return
    if (Date.now() - lastMarkerPressAt.current < MARKER_MAP_PRESS_GUARD_MS) return
    onMapBackgroundPress()
  }

  return (
    <MapView
      ref={mapRef}
      key={mapViewKey}
      style={styles.map}
      initialRegion={initialRegion}
      showsPointsOfInterest={false}
      onPress={onMapBackgroundPress ? handleMapPress : undefined}
    >
      {withCoords.map((v) => {
        const lat = pickCoord(v.latitude)
        const lng = pickCoord(v.longitude)
        const selected = selectedVenueId != null && String(selectedVenueId) === String(v.venue_id)
        return (
          <Marker
            key={String(v.venue_id)}
            coordinate={{ latitude: lat, longitude: lng }}
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={tracksViewChanges}
            onPress={() => {
              lastMarkerPressAt.current = Date.now()
              onMarkerPress?.(v)
            }}
          >
            <View collapsable={false} style={[styles.markerRing, selected && styles.markerRingSelected]}>
              <View collapsable={false} style={[styles.markerBubble, selected && styles.markerBubbleSelected]}>
                <Text style={[styles.markerText, selected && styles.markerTextSelected]}>{formatRating10(v)}</Text>
              </View>
            </View>
          </Marker>
        )
      })}
      {userMapCoords ? (
        <Marker
          coordinate={userMapCoords}
          anchor={{ x: 0.5, y: 0.5 }}
          tracksViewChanges={tracksViewChanges}
          title="Your location"
          zIndex={1000}
        >
          <View collapsable={false} style={styles.userLocationDot} />
        </Marker>
      ) : null}
    </MapView>
  )
}

/** A soft drop shadow, on iOS only: Android pins are images of the view and cannot carry one. */
const pinShadow = (opacity) =>
  IS_ANDROID
    ? {}
    : {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: opacity,
        shadowRadius: 2,
      }

const styles = StyleSheet.create({
  map: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  mapEmpty: {
    padding: spacing.xl,
    minHeight: 280,
  },
  /**
   * Map pins: a white disc with the rating. The selected pin is the burgundy rating block the
   * rest of the app uses (white on burgundy), inside a burgundy ring.
   */
  markerRing: {
    padding: 3,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
  },
  markerRingSelected: {
    borderColor: colors.browseAccent,
  },
  markerBubble: {
    minWidth: 36,
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 16,
    backgroundColor: colors.backgroundElevated,
    // Without a shadow the disc needs a visible edge against a pale map, so Android gets a full
    // one-pixel border in the darker input-border grey.
    borderWidth: IS_ANDROID ? 1 : StyleSheet.hairlineWidth,
    borderColor: IS_ANDROID ? colors.borderInput : colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...pinShadow(0.2),
  },
  markerBubbleSelected: {
    backgroundColor: colors.browseAccent,
    borderColor: colors.browseAccent,
  },
  markerText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.fraunces,
    color: colors.textPrimary,
    letterSpacing: -0.275,
  },
  markerTextSelected: { color: colors.textOnDark },
  userLocationDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#1A73E8',
    borderWidth: 3,
    borderColor: colors.textOnDark,
    ...pinShadow(0.35),
  },
})
