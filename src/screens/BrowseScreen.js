import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Pressable,
  FlatList,
  ActivityIndicator,
  Keyboard,
  Image,
  RefreshControl,
} from 'react-native'
import * as Location from 'expo-location'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Search, List, Map as MapIcon } from 'lucide-react-native'
import { colors, fontSizes, fontWeights, spacing, borderRadius, iconSizes, fontFamilies } from '../theme'
import { bm25Search } from '../lib/searchApi'
import { fetchVenuesByIds, searchVenuesByName } from '../lib/venueService'
import { getTrendingVenues, getNewVenues } from '../services/trendingVenues'
import { getBrowseForYouVenues } from '../services/browseForYou'
import { getPublishedTopListSections } from '../services/adminTopLists'
import { getUserHomeLocation } from '../services/userHomeLocation'
import { loadUserPreferencesForSearch } from '../services/userPreferencesForSearch'
import { useAuth } from '../contexts/AuthContext'
import BrowseVenueMapView from '../components/browse/BrowseVenueMapView'
import TrendingBadge from '../components/TrendingBadge'
import { deriveBrowseTagPair } from '../utils/browseVenueTags'
import { isVenueInTrendingPool } from '../utils/venueTrending'
import { venueMicroNeighborhoodName, venueNeighborhoodLabel } from '../utils/venueNeighborhood'

const CITY_TITLE = 'Chicago'

const TABS = [
  { id: 'trending', label: 'Trending' },
  { id: 'forYou', label: 'For You' },
  { id: 'popularLists', label: 'Top Lists' },
]

function dedupeByVenueId(rows) {
  const seen = new Set()
  return (rows || []).filter((r) => {
    const id = r?.venue_id
    if (!id || seen.has(id)) return false
    seen.add(id)
    return true
  })
}

function venueIdKey(id) {
  const n = parseInt(String(id), 10)
  return Number.isNaN(n) ? null : n
}

function mergeVenueDetails(apiRows, supabaseVenues) {
  const byId = new Map()
  ;(supabaseVenues || []).forEach((v) => {
    const k = venueIdKey(v.venue_id)
    if (k != null) byId.set(k, v)
  })
  return (apiRows || []).map((r) => {
    const k = venueIdKey(r.venue_id)
    const details = (k != null ? byId.get(k) : null) || {}
    return {
      venue_id: r.venue_id,
      name: r.name || details.name || 'Unknown',
      primary_photo_url: details.primary_photo_url ?? r.primary_photo_url ?? null,
      neighborhood_name: r.neighborhood_name ?? details.neighborhood_name,
      micro_neighborhood_name: venueMicroNeighborhoodName(details) ?? venueMicroNeighborhoodName(r),
      rating10: r.rating10 ?? details.rating10,
      venue_type: details.venue_type,
      state: details.state,
      city: details.city,
      cuisine_type: details.cuisine_type ?? null,
      compact_summary: details.compact_summary ?? null,
      review_summary: details.review_summary ?? null,
      editorial_summary: details.editorial_summary ?? null,
      latitude: pickCoord(details.latitude, r.latitude),
      longitude: pickCoord(details.longitude, r.longitude),
      trending_rank: r.trending_rank ?? details.trending_rank ?? null,
    }
  })
}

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

const CHICAGO_CENTER = { latitude: 41.8781, longitude: -87.6298 }

function regionForVenueMap(venues) {
  const withCoords = (venues || []).filter(
    (v) => pickCoord(v.latitude) != null && pickCoord(v.longitude) != null
  )
  if (withCoords.length === 0) {
    return {
      ...CHICAGO_CENTER,
      latitudeDelta: 0.12,
      longitudeDelta: 0.12,
    }
  }
  if (withCoords.length === 1) {
    const v = withCoords[0]
    return {
      latitude: pickCoord(v.latitude),
      longitude: pickCoord(v.longitude),
      latitudeDelta: 0.04,
      longitudeDelta: 0.04,
    }
  }
  const lats = withCoords.map((v) => pickCoord(v.latitude))
  const lngs = withCoords.map((v) => pickCoord(v.longitude))
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const minLng = Math.min(...lngs)
  const maxLng = Math.max(...lngs)
  const midLat = (minLat + maxLat) / 2
  const midLng = (minLng + maxLng) / 2
  const latDelta = Math.max((maxLat - minLat) * 1.5, 0.03)
  const lngDelta = Math.max((maxLng - minLng) * 1.5, 0.03)
  return {
    latitude: midLat,
    longitude: midLng,
    latitudeDelta: latDelta,
    longitudeDelta: lngDelta,
  }
}

const SEARCH_PLACEHOLDER = "Try 'best date night' or 'cozy cafe'..."

/** How long a Browse list (Trending, What's New, Top Lists) is shown again without reloading it. */
const BROWSE_LIST_FRESH_MS = 5 * 60 * 1000

/** Same saved preferences as before? Compared by content, since each read builds a new object. */
function samePreferences(a, b) {
  try {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  } catch {
    return false
  }
}

/** The device location, only when location access is already allowed — searching never prompts. */
async function grantedDeviceLocation() {
  try {
    const { status } = await Location.getForegroundPermissionsAsync()
    if (status !== 'granted') return null
    const pos =
      (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 })) ||
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }))
    return pos?.coords ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : null
  } catch {
    return null
  }
}

export default function BrowseScreen() {
  const navigation = useNavigation()
  const { user } = useAuth()
  const insets = useSafeAreaInsets()
  const searchInputRef = useRef(null)
  const searchMapRef = useRef(null)
  const browseMapRef = useRef(null)

  const [searchFocused, setSearchFocused] = useState(false)
  const [mainTab, setMainTab] = useState('trending')
  const [searchQuery, setSearchQuery] = useState('')
  const [venues, setVenues] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [hasSearched, setHasSearched] = useState(false)

  const [trendingItems, setTrendingItems] = useState([])
  const [trendingLoading, setTrendingLoading] = useState(false)
  const [trendingError, setTrendingError] = useState(null)
  const [trendingRefreshing, setTrendingRefreshing] = useState(false)
  const [activeTrendingList, setActiveTrendingList] = useState('hot')
  const [newVenueItems, setNewVenueItems] = useState([])
  const [newVenueLoading, setNewVenueLoading] = useState(false)
  const [newVenueError, setNewVenueError] = useState(null)
  const [newVenueRefreshing, setNewVenueRefreshing] = useState(false)
  const [searchResultsTab, setSearchResultsTab] = useState('list')
  /** { latitude, longitude } from GPS — custom marker; native showsUserLocation is unreliable on Expo/Android */
  const [userMapCoords, setUserMapCoords] = useState(null)

  const [forYouItems, setForYouItems] = useState([])
  const [forYouLoading, setForYouLoading] = useState(false)
  const [forYouError, setForYouError] = useState(null)
  const [forYouRefreshing, setForYouRefreshing] = useState(false)
  const [browseHomeNeighborhoodName, setBrowseHomeNeighborhoodName] = useState(null)
  const [forYouUserPreferences, setForYouUserPreferences] = useState(null)
  const [forYouPrefsReady, setForYouPrefsReady] = useState(false)
  const forYouLocked = forYouPrefsReady && !forYouUserPreferences
  /** Trending / For You: list vs map (same datasets; reuses Smart Search map behavior) */
  const [browseViewMode, setBrowseViewMode] = useState('list')
  const [selectedBrowseVenue, setSelectedBrowseVenue] = useState(null)
  const [topListsSections, setTopListsSections] = useState([])
  const [topListsLoading, setTopListsLoading] = useState(false)
  const [topListsError, setTopListsError] = useState(null)

  /**
   * When each Browse list last loaded. Picking a tab again within BROWSE_LIST_FRESH_MS shows what is
   * already there instead of downloading the same list again; pulling down to refresh always reloads.
   */
  const listLoadedAtRef = useRef({ trending: 0, newVenues: 0, topLists: 0 })
  const isListFresh = (key) => Date.now() - listLoadedAtRef.current[key] < BROWSE_LIST_FRESH_MS

  const loadTrending = useCallback(async () => {
    setTrendingLoading(true)
    setTrendingError(null)
    try {
      const data = await getTrendingVenues()
      setTrendingItems(data)
      if (data.length) listLoadedAtRef.current.trending = Date.now()
    } catch (e) {
      setTrendingError(e?.message || 'Failed to load trending venues')
      setTrendingItems([])
    } finally {
      setTrendingLoading(false)
      setTrendingRefreshing(false)
    }
  }, [])

  const loadNewVenues = useCallback(async () => {
    setNewVenueLoading(true)
    setNewVenueError(null)
    try {
      const data = await getNewVenues()
      setNewVenueItems(data)
      if (data.length) listLoadedAtRef.current.newVenues = Date.now()
    } catch (e) {
      setNewVenueError(e?.message || 'Failed to load new venues')
      setNewVenueItems([])
    } finally {
      setNewVenueLoading(false)
      setNewVenueRefreshing(false)
    }
  }, [])

  useEffect(() => {
    if (mainTab !== 'trending') return
    if (!isListFresh('trending')) loadTrending()
    if (!isListFresh('newVenues')) loadNewVenues()
  }, [mainTab, loadTrending, loadNewVenues])

  const loadTopLists = useCallback(async () => {
    setTopListsLoading(true)
    setTopListsError(null)
    try {
      const data = await getPublishedTopListSections()
      setTopListsSections(data)
      if (data.length) listLoadedAtRef.current.topLists = Date.now()
    } catch (e) {
      setTopListsError(e?.message || 'Failed to load top lists')
      setTopListsSections([])
    } finally {
      setTopListsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (mainTab !== 'popularLists') return
    if (!isListFresh('topLists')) loadTopLists()
  }, [mainTab, loadTopLists])

  const forYouPrefsRequestRef = useRef(0)
  /** The user whose preferences have been read at least once. */
  const forYouPrefsUserRef = useRef(null)
  /** The saved home as last read (when the tab came into view), so a search does not read it again. */
  const browseHomeRef = useRef(null)
  const loadForYouPrefsAndHome = useCallback(async () => {
    const requestId = ++forYouPrefsRequestRef.current
    if (!user?.id) {
      forYouPrefsUserRef.current = null
      browseHomeRef.current = null
      setBrowseHomeNeighborhoodName(null)
      setForYouUserPreferences(null)
      setForYouPrefsReady(true)
      return
    }
    // Only the first read for a user holds For You back. Coming back to the tab checks again behind
    // what is already showing, and reloads the recommendations only if something actually changed.
    if (forYouPrefsUserRef.current !== user.id) setForYouPrefsReady(false)
    try {
      const [loc, prefs] = await Promise.all([
        getUserHomeLocation(user.id),
        loadUserPreferencesForSearch(user.id),
      ])
      if (forYouPrefsRequestRef.current !== requestId) return
      forYouPrefsUserRef.current = user.id
      browseHomeRef.current = loc
      setBrowseHomeNeighborhoodName(loc.homeNeighborhoodName ?? null)
      setForYouUserPreferences((prev) => (samePreferences(prev, prefs) ? prev : prefs))
    } catch {
      if (forYouPrefsRequestRef.current !== requestId) return
      browseHomeRef.current = null
      setBrowseHomeNeighborhoodName(null)
      setForYouUserPreferences(null)
    } finally {
      if (forYouPrefsRequestRef.current === requestId) setForYouPrefsReady(true)
    }
  }, [user?.id])

  // Refetch on focus (not just when user.id changes) - editing preferences happens on a different
  // tab/stack (Profile -> Edit Preferences), so returning to Browse needs to pick up the change
  // instead of leaving For You showing "locked" with stale data until the next login.
  useFocusEffect(
    useCallback(() => {
      loadForYouPrefsAndHome()
    }, [loadForYouPrefsAndHome])
  )

  const loadForYou = useCallback(async () => {
    if (!forYouUserPreferences) {
      setForYouItems([])
      setForYouError(null)
      setForYouLoading(false)
      setForYouRefreshing(false)
      return
    }
    setForYouLoading(true)
    setForYouError(null)
    try {
      const { items, error, locked } = await getBrowseForYouVenues({
        homeNeighborhoodName: browseHomeNeighborhoodName,
        // Read with the neighborhood name above, so it is the same home.
        userHome: browseHomeRef.current,
        userPreferences: forYouUserPreferences,
      })
      if (locked) {
        setForYouItems([])
        setForYouError(null)
      } else {
        setForYouItems(items)
        setForYouError(error)
      }
    } catch (e) {
      setForYouError(e?.message || 'Failed to load recommendations')
      setForYouItems([])
    } finally {
      setForYouLoading(false)
      setForYouRefreshing(false)
    }
  }, [browseHomeNeighborhoodName, forYouUserPreferences])

  useEffect(() => {
    if (mainTab !== 'forYou' || forYouLocked) return
    loadForYou()
  }, [mainTab, forYouLocked, loadForYou])

  const onTrendingRefresh = useCallback(() => {
    if (activeTrendingList === 'hot') {
      setTrendingRefreshing(true)
      loadTrending()
      return
    }
    setNewVenueRefreshing(true)
    loadNewVenues()
  }, [activeTrendingList, loadTrending, loadNewVenues])

  const onForYouRefresh = useCallback(() => {
    setForYouRefreshing(true)
    loadForYou()
  }, [loadForYou])

  const runSearch = useCallback(async (query) => {
    const q = (query || '').trim()
    if (!q) {
      setVenues([])
      setError(null)
      setHasSearched(false)
      return
    }

    setLoading(true)
    setError(null)
    setHasSearched(true)
    setSearchResultsTab('list')
    Keyboard.dismiss()

    try {
      // "Near me" needs a place to be near: the device location if allowed, else the saved home.
      // The home was read when this tab came into view; it is read here only if that has not arrived.
      const [userHome, userLocation] = await Promise.all([
        user?.id ? browseHomeRef.current || getUserHomeLocation(user.id).catch(() => null) : null,
        grantedDeviceLocation(),
      ])
      const { data: apiRows, error: apiErr } = await bm25Search({
        queryText: q,
        matchCount: 25,
        userLocation,
        userHome,
      })

      if (apiErr || !apiRows?.length) {
        const { data: supabaseData, error: supErr } = await searchVenuesByName(q, 25)
        if (supErr) {
          setError(apiErr?.message || supErr?.message || 'Search failed')
          setVenues([])
          return
        }
        const raw = supabaseData || []
        const ids = raw.map((v) => v.venue_id).filter(Boolean)
        const { data: fullRows } = await fetchVenuesByIds(ids)
        const byId = new Map((fullRows || []).map((v) => [Number(v.venue_id), v]))
        setVenues(
          raw.map((v) => {
            const d = byId.get(Number(v.venue_id))
            return {
              ...v,
              micro_neighborhood_name: venueMicroNeighborhoodName(d) ?? venueMicroNeighborhoodName(v),
              trending_rank: d?.trending_rank ?? v.trending_rank ?? null,
              latitude: pickCoord(d?.latitude, v.latitude),
              longitude: pickCoord(d?.longitude, v.longitude),
            }
          })
        )
        return
      }

      const deduped = dedupeByVenueId(apiRows)
      const venueIds = deduped.map((r) => r.venue_id)
      const { data: supabaseVenues } = await fetchVenuesByIds(venueIds)
      const merged = mergeVenueDetails(deduped, supabaseVenues)
      setVenues(merged)
    } catch (err) {
      setError(err?.message || 'Search failed')
      setVenues([])
    } finally {
      setLoading(false)
    }
  }, [user?.id])

  const handleSubmit = () => runSearch(searchQuery)

  const openSearchMode = () => {
    setSearchFocused(true)
    setTimeout(() => searchInputRef.current?.focus(), 50)
  }

  const exitSearchMode = () => {
    setSearchFocused(false)
    setSearchQuery('')
    setHasSearched(false)
    setVenues([])
    setError(null)
    setSearchResultsTab('list')
    Keyboard.dismiss()
  }

  const handleVenuePress = (venue) => {
    const root = navigation.getParent()?.getParent?.()
    root?.navigate?.('VenueProfile', { venueId: venue.venue_id })
  }

  const handleTopListPress = (section) => {
    const root = navigation.getParent()?.getParent?.()
    root?.navigate?.('TopListDetail', { topListId: section.top_list_id })
  }

  const onTabPress = (id) => {
    setMainTab(id)
    setHasSearched(false)
    setVenues([])
    setError(null)
    setSearchQuery('')
    setBrowseViewMode('list')
    setSelectedBrowseVenue(null)
    setActiveTrendingList('hot')
  }

  const renderVenueCard = (venue) => {
    const { primary: tagPrimary, secondary: tagSecondary } = deriveBrowseTagPair(venue)
    return (
      <TouchableOpacity
        style={styles.cardRow}
        onPress={() => handleVenuePress(venue)}
        activeOpacity={0.85}
      >
        <View style={styles.cardImageWrap}>
          {venue.primary_photo_url ? (
            <Image source={{ uri: venue.primary_photo_url }} style={styles.cardImage} />
          ) : (
            <View style={[styles.cardImage, styles.cardImagePh]} />
          )}
        </View>
        <View style={styles.cardBody}>
          <View style={styles.cardTitleRow}>
            <Text style={styles.cardName} numberOfLines={2} ellipsizeMode="tail">
              {venue.name || 'Unknown'}
            </Text>
            <View style={styles.ratingBadge}>
              <Text style={styles.ratingBadgeText}>{formatRating10(venue)}</Text>
            </View>
          </View>
          {venueNeighborhoodLabel(venue) ? (
            <Text style={styles.cardHood} numberOfLines={1} ellipsizeMode="tail">
              {venueNeighborhoodLabel(venue).toUpperCase()}
            </Text>
          ) : null}
          <View style={styles.cardTagsRow}>
            <Text style={styles.cardTag} numberOfLines={1}>
              {tagPrimary.toUpperCase()}
            </Text>
            <Text style={styles.cardTag} numberOfLines={1}>
              {tagSecondary.toUpperCase()}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    )
  }

  const renderTrendingItem = ({ item }) => renderVenueCard(item.venue)

  const renderSearchCompactRow = (venue) => {
    const { primary: tagPrimary, secondary: tagSecondary } = deriveBrowseTagPair(venue)
    return (
      <TouchableOpacity
        style={styles.searchCompactRow}
        onPress={() => handleVenuePress(venue)}
        activeOpacity={0.85}
      >
        <View style={styles.searchCompactImgWrap}>
          {venue.primary_photo_url ? (
            <Image source={{ uri: venue.primary_photo_url }} style={styles.searchCompactImg} />
          ) : (
            <View style={[styles.searchCompactImg, styles.searchCompactImgPh]} />
          )}
        </View>
        <View style={styles.searchCompactMid}>
          <View style={styles.searchCompactNameRow}>
            <Text style={styles.searchCompactName} numberOfLines={2} ellipsizeMode="tail">
              {venue.name || 'Unknown'}
            </Text>
            {isVenueInTrendingPool(venue) ? <TrendingBadge /> : null}
          </View>
          {venueNeighborhoodLabel(venue) ? (
            <Text style={styles.searchCompactHood} numberOfLines={1} ellipsizeMode="tail">
              {venueNeighborhoodLabel(venue).toUpperCase()}
            </Text>
          ) : null}
          <View style={styles.searchCompactTags}>
            <Text style={styles.cardTag} numberOfLines={1}>
              {tagPrimary.toUpperCase()}
            </Text>
            <Text style={styles.cardTag} numberOfLines={1}>
              {tagSecondary.toUpperCase()}
            </Text>
          </View>
        </View>
        <View style={styles.searchCompactBadgeCol}>
          <View style={[styles.ratingBadge, styles.searchCompactBadge]}>
            <Text style={styles.ratingBadgeText} numberOfLines={1}>
              {formatRating10(venue)}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    )
  }

  const renderSearchVenue = ({ item }) => <View style={styles.cardRowOuter}>{renderSearchCompactRow(item)}</View>

  const venuesWithMapCoords = useMemo(
    () => venues.filter((v) => pickCoord(v.latitude) != null && pickCoord(v.longitude) != null),
    [venues]
  )
  const mapRegion = useMemo(() => regionForVenueMap(venues), [venues])
  const mapViewKey = useMemo(() => venues.map((v) => String(v.venue_id)).join(','), [venues])

  const browseVenues = useMemo(() => {
    if (mainTab === 'trending') {
      const items = activeTrendingList === 'hot' ? trendingItems : newVenueItems
      return items.map((i) => i.venue)
    }
    if (mainTab === 'forYou') return forYouItems.map((i) => i.venue)
    return []
  }, [mainTab, activeTrendingList, trendingItems, newVenueItems, forYouItems])

  const activeTrendingItems = activeTrendingList === 'hot' ? trendingItems : newVenueItems
  const activeTrendingLoading = activeTrendingList === 'hot' ? trendingLoading : newVenueLoading
  const activeTrendingError = activeTrendingList === 'hot' ? trendingError : newVenueError
  const activeTrendingRefreshing = activeTrendingList === 'hot' ? trendingRefreshing : newVenueRefreshing
  const trendingSectionTitle = activeTrendingList === 'hot' ? 'Hot Right Now' : 'New Right Now'

  const browseVenuesWithCoords = useMemo(
    () => browseVenues.filter((v) => pickCoord(v.latitude) != null && pickCoord(v.longitude) != null),
    [browseVenues]
  )
  const browseMapRegion = useMemo(() => regionForVenueMap(browseVenues), [browseVenues])
  const browseMapKey = useMemo(() => browseVenues.map((v) => String(v.venue_id)).join(','), [browseVenues])

  const searchMapGeoActive =
    searchFocused && hasSearched && searchResultsTab === 'map' && venuesWithMapCoords.length > 0
  const browseMapGeoActive =
    !searchFocused &&
    browseViewMode === 'map' &&
    (mainTab === 'trending' || mainTab === 'forYou') &&
    browseVenuesWithCoords.length > 0

  useEffect(() => {
    if (!searchMapGeoActive && !browseMapGeoActive) {
      setUserMapCoords(null)
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const { status: existing } = await Location.getForegroundPermissionsAsync()
        if (existing !== 'granted') {
          const { status } = await Location.requestForegroundPermissionsAsync()
          if (cancelled || status !== 'granted') return
        }
        let pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }).catch(() => null)
        if (!pos) {
          pos = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Low,
          }).catch(() => null)
        }
        if (cancelled || !pos?.coords) return
        setUserMapCoords({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        })
      } catch {
        setUserMapCoords(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [searchMapGeoActive, browseMapGeoActive])

  useEffect(() => {
    if (!userMapCoords) return
    const coordsSearch = [
      ...venuesWithMapCoords.map((v) => ({
        latitude: pickCoord(v.latitude),
        longitude: pickCoord(v.longitude),
      })),
      userMapCoords,
    ]
    const coordsBrowse = [
      ...browseVenuesWithCoords.map((v) => ({
        latitude: pickCoord(v.latitude),
        longitude: pickCoord(v.longitude),
      })),
      userMapCoords,
    ]
    const id = setTimeout(() => {
      if (searchMapGeoActive && venuesWithMapCoords.length > 0) {
        searchMapRef.current?.fitToCoordinates(coordsSearch, {
          edgePadding: { top: 56, right: 32, bottom: 72, left: 32 },
          animated: true,
        })
      } else if (browseMapGeoActive && browseVenuesWithCoords.length > 0) {
        browseMapRef.current?.fitToCoordinates(coordsBrowse, {
          edgePadding: { top: 56, right: 32, bottom: 120, left: 32 },
          animated: true,
        })
      }
    }, 400)
    return () => clearTimeout(id)
  }, [
    userMapCoords,
    mapViewKey,
    browseMapKey,
    venuesWithMapCoords,
    browseVenuesWithCoords,
    searchMapGeoActive,
    browseMapGeoActive,
  ])

  const showSearchResults = searchFocused && hasSearched
  const fabBottom = Math.max(insets.bottom, 12) + 10
  const browsePreviewBottom = fabBottom + 44

  const onBrowseMarkerPress = useCallback((venue) => {
    setSelectedBrowseVenue(venue)
  }, [])

  return (
    <View style={[styles.container, { paddingTop: Math.max(spacing.lg, insets.top) + spacing.md }]}>
      <View style={styles.headerBlock}>
        <Text style={styles.cityTitle}>{CITY_TITLE}</Text>
        <View style={styles.headerTopRow}>
          <View style={styles.headerSearchWrap}>
            {searchFocused ? (
              <View style={styles.searchFocusedRow}>
                <View style={styles.searchFocusedInputShell}>
                  <View style={styles.searchIconSlot}>
                    <Search size={18} color={colors.borderInput} strokeWidth={2} />
                  </View>
                  <TextInput
                    ref={searchInputRef}
                    style={styles.searchField}
                    placeholder={SEARCH_PLACEHOLDER}
                    placeholderTextColor={colors.textTag}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    onSubmitEditing={handleSubmit}
                    returnKeyType="search"
                    editable={!loading}
                    autoCorrect={false}
                  />
                </View>
                <TouchableOpacity onPress={exitSearchMode} style={styles.cancelBtn} hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}>
                  <Text style={styles.cancelText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <Pressable
                onPress={openSearchMode}
                style={({ pressed }) => [styles.searchIdlePressable, pressed && styles.searchIdlePressed]}
                accessibilityRole="search"
                accessibilityLabel="Search venues"
              >
                <View style={styles.searchIconSlot}>
                  <Search size={18} color={colors.borderInput} strokeWidth={2} />
                </View>
                <Text style={styles.searchIdlePlaceholder} numberOfLines={1}>
                  {SEARCH_PLACEHOLDER}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>

      {searchFocused ? (
        <View style={styles.searchBody}>
          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={colors.browseAccent} />
              <Text style={styles.loadingText}>Searching...</Text>
            </View>
          ) : showSearchResults ? (
            venues.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No venues found. Try different keywords.</Text>
              </View>
            ) : (
              <View style={styles.searchResultsWrap}>
                <Text style={styles.resultsCountText} accessibilityRole="header">
                  {venues.length} {venues.length === 1 ? 'Result' : 'Results'}
                </Text>

                <View style={styles.searchResultsInner}>
                  {searchResultsTab === 'list' ? (
                    <FlatList
                      style={styles.flexList}
                      data={venues}
                      keyExtractor={(item) => String(item.venue_id)}
                      renderItem={renderSearchVenue}
                      contentContainerStyle={[styles.searchListContent, styles.searchListContentFabPad]}
                      showsVerticalScrollIndicator={false}
                      keyboardShouldPersistTaps="handled"
                    />
                  ) : (
                    <View style={styles.searchMapShell}>
                      <BrowseVenueMapView
                        venues={venues}
                        mapRef={searchMapRef}
                        onMarkerPress={handleVenuePress}
                        selectedVenueId={null}
                        userMapCoords={userMapCoords}
                        initialRegion={mapRegion}
                        mapViewKey={mapViewKey}
                      />
                    </View>
                  )}
                  <Pressable
                    style={[styles.browseFab, { bottom: fabBottom }]}
                    onPress={() => setSearchResultsTab((t) => (t === 'list' ? 'map' : 'list'))}
                    accessibilityRole="button"
                    accessibilityLabel={searchResultsTab === 'list' ? 'Show map' : 'Show list'}
                  >
                    {searchResultsTab === 'list' ? (
                      <>
                        <MapIcon size={16} color="#ffffff" strokeWidth={2} />
                        <Text style={styles.browseFabLabel}>Map</Text>
                      </>
                    ) : (
                      <>
                        <List size={16} color="#ffffff" strokeWidth={2} />
                        <Text style={styles.browseFabLabel}>List</Text>
                      </>
                    )}
                  </Pressable>
                </View>
              </View>
            )
          ) : (
            <View style={styles.searchHintBox}>
              <Text style={styles.searchHintText}>Search by venue name, neighborhood, or vibe.</Text>
            </View>
          )}
        </View>
      ) : (
        <>
          <View style={styles.tabBar}>
            {TABS.map((t) => {
              const active = mainTab === t.id
              const locked = t.id === 'forYou' && forYouLocked
              return (
                <TouchableOpacity
                  key={t.id}
                  style={[
                    styles.tabBtn,
                    active ? styles.tabBtnActive : styles.tabBtnIdle,
                    locked ? styles.tabBtnLocked : null,
                  ]}
                  onPress={() => onTabPress(t.id)}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.tabBtnText,
                      active ? styles.tabBtnTextActive : styles.tabBtnTextIdle,
                      locked ? styles.tabBtnTextLocked : null,
                    ]}
                  >
                    {t.label}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>

          <View style={styles.browseMain}>
          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {mainTab === 'trending' && (
            <View style={styles.browseTabBody}>
              <View style={styles.trendingToggle}>
                <TouchableOpacity
                  style={[
                    styles.trendingToggleBtn,
                    activeTrendingList === 'hot' ? styles.trendingToggleBtnActive : styles.trendingToggleBtnIdle,
                  ]}
                  onPress={() => {
                    setActiveTrendingList('hot')
                    setSelectedBrowseVenue(null)
                  }}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.trendingToggleText,
                      activeTrendingList === 'hot' ? styles.trendingToggleTextActive : styles.trendingToggleTextIdle,
                    ]}
                  >
                    What&apos;s Hot
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.trendingToggleBtn,
                    activeTrendingList === 'new' ? styles.trendingToggleBtnActive : styles.trendingToggleBtnIdle,
                  ]}
                  onPress={() => {
                    setActiveTrendingList('new')
                    setSelectedBrowseVenue(null)
                  }}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.trendingToggleText,
                      activeTrendingList === 'new' ? styles.trendingToggleTextActive : styles.trendingToggleTextIdle,
                    ]}
                  >
                    What&apos;s New
                  </Text>
                </TouchableOpacity>
              </View>

              {activeTrendingError ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{activeTrendingError}</Text>
                </View>
              ) : null}

              {browseViewMode === 'list' ? (
                <>
                  <View style={styles.sectionRow}>
                    <Text style={styles.sectionTitle}>{trendingSectionTitle}</Text>
                    <View style={styles.sectionLine} />
                  </View>
                  <FlatList
                    style={styles.flexList}
                    data={activeTrendingItems}
                    keyExtractor={(item) => String(item.venue.venue_id)}
                    renderItem={renderTrendingItem}
                    ListEmptyComponent={
                      activeTrendingLoading ? (
                        <View style={styles.loadingBox}>
                          <ActivityIndicator size="large" color={colors.browseAccent} />
                          <Text style={styles.loadingText}>Loading...</Text>
                        </View>
                      ) : (
                        <View style={styles.emptyBox}>
                          <Text style={styles.emptyText}>
                            {activeTrendingList === 'hot'
                              ? 'No trending data yet. Run the scraper to populate mentions.'
                              : 'No new spots added recently.'}
                          </Text>
                        </View>
                      )
                    }
                    ListFooterComponent={<View style={styles.listFooterPad} />}
                    contentContainerStyle={[
                      styles.trendingListContent,
                      styles.browseListFabPad,
                      activeTrendingItems.length === 0 ? styles.trendingListEmpty : null,
                    ]}
                    showsVerticalScrollIndicator={false}
                    refreshControl={
                      <RefreshControl
                        refreshing={activeTrendingRefreshing}
                        onRefresh={onTrendingRefresh}
                        tintColor={colors.browseAccent}
                      />
                    }
                  />
                </>
              ) : (
                <View style={styles.browseMapStack}>
                  <BrowseVenueMapView
                    venues={browseVenues}
                    mapRef={browseMapRef}
                    onMarkerPress={onBrowseMarkerPress}
                    onMapBackgroundPress={() => setSelectedBrowseVenue(null)}
                    selectedVenueId={selectedBrowseVenue?.venue_id}
                    userMapCoords={userMapCoords}
                    initialRegion={browseMapRegion}
                    mapViewKey={browseMapKey}
                  />
                  {selectedBrowseVenue ? (
                    <View style={[styles.browseMapPreview, { bottom: browsePreviewBottom }]} pointerEvents="box-none">
                      {renderVenueCard(selectedBrowseVenue)}
                    </View>
                  ) : null}
                </View>
              )}
              <Pressable
                style={[styles.browseFab, { bottom: fabBottom }]}
                onPress={() => {
                  if (browseViewMode === 'map') {
                    setSelectedBrowseVenue(null)
                    setBrowseViewMode('list')
                  } else {
                    setBrowseViewMode('map')
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={browseViewMode === 'list' ? 'Show map' : 'Back to list'}
              >
                {browseViewMode === 'list' ? (
                  <>
                    <MapIcon size={16} color="#ffffff" strokeWidth={2} />
                    <Text style={styles.browseFabLabel}>Map</Text>
                  </>
                ) : (
                  <>
                    <List size={16} color="#ffffff" strokeWidth={2} />
                    <Text style={styles.browseFabLabel}>List</Text>
                  </>
                )}
              </Pressable>
            </View>
          )}

          {mainTab === 'forYou' && forYouLocked ? (
            <View style={styles.lockedBox}>
              <Text style={styles.lockedTitle}>For You is locked</Text>
              <Text style={styles.lockedText}>
                {user?.id
                  ? 'Select your food, vibe, and dietary preferences to unlock personalized recommendations near your home.'
                  : 'Sign in and select your preferences to unlock personalized recommendations.'}
              </Text>
              {user?.id ? (
                <TouchableOpacity
                  style={styles.lockedCta}
                  onPress={() => {
                    // initial: false ensures the Profile tab's own stack is built starting from its
                    // real default screen (ProfileMain) when it hasn't been visited yet, with
                    // EditPreferences pushed on top - otherwise React Navigation constructs the tab's
                    // nested stack containing ONLY EditPreferences (see getStateFromParams in
                    // @react-navigation/core), leaving no back-history and no way to switch tabs.
                    navigation.navigate('Profile', { screen: 'EditPreferences', initial: false })
                  }}
                  activeOpacity={0.85}
                >
                  <Text style={styles.lockedCtaText}>Set preferences</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          {mainTab === 'forYou' && !forYouLocked ? (
            <>
              {forYouError ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{forYouError}</Text>
                </View>
              ) : null}
              {forYouLoading && forYouItems.length === 0 ? (
                <View style={styles.loadingBox}>
                  <ActivityIndicator size="large" color={colors.browseAccent} />
                  <Text style={styles.loadingText}>Loading...</Text>
                </View>
              ) : !forYouLoading && forYouItems.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>No venues to show yet.</Text>
                </View>
              ) : (
                <View style={styles.browseTabBody}>
                  {browseViewMode === 'list' ? (
                    <>
                      <View style={styles.sectionRow}>
                        <Text style={styles.sectionTitle}>For You</Text>
                        <View style={styles.sectionLine} />
                      </View>
                      <FlatList
                        style={styles.flexList}
                        data={forYouItems}
                        keyExtractor={(item) => String(item.venue.venue_id)}
                        renderItem={renderTrendingItem}
                        ListFooterComponent={<View style={styles.listFooterPad} />}
                        contentContainerStyle={[styles.trendingListContent, styles.browseListFabPad]}
                        showsVerticalScrollIndicator={false}
                        refreshControl={
                          <RefreshControl
                            refreshing={forYouRefreshing}
                            onRefresh={onForYouRefresh}
                            tintColor={colors.browseAccent}
                          />
                        }
                      />
                    </>
                  ) : (
                    <View style={styles.browseMapStack}>
                      <BrowseVenueMapView
                        venues={browseVenues}
                        mapRef={browseMapRef}
                        onMarkerPress={onBrowseMarkerPress}
                        onMapBackgroundPress={() => setSelectedBrowseVenue(null)}
                        selectedVenueId={selectedBrowseVenue?.venue_id}
                        userMapCoords={userMapCoords}
                        initialRegion={browseMapRegion}
                        mapViewKey={browseMapKey}
                      />
                      {selectedBrowseVenue ? (
                        <View style={[styles.browseMapPreview, { bottom: browsePreviewBottom }]} pointerEvents="box-none">
                          {renderVenueCard(selectedBrowseVenue)}
                        </View>
                      ) : null}
                    </View>
                  )}
                  <Pressable
                    style={[styles.browseFab, { bottom: fabBottom }]}
                    onPress={() => {
                      if (browseViewMode === 'map') {
                        setSelectedBrowseVenue(null)
                        setBrowseViewMode('list')
                      } else {
                        setBrowseViewMode('map')
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={browseViewMode === 'list' ? 'Show map' : 'Back to list'}
                  >
                    {browseViewMode === 'list' ? (
                      <>
                        <MapIcon size={16} color="#ffffff" strokeWidth={2} />
                        <Text style={styles.browseFabLabel}>Map</Text>
                      </>
                    ) : (
                      <>
                        <List size={16} color="#ffffff" strokeWidth={2} />
                        <Text style={styles.browseFabLabel}>List</Text>
                      </>
                    )}
                  </Pressable>
                </View>
              )}
            </>
          ) : null}

          {mainTab === 'popularLists' && (
            <View style={styles.browseMain}>
              {topListsError ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{topListsError}</Text>
                </View>
              ) : null}
              {topListsLoading && topListsSections.length === 0 ? (
                <View style={styles.loadingBox}>
                  <ActivityIndicator size="large" color={colors.browseAccent} />
                  <Text style={styles.loadingText}>Loading...</Text>
                </View>
              ) : !topListsLoading && topListsSections.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>No curated lists yet. Check back soon.</Text>
                </View>
              ) : (
                <FlatList
                  style={styles.flexList}
                  data={topListsSections}
                  keyExtractor={(section) => String(section.top_list_id)}
                  renderItem={({ item: section }) => {
                    const thumb = section.preview_venues?.[0]?.primary_photo_url
                    return (
                      <Pressable style={styles.topListCard} onPress={() => handleTopListPress(section)}>
                        <View style={styles.topListHeroWrap}>
                          {thumb ? (
                            <Image source={{ uri: thumb }} style={styles.topListHero} />
                          ) : (
                            <View style={[styles.topListHero, styles.topListHeroPh]} />
                          )}
                          <View style={styles.topListBadge}>
                            <List size={12} color={colors.textPrimary} strokeWidth={2.25} />
                            <Text style={styles.topListBadgeText}>{section.item_count}</Text>
                          </View>
                        </View>
                        <View style={styles.topListCardBody}>
                          <Text style={styles.topListTitle} numberOfLines={1}>
                            {section.title}
                          </Text>
                          <Text style={styles.topListByline}>by Brio</Text>
                        </View>
                      </Pressable>
                    )
                  }}
                  ItemSeparatorComponent={() => <View style={styles.topListCardGap} />}
                  ListFooterComponent={<View style={styles.listFooterPad} />}
                  contentContainerStyle={[styles.trendingListContent, styles.browseListFabPad]}
                  showsVerticalScrollIndicator={false}
                />
              )}
            </View>
          )}
          </View>
        </>
      )}
    </View>
  )
}

const TAB_GAP = 8

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.backgroundCanvas },
  browseMain: { flex: 1, minHeight: 0 },
  browseTabBody: { flex: 1, minHeight: 0, position: 'relative' },
  browseMapStack: { flex: 1, minHeight: 0 },
  browseMapPreview: {
    position: 'absolute',
    left: spacing.xl,
    right: spacing.xl,
    backgroundColor: colors.backgroundCanvas,
    borderRadius: borderRadius.md,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 6,
  },
  /** Figma April — pill FAB: dark bg, white label + icon */
  browseFab: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    height: 36,
    borderRadius: 999,
    backgroundColor: '#18181b',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.25,
    shadowRadius: 25,
    elevation: 8,
  },
  browseFabLabel: {
    fontSize: 12,
    fontFamily: fontFamilies.interBold,
    fontWeight: fontWeights.bold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: '#ffffff',
  },
  searchResultsInner: { flex: 1, position: 'relative', minHeight: 0 },
  searchMapShell: { flex: 1, minHeight: 320 },
  searchListContentFabPad: { paddingBottom: 72 },
  browseListFabPad: { paddingBottom: 72 },
  headerBlock: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
    gap: spacing.xl,
  },
  cityTitle: {
    fontSize: fontSizes['4xl'],
    fontFamily: fontFamilies.frauncesRegular,
    fontWeight: fontWeights.normal,
    color: colors.textPrimary,
    letterSpacing: -0.5,
    lineHeight: fontSizes['4xl'],
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  headerSearchWrap: {
    flex: 1,
    minWidth: 0,
  },
  /** Fills space below header when search mode is active */
  searchBody: {
    flex: 1,
  },
  searchFocusedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  searchFocusedInputShell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1.33,
    borderBottomColor: colors.borderSearchFocused,
    paddingBottom: 12,
    minHeight: 45.33,
    paddingRight: spacing.base,
  },
  cancelBtn: {
    justifyContent: 'center',
    paddingLeft: spacing.sm,
    marginBottom: 2,
  },
  cancelText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    fontWeight: fontWeights.medium,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  searchIdlePressable: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1.33,
    borderBottomColor: colors.borderInput,
    paddingBottom: 12,
    minHeight: 45.33,
  },
  searchIdlePressed: {
    opacity: 0.7,
  },
  searchIdlePlaceholder: {
    flex: 1,
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    fontWeight: fontWeights.medium,
    color: colors.textTag,
  },
  searchIconSlot: {
    width: 18,
    marginRight: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchField: {
    flex: 1,
    paddingVertical: 0,
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    fontWeight: fontWeights.medium,
    color: colors.textPrimary,
  },
  tabBar: {
    flexDirection: 'row',
    gap: TAB_GAP,
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: 1.33,
    borderBottomColor: colors.border,
  },
  tabBtn: {
    flex: 1,
    height: 43.17,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.33,
  },
  tabBtnActive: {
    backgroundColor: colors.backgroundDark,
    borderColor: colors.backgroundDark,
  },
  tabBtnIdle: {
    backgroundColor: colors.backgroundElevated,
    borderColor: colors.borderInput,
  },
  tabBtnText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    fontWeight: fontWeights.bold,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  tabBtnTextActive: {
    color: colors.textOnTabActive,
  },
  tabBtnTextIdle: {
    color: colors.textSecondary,
  },
  tabBtnLocked: {
    opacity: 0.45,
  },
  tabBtnTextLocked: {
    color: colors.textMuted,
  },
  trendingToggle: {
    flexDirection: 'row',
    gap: TAB_GAP,
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  trendingToggleBtn: {
    flex: 1,
    height: 36,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.33,
  },
  trendingToggleBtnActive: {
    backgroundColor: colors.backgroundDark,
    borderColor: colors.backgroundDark,
  },
  trendingToggleBtnIdle: {
    backgroundColor: colors.backgroundElevated,
    borderColor: colors.borderInput,
  },
  trendingToggleText: {
    fontSize: 9,
    fontFamily: fontFamilies.interBold,
    fontWeight: fontWeights.bold,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  trendingToggleTextActive: {
    color: colors.textOnTabActive,
  },
  trendingToggleTextIdle: {
    color: colors.textSecondary,
  },
  lockedBox: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.lg,
    padding: spacing.lg,
    borderWidth: 1.33,
    borderColor: colors.borderInput,
    backgroundColor: colors.backgroundElevated,
    alignItems: 'center',
  },
  lockedTitle: {
    fontSize: fontSizes.md,
    fontFamily: fontFamilies.interBold,
    fontWeight: fontWeights.bold,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  lockedText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  lockedCta: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.browseAccent,
  },
  lockedCtaText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interSemiBold,
    fontWeight: fontWeights.semibold,
    color: '#ffffff',
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    fontWeight: fontWeights.bold,
    letterSpacing: 1.2,
    color: colors.textPrimary,
    textTransform: 'uppercase',
  },
  sectionLine: {
    width: 48,
    height: 1,
    backgroundColor: colors.borderInput,
  },
  errorBox: {
    marginHorizontal: spacing.xl,
    marginBottom: spacing.md,
    padding: spacing.base,
    backgroundColor: 'rgba(184, 84, 80, 0.12)',
    borderRadius: borderRadius.md,
  },
  errorText: { fontSize: fontSizes.sm, color: colors.error, fontFamily: fontFamilies.inter },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    marginTop: spacing.md,
    fontSize: fontSizes.sm,
    color: colors.textMuted,
    fontFamily: fontFamilies.inter,
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  emptyText: {
    fontSize: fontSizes.base,
    color: colors.textMuted,
    fontFamily: fontFamilies.inter,
    textAlign: 'center',
  },
  searchHintBox: {
    flex: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing['2xl'],
    alignItems: 'center',
  },
  searchHintText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
  },
  searchResultsWrap: {
    flex: 1,
    minHeight: 0,
  },
  resultsCountText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    fontWeight: fontWeights.medium,
    color: colors.textPrimary,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  searchListContent: { paddingHorizontal: spacing.xl, paddingBottom: spacing['3xl'] },
  searchCompactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.base,
    minHeight: 80,
  },
  searchCompactImgWrap: {
    width: 80,
    height: 80,
    flexShrink: 0,
    backgroundColor: colors.backgroundMuted,
    overflow: 'hidden',
  },
  searchCompactImg: {
    width: 80,
    height: 80,
  },
  searchCompactImgPh: {
    backgroundColor: colors.surface,
  },
  searchCompactMid: {
    flex: 1,
    marginLeft: spacing.base,
    justifyContent: 'center',
    minHeight: 80,
    paddingRight: spacing.sm,
  },
  searchCompactNameRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  searchCompactName: {
    fontSize: fontSizes.lg,
    fontFamily: fontFamilies.frauncesRegular,
    fontWeight: fontWeights.normal,
    color: colors.textPrimary,
    lineHeight: 22.5,
    flexShrink: 1,
  },
  searchCompactHood: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.frauncesItalic,
    fontStyle: 'italic',
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  searchCompactTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: 6,
    alignItems: 'center',
  },
  // The column was 36 wide, which left the number about 15 points inside the badge's padding and
  // border. "9.7" fits in that; "9.5", "8.4" and "8.6" are a little wider and broke onto two lines.
  // 44 wide with a badge that fills it holds every rating up to "10.0", and keeps the badges the
  // same width down the list.
  searchCompactBadgeCol: {
    width: 44,
    flexShrink: 0,
    alignItems: 'stretch',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  searchCompactBadge: {
    paddingHorizontal: 4,
  },
  flexList: { flex: 1 },
  trendingListContent: { paddingHorizontal: spacing.xl, paddingBottom: spacing['3xl'] },
  trendingListEmpty: { flexGrow: 1 },
  cardRowOuter: { marginBottom: 0 },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginBottom: spacing.xl,
    minHeight: 112,
  },
  cardImageWrap: {
    width: 112,
    height: 112,
    flexShrink: 0,
    backgroundColor: colors.backgroundMuted,
    overflow: 'hidden',
  },
  cardImage: {
    width: 112,
    height: 112,
  },
  cardImagePh: {
    backgroundColor: colors.surface,
  },
  cardBody: {
    flex: 1,
    marginLeft: spacing.base,
    justifyContent: 'center',
    minHeight: 112,
    paddingVertical: 2,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardName: {
    flex: 1,
    fontSize: fontSizes['2xl'],
    fontFamily: fontFamilies.frauncesRegular,
    fontWeight: fontWeights.normal,
    color: colors.textPrimary,
    lineHeight: fontSizes['2xl'],
  },
  ratingBadge: {
    minWidth: 36,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderWidth: 1.33,
    borderColor: colors.browseAccentBorder,
    backgroundColor: colors.browseAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingBadgeText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.fraunces,
    fontWeight: fontWeights.bold,
    color: colors.textOnDark,
    letterSpacing: -0.275,
  },
  cardHood: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.frauncesItalic,
    fontStyle: 'italic',
    color: colors.textSecondary,
    marginTop: 4,
    lineHeight: 20,
  },
  cardTagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: 8,
    alignItems: 'center',
  },
  cardTag: {
    fontSize: fontSizes.micro,
    fontFamily: fontFamilies.interMedium,
    fontWeight: fontWeights.medium,
    letterSpacing: 0.5,
    color: colors.textTag,
    textTransform: 'uppercase',
  },
  listFooterPad: { height: spacing.lg },
  topListCardGap: { height: spacing.lg },
  topListCard: { borderRadius: borderRadius.lg },
  topListHeroWrap: {
    width: '100%',
    aspectRatio: 16 / 10,
    borderRadius: borderRadius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  topListHero: { width: '100%', height: '100%' },
  topListHeroPh: { backgroundColor: colors.surface },
  topListBadge: {
    position: 'absolute',
    top: spacing.sm,
    right: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
    backgroundColor: 'rgba(255,255,255,0.92)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 2,
  },
  topListBadgeText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interSemiBold,
    color: colors.textPrimary,
  },
  topListCardBody: { paddingTop: spacing.sm },
  topListTitle: {
    fontSize: fontSizes.lg,
    fontFamily: fontFamilies.frauncesSemiBold,
    color: colors.textPrimary,
  },
  topListByline: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    marginTop: 2,
  },
})
