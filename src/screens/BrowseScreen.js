import { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  FlatList,
  Keyboard,
  RefreshControl,
} from 'react-native'
import * as Location from 'expo-location'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Search, List, Lock, Map as MapIcon } from 'lucide-react-native'
import { colors, fontSizes, fontWeights, spacing, fontFamilies } from '../theme'
import { bm25Search } from '../lib/searchApi'
import { fetchVenuesByIds, searchVenuesByName } from '../lib/venueService'
import { getTrendingVenues, getNewVenues } from '../services/trendingVenues'
import { getBrowseForYouVenues } from '../services/browseForYou'
import { getPublishedTopListSections } from '../services/adminTopLists'
import { getUserHomeLocation } from '../services/userHomeLocation'
import { grantedDeviceLocation } from '../services/deviceLocation'
import ForYouMeter from '../components/preferences/ForYouMeter'
import { FOR_YOU_MIN_PREFERENCES, countSavedPreferences, forYouUnlock } from '../utils/forYouUnlock'
import { loadUserPreferencesForSearch } from '../services/userPreferencesForSearch'
import { useAuth } from '../contexts/AuthContext'
import { useTour, useTourStepId, useTourTarget } from '../tour/TourContext'
import BrowseVenueMapView from '../components/browse/BrowseVenueMapView'
import TrendingBadge from '../components/TrendingBadge'
import { venueCardTags } from '../utils/browseVenueTags'
import { isVenueInTrendingPool } from '../utils/venueTrending'
import { venueMicroNeighborhoodName, venueNeighborhoodLabel } from '../utils/venueNeighborhood'
import VenueRow from '../components/ui/VenueRow'
import PressableScale from '../components/ui/PressableScale'
import FadeImage from '../components/ui/FadeImage'
import FadeInView from '../components/ui/FadeInView'
import { VenueListSkeleton, SkeletonBlock } from '../components/ui/Skeleton'
import { EmptyState, ErrorNotice } from '../components/ui/StateViews'
import { haptics } from '../utils/haptics'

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
      card_tags: details.card_tags ?? r.card_tags ?? null,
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
  // For You opens at five saved preferences (utils/forYouUnlock.js).
  const forYouSavedCount = countSavedPreferences(forYouUserPreferences)
  const forYouLocked = forYouPrefsReady && !forYouUnlock(forYouSavedCount).unlocked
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
    if (!forYouUserPreferences || !forYouUnlock(countSavedPreferences(forYouUserPreferences)).unlocked) {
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
              card_tags: d?.card_tags ?? v.card_tags ?? null,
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

  const venueTags = (venue) => venueCardTags(venue)

  const renderVenueCard = (venue, options = {}) => (
    <VenueRow
      name={venue.name}
      photoUrl={venue.primary_photo_url}
      rating={formatRating10(venue)}
      neighborhood={venueNeighborhoodLabel(venue)}
      tags={venueTags(venue)}
      size={options.size || 'feature'}
      divider={options.divider !== false}
      onPress={() => handleVenuePress(venue)}
    />
  )

  const renderTrendingItem = ({ item, index }) =>
    index === 0 ? (
      <View ref={tourFirstVenueTarget} collapsable={false}>
        {renderVenueCard(item.venue)}
      </View>
    ) : (
      renderVenueCard(item.venue)
    )

  const renderSearchVenue = ({ item: venue }) => (
    <VenueRow
      name={venue.name}
      photoUrl={venue.primary_photo_url}
      rating={formatRating10(venue)}
      neighborhood={venueNeighborhoodLabel(venue)}
      tags={venueTags(venue)}
      size="compact"
      nameAccessory={isVenueInTrendingPool(venue) ? <TrendingBadge size={13} /> : null}
      onPress={() => handleVenuePress(venue)}
    />
  )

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

  // The tour of the app (src/tour): it points at What's Hot / What's New, then at the first place.
  const tour = useTour()
  const tourStepId = useTourStepId()
  const tourTrendingTarget = useTourTarget('browse:trending')
  const tourFirstVenueTarget = useTourTarget('browse:firstVenue')
  useEffect(() => {
    // Back to how Browse opens: Trending, What's Hot, as a list.
    if (tourStepId === 'browse') onTabPress('trending')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourStepId])
  const firstTrendingVenueId = activeTrendingItems[0]?.venue?.venue_id ?? null
  useEffect(() => {
    tour.set('firstVenueId', firstTrendingVenueId)
  }, [tour, firstTrendingVenueId])
  const activeTrendingLoading = activeTrendingList === 'hot' ? trendingLoading : newVenueLoading
  const activeTrendingError = activeTrendingList === 'hot' ? trendingError : newVenueError
  const activeTrendingRefreshing = activeTrendingList === 'hot' ? trendingRefreshing : newVenueRefreshing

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
                <PressableScale
                  onPress={exitSearchMode}
                  style={styles.cancelBtn}
                  hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel search"
                >
                  <Text style={styles.cancelText}>Cancel</Text>
                </PressableScale>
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
          <ErrorNotice message={error} style={styles.errorBox} />

          {loading ? (
            <View style={styles.searchLoading}>
              <SkeletonBlock style={styles.searchLoadingCount} />
              <VenueListSkeleton count={6} imageWidth={68} imageHeight={76} />
            </View>
          ) : showSearchResults ? (
            venues.length === 0 ? (
              <EmptyState icon={Search} title="No venues found" message="Try different keywords." />
            ) : (
              <FadeInView style={styles.searchResultsWrap}>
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
                  <PressableScale
                    haptic="tap"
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
                  </PressableScale>
                </View>
              </FadeInView>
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
                <PressableScale
                  key={t.id}
                  style={[
                    styles.tabBtn,
                    active ? styles.tabBtnActive : styles.tabBtnIdle,
                  ]}
                  onPress={() => {
                    if (!active) haptics.selection()
                    onTabPress(t.id)
                  }}
                  dimTo={active ? 1 : 0.7}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={locked ? `${t.label}, locked` : t.label}
                >
                  <Text
                    style={[
                      styles.tabBtnText,
                      active ? styles.tabBtnTextActive : styles.tabBtnTextIdle,
                      locked && !active ? styles.tabBtnTextLocked : null,
                    ]}
                  >
                    {t.label}
                  </Text>
                </PressableScale>
              )
            })}
          </View>

          <View style={styles.browseMain}>
          <ErrorNotice message={error} style={styles.errorBox} />

          {mainTab === 'trending' && (
            <View style={styles.browseTabBody}>
              <View style={styles.trendingToggle} ref={tourTrendingTarget} collapsable={false}>
                <PressableScale
                  style={styles.trendingToggleBtn}
                  onPress={() => {
                    if (activeTrendingList !== 'hot') haptics.selection()
                    setActiveTrendingList('hot')
                    setSelectedBrowseVenue(null)
                  }}
                  dimTo={0.6}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: activeTrendingList === 'hot' }}
                >
                  <Text
                    style={[
                      styles.trendingToggleText,
                      activeTrendingList === 'hot' ? styles.trendingToggleTextActive : styles.trendingToggleTextIdle,
                    ]}
                  >
                    What&apos;s Hot
                  </Text>
                  {activeTrendingList === 'hot' ? <View style={styles.trendingToggleRule} /> : null}
                </PressableScale>
                <PressableScale
                  style={styles.trendingToggleBtn}
                  onPress={() => {
                    if (activeTrendingList !== 'new') haptics.selection()
                    setActiveTrendingList('new')
                    setSelectedBrowseVenue(null)
                  }}
                  dimTo={0.6}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: activeTrendingList === 'new' }}
                >
                  <Text
                    style={[
                      styles.trendingToggleText,
                      activeTrendingList === 'new' ? styles.trendingToggleTextActive : styles.trendingToggleTextIdle,
                    ]}
                  >
                    What&apos;s New
                  </Text>
                  {activeTrendingList === 'new' ? <View style={styles.trendingToggleRule} /> : null}
                </PressableScale>
                <View style={styles.trendingToggleLine} />
              </View>

              <ErrorNotice message={activeTrendingError} style={styles.errorBox} />

              {browseViewMode === 'list' ? (
                <>
                  <FlatList
                    key={activeTrendingList}
                    style={styles.flexList}
                    data={activeTrendingItems}
                    keyExtractor={(item) => String(item.venue.venue_id)}
                    renderItem={renderTrendingItem}
                    ListEmptyComponent={
                      activeTrendingLoading ? (
                        <VenueListSkeleton count={5} />
                      ) : (
                        <EmptyState
                          title={activeTrendingList === 'hot' ? 'Nothing trending yet' : 'Nothing new yet'}
                          message={
                            activeTrendingList === 'hot'
                              ? 'No trending data yet. Run the scraper to populate mentions.'
                              : 'No new spots added recently.'
                          }
                        />
                      )
                    }
                    ListFooterComponent={<View style={styles.listFooterPad} />}
                    contentContainerStyle={[
                      styles.trendingListContent,
                      styles.browseListFabPad,
                      activeTrendingItems.length === 0 && !activeTrendingLoading ? styles.trendingListEmpty : null,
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
                    <FadeInView
                      key={String(selectedBrowseVenue.venue_id)}
                      rise={10}
                      style={[styles.browseMapPreview, { bottom: browsePreviewBottom }]}
                      pointerEvents="box-none"
                    >
                      {renderVenueCard(selectedBrowseVenue, { size: 'compact', divider: false })}
                    </FadeInView>
                  ) : null}
                </View>
              )}
              <PressableScale
                haptic="tap"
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
              </PressableScale>
            </View>
          )}

          {mainTab === 'forYou' && forYouLocked ? (
            <FadeInView style={styles.lockedBox}>
              <View style={styles.lockedIcon}>
                <Lock size={20} color={colors.textSecondary} strokeWidth={1.5} />
              </View>
              <Text style={styles.lockedTitle}>
                {forYouSavedCount > 0 ? 'Almost there' : 'Make For You yours'}
              </Text>
              <Text style={styles.lockedText}>
                {!user?.id
                  ? 'Sign in and select your preferences to unlock personalized recommendations.'
                  : forYouSavedCount > 0
                    ? `Add ${forYouUnlock(forYouSavedCount).remaining} more to your preferences and this tab fills with places chosen around your taste, near your home.`
                    : `Pick ${FOR_YOU_MIN_PREFERENCES} or more things you love (cuisines, drinks, the kind of night) and this tab fills with places chosen around them, near your home.`}
              </Text>
              {user?.id ? <ForYouMeter count={forYouSavedCount} align="center" style={styles.lockedMeter} /> : null}
              {user?.id ? (
                <PressableScale
                  haptic="tap"
                  style={styles.lockedCta}
                  accessibilityRole="button"
                  onPress={() => {
                    // initial: false ensures the Profile tab's own stack is built starting from its
                    // real default screen (ProfileMain) when it hasn't been visited yet, with
                    // EditPreferences pushed on top - otherwise React Navigation constructs the tab's
                    // nested stack containing ONLY EditPreferences (see getStateFromParams in
                    // @react-navigation/core), leaving no back-history and no way to switch tabs.
                    navigation.navigate('Profile', { screen: 'EditPreferences', initial: false })
                  }}
                >
                  <Text style={styles.lockedCtaText}>{forYouSavedCount > 0 ? 'Add preferences' : 'Choose preferences'}</Text>
                </PressableScale>
              ) : null}
            </FadeInView>
          ) : null}

          {mainTab === 'forYou' && !forYouLocked ? (
            <>
              <ErrorNotice message={forYouError} style={styles.errorBox} />
              {forYouLoading && forYouItems.length === 0 ? (
                <VenueListSkeleton count={5} style={styles.skeletonPad} />
              ) : !forYouLoading && forYouItems.length === 0 ? (
                <EmptyState title="Nothing here yet" message="No venues to show yet." />
              ) : (
                <View style={styles.browseTabBody}>
                  {browseViewMode === 'list' ? (
                    <>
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
                        <FadeInView
                          key={String(selectedBrowseVenue.venue_id)}
                          rise={10}
                          style={[styles.browseMapPreview, { bottom: browsePreviewBottom }]}
                          pointerEvents="box-none"
                        >
                          {renderVenueCard(selectedBrowseVenue, { size: 'compact', divider: false })}
                        </FadeInView>
                      ) : null}
                    </View>
                  )}
                  <PressableScale
                    haptic="tap"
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
                  </PressableScale>
                </View>
              )}
            </>
          ) : null}

          {mainTab === 'popularLists' && (
            <View style={styles.browseMain}>
              <ErrorNotice message={topListsError} style={styles.errorBox} />
              {topListsLoading && topListsSections.length === 0 ? (
                <View style={styles.skeletonPad}>
                  <SkeletonBlock style={styles.topListSkeletonHero} />
                  <SkeletonBlock style={styles.topListSkeletonTitle} />
                  <SkeletonBlock style={styles.topListSkeletonHero} />
                  <SkeletonBlock style={styles.topListSkeletonTitle} />
                </View>
              ) : !topListsLoading && topListsSections.length === 0 ? (
                <EmptyState title="No curated lists yet" message="Check back soon." />
              ) : (
                <FlatList
                  style={styles.flexList}
                  data={topListsSections}
                  keyExtractor={(section) => String(section.top_list_id)}
                  renderItem={({ item: section }) => {
                    const thumb = section.preview_venues?.[0]?.primary_photo_url
                    return (
                      <PressableScale
                        scaleTo={0.985}
                        dimTo={0.92}
                        style={styles.topListCard}
                        onPress={() => handleTopListPress(section)}
                        accessibilityRole="button"
                        accessibilityLabel={`${section.title}, ${section.item_count} places, by Brio`}
                      >
                        <FadeImage uri={thumb} style={styles.topListHeroWrap} iconSize={28} />
                        <View style={styles.topListCardBody}>
                          <View style={styles.topListTitleCol}>
                            <Text style={styles.topListTitle} numberOfLines={2}>
                              {section.title}
                            </Text>
                            <Text style={styles.topListByline}>by Brio</Text>
                          </View>
                          <View style={styles.topListBadge}>
                            <List size={12} color={colors.textSecondary} strokeWidth={2} />
                            <Text style={styles.topListBadgeText}>{section.item_count}</Text>
                          </View>
                        </View>
                      </PressableScale>
                    )
                  }}
                  ItemSeparatorComponent={() => <View style={styles.topListCardGap} />}
                  ListFooterComponent={<View style={styles.listFooterPad} />}
                  contentContainerStyle={[styles.trendingListContent, styles.topListsContent, styles.browseListFabPad]}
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
  // The venue picked on the map: the same row as the lists, on a plain panel.
  browseMapPreview: {
    position: 'absolute',
    left: spacing.base,
    right: spacing.base,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.backgroundElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 5,
  },
  /** Figma April — pill FAB: dark bg, white label + icon */
  browseFab: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    height: 40,
    borderRadius: 999,
    backgroundColor: colors.backgroundDark,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 6,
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
  searchListContentFabPad: { paddingBottom: 76 },
  browseListFabPad: { paddingBottom: 76 },
  headerBlock: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
    gap: spacing.lg,
  },
  cityTitle: {
    fontSize: fontSizes['4xl'],
    fontFamily: fontFamilies.frauncesRegular,
    fontWeight: fontWeights.normal,
    color: colors.textPrimary,
    letterSpacing: -0.5,
    lineHeight: 42,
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
    borderBottomWidth: 1,
    borderBottomColor: colors.textPrimary,
    paddingBottom: 12,
    minHeight: 46,
    paddingRight: spacing.base,
  },
  cancelBtn: {
    justifyContent: 'center',
    paddingLeft: spacing.md,
    minHeight: 44,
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
    borderBottomWidth: 1,
    borderBottomColor: colors.borderInput,
    paddingBottom: 12,
    minHeight: 46,
  },
  searchIdlePressed: {
    opacity: 0.6,
  },
  searchIdlePlaceholder: {
    flex: 1,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.inter,
    color: colors.textTag,
  },
  searchIconSlot: {
    width: 18,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchField: {
    flex: 1,
    paddingVertical: 0,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
  },
  tabBar: {
    flexDirection: 'row',
    gap: TAB_GAP,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
  },
  tabBtn: {
    flex: 1,
    height: 44,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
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
  tabBtnTextLocked: {
    color: colors.textMuted,
  },
  // What's Hot / What's New: a second level, so it is lighter than the tabs above it. Words with a
  // rule under the chosen one, and a hairline running out to the edge.
  trendingToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xl,
    paddingHorizontal: spacing.xl,
  },
  trendingToggleBtn: {
    height: 44,
    justifyContent: 'center',
  },
  trendingToggleText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    fontWeight: fontWeights.bold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  trendingToggleTextActive: {
    color: colors.textPrimary,
  },
  trendingToggleTextIdle: {
    color: colors.textSecondary,
  },
  trendingToggleRule: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 8,
    height: 2,
    backgroundColor: colors.browseAccent,
  },
  trendingToggleLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderInput,
  },
  lockedBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing['2xl'],
    paddingBottom: spacing['3xl'],
  },
  lockedIcon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderInput,
    marginBottom: spacing.base,
  },
  lockedTitle: {
    fontSize: fontSizes.xl,
    lineHeight: 26,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  lockedText: {
    maxWidth: 300,
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    lineHeight: 21,
    textAlign: 'center',
  },
  lockedMeter: { width: 220, marginTop: spacing.lg },
  lockedCta: {
    marginTop: spacing.lg,
    minHeight: 44,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
  },
  lockedCtaText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    fontWeight: fontWeights.bold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: '#ffffff',
  },
  errorBox: {
    marginHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  skeletonPad: { paddingHorizontal: spacing.xl },
  searchLoading: { flex: 1, paddingHorizontal: spacing.xl },
  searchLoadingCount: { height: 10, width: 76, marginBottom: spacing.sm },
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
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    fontWeight: fontWeights.bold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    paddingHorizontal: spacing.xl,
  },
  searchListContent: { paddingHorizontal: spacing.xl, paddingBottom: spacing['3xl'] },
  flexList: { flex: 1 },
  trendingListContent: { paddingHorizontal: spacing.xl, paddingBottom: spacing['3xl'] },
  trendingListEmpty: { flexGrow: 1 },
  listFooterPad: { height: spacing.lg },
  topListsContent: { paddingTop: spacing.xs },
  topListCardGap: { height: spacing.xl },
  topListCard: {},
  topListHeroWrap: {
    width: '100%',
    aspectRatio: 3 / 2,
  },
  topListSkeletonHero: { width: '100%', aspectRatio: 3 / 2, marginTop: spacing.xs },
  topListSkeletonTitle: { height: 20, width: '55%', marginTop: spacing.md, marginBottom: spacing.xl },
  topListCardBody: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingTop: spacing.md,
  },
  topListTitleCol: { flex: 1, minWidth: 0 },
  topListTitle: {
    fontSize: 22,
    lineHeight: 27,
    letterSpacing: -0.2,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
  },
  topListByline: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: fontFamilies.frauncesItalic,
    color: colors.textSecondary,
    marginTop: 3,
  },
  topListBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 26,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderInput,
  },
  topListBadgeText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interSemiBold,
    color: colors.textSecondary,
  },
})
