import { useState, useEffect, useRef, useCallback } from 'react'
import { View, Text, StyleSheet, Animated } from 'react-native'
import { useRoute, useNavigation, useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { supabase } from '../lib/supabase'
import { fetchVenueById } from '../lib/venueService'
import { fetchVenueCrowdSentimentTags } from '../lib/fetchVenueCrowdSentiment'
import { addFavorite, removeFavorite, getFavoriteVenueIds } from '../utils/favorites'
import { useAuth } from '../contexts/AuthContext'
import { useTourTarget } from '../tour/TourContext'
import { subscribeReviewMutated } from '../constants/reviewMutated'
import AddToListModal from '../components/AddToListModal'
import VenueHeroGallery from '../components/VenueProfile/VenueHeroGallery'
import VenuePhotoViewer from '../components/VenueProfile/VenuePhotoViewer'
import VenueHeader from '../components/VenueProfile/VenueHeader'
import VenueActionBar from '../components/VenueProfile/VenueActionBar'
import VenueCrowdSentimentSection from '../components/VenueProfile/VenueCrowdSentimentSection'
import VenueReviewList from '../components/VenueProfile/VenueReviewList'
import PoweredByGoogle from '../components/PoweredByGoogle'
import VenueTemporarilyClosedBanner from '../components/VenueProfile/VenueTemporarilyClosedBanner'
import VenueDmShareModal from '../components/VenueProfile/VenueDmShareModal'
import { isVenueTemporarilyClosed } from '../utils/venueProfileUtils'
import { X, Share as ShareIcon, MapPinOff } from 'lucide-react-native'
import { LIST_BUILDER_ORIGIN_VENUE_PROFILE_ADD_TO_LIST } from '../constants/listBuilderOrigin'
import { colors, fontFamilies, spacing, iconSizes } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from '../components/ui/PressableScale'
import FadeInView from '../components/ui/FadeInView'
import { SkeletonBlock } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/StateViews'
import { shareVenue } from '../utils/venueShare'

// The photograph at the top of the page (VenueHeroGallery) and the bar that takes its place once
// the page has been scrolled past it.
const HERO_HEIGHT = 280
const TOP_BAR_HEIGHT = 56

const REVIEWS_PAGE_SIZE = 15

const REVIEW_SELECT =
  'venue_review_id, rating10, review_text, review_date, relative_time_description, user_id, created_at'

function reviewOrder(query) {
  return query
    .order('review_date', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
}

async function mergeReviewsWithProfiles(rows) {
  const list = rows || []
  const userIds = [...new Set(list.map((r) => r.user_id).filter(Boolean))]
  if (!userIds.length) return list
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, first_name, last_name, avatar_url')
    .in('id', userIds)
  const byId = Object.fromEntries((profiles || []).map((p) => [p.id, p]))
  return list.map((r) => ({ ...r, profile: byId[r.user_id] || null }))
}

export default function VenueProfileScreen() {
  const route = useRoute()
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const venueId = route?.params?.venueId
  // What the tour of the app (src/tour) points at on this page.
  const tourActionsTarget = useTourTarget('venue:actions')
  const tourShareTarget = useTourTarget('venue:share')

  const [venue, setVenue] = useState(null)
  const [loading, setLoading] = useState(true)
  const [venueReviews, setVenueReviews] = useState([])
  const [userReview, setUserReview] = useState(null)
  const [totalReviewCount, setTotalReviewCount] = useState(null)
  const [loadingReviews, setLoadingReviews] = useState(false)
  const [loadingMoreReviews, setLoadingMoreReviews] = useState(false)
  const [hasMoreReviews, setHasMoreReviews] = useState(false)
  const reviewsNextOffsetRef = useRef(0)
  /** The venue whose reviews are on screen, so a refresh of the same venue does not blank the list. */
  const reviewsLoadedForRef = useRef(null)
  const [favoriteVenueIds, setFavoriteVenueIds] = useState(new Set())
  const [togglingFavorite, setTogglingFavorite] = useState(null)
  const [addToListVenue, setAddToListVenue] = useState(null)
  const [photoViewerIndex, setPhotoViewerIndex] = useState(null)
  const [showDmShareModal, setShowDmShareModal] = useState(false)
  const scrollY = useRef(new Animated.Value(0)).current

  useEffect(() => {
    if (!venueId) return
    let cancelled = false
    setLoading(true)
    setVenue(null)
    // The venue and its tags do not depend on each other, so they are asked for together: the page
    // waits for the slower of the two instead of one after the other.
    Promise.all([fetchVenueById(venueId), fetchVenueCrowdSentimentTags(venueId).catch(() => [])])
      .then(([{ data, error }, crowdSentimentTags]) => {
        if (cancelled) return
        if (error || !data) {
          setVenue(null)
          setLoading(false)
          return
        }
        setVenue({ ...data, crowd_sentiment_tags: crowdSentimentTags })
        setLoading(false)
      })
      .catch(() => {
        if (cancelled) return
        setVenue(null)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [venueId])

  useEffect(() => {
    if (user?.id) {
      getFavoriteVenueIds().then((ids) => setFavoriteVenueIds(new Set(ids)))
    }
  }, [user?.id])

  const reloadReviews = useCallback(async () => {
    if (!venueId || !supabase) return
    // The first load for a venue shows "Loading reviews...". A later one (coming back to the page,
    // or after a review was written) refreshes behind the list that is already on screen.
    const firstLoad = reviewsLoadedForRef.current !== venueId
    if (firstLoad) setLoadingReviews(true)
    reviewsNextOffsetRef.current = 0

    const userReviewQuery =
      user?.id != null
        ? supabase
            .from('venue_review')
            .select(REVIEW_SELECT)
            .eq('venue_id', venueId)
            .eq('user_id', user.id)
            .limit(1)
        : Promise.resolve({ data: [], error: null })

    // The rating and tags can change when a review is written, so a later load reads them again,
    // alongside the reviews. The first load does not: the page itself is loading both right now.
    const ratingAndTags = firstLoad
      ? Promise.resolve(null)
      : Promise.all([
          supabase.from('venue').select('rating10, rating_count').eq('venue_id', venueId).maybeSingle(),
          fetchVenueCrowdSentimentTags(venueId),
        ]).catch(() => null)

    const [[{ count }, { data: rows, error: rowsError }, { data: ownRows, error: ownError }], refreshed] =
      await Promise.all([
        Promise.all([
          supabase
            .from('venue_review')
            .select('*', { count: 'exact', head: true })
            .eq('venue_id', venueId),
          reviewOrder(
            supabase.from('venue_review').select(REVIEW_SELECT).eq('venue_id', venueId)
          ).range(0, REVIEWS_PAGE_SIZE - 1),
          userReviewQuery,
        ]),
        ratingAndTags,
      ])

    if (rowsError) console.error('[VenueProfile] review fetch failed:', rowsError.message)
    if (ownError) console.error('[VenueProfile] user review fetch failed:', ownError.message)

    const total = typeof count === 'number' ? count : 0
    setTotalReviewCount(total)

    const list = rows || []
    const ownList = ownRows || []
    reviewsNextOffsetRef.current = list.length
    // The reviewers' names for the page of reviews and for the user's own review, together.
    const [merged, ownMergedList] = await Promise.all([
      mergeReviewsWithProfiles(list),
      ownList.length ? mergeReviewsWithProfiles(ownList) : Promise.resolve([]),
    ])
    setVenueReviews(merged)
    setHasMoreReviews(total > merged.length)
    setUserReview(ownMergedList[0] || null)

    if (refreshed) {
      const [{ data: venueRatings }, crowdSentimentTags] = refreshed
      setVenue((prev) => {
        if (!prev) return prev
        const base = venueRatings ? { ...prev, ...venueRatings } : prev
        return crowdSentimentTags ? { ...base, crowd_sentiment_tags: crowdSentimentTags } : base
      })
    }
    reviewsLoadedForRef.current = venueId
    setLoadingReviews(false)
  }, [venueId, user?.id])

  useFocusEffect(
    useCallback(() => {
      if (!venueId) return
      reloadReviews()
    }, [venueId, reloadReviews])
  )

  useEffect(() => {
    if (!venueId) return undefined
    return subscribeReviewMutated((payload) => {
      const mutatedId =
        payload?.venueId != null ? parseInt(String(payload.venueId), 10) : null
      if (mutatedId != null && mutatedId !== parseInt(String(venueId), 10)) return
      reloadReviews()
    })
  }, [venueId, reloadReviews])

  const loadMoreReviews = useCallback(async () => {
    if (!venueId || !supabase || loadingMoreReviews || !hasMoreReviews) return
    setLoadingMoreReviews(true)
    const from = reviewsNextOffsetRef.current
    const { data: rows, error } = await reviewOrder(
      supabase.from('venue_review').select(REVIEW_SELECT).eq('venue_id', venueId)
    ).range(from, from + REVIEWS_PAGE_SIZE - 1)
    if (error) {
      console.error('[VenueProfile] load more reviews failed:', error.message)
      setLoadingMoreReviews(false)
      return
    }
    const list = rows || []
    const merged = await mergeReviewsWithProfiles(list)
    setVenueReviews((prev) => {
      const seen = new Set(prev.map((r) => r.venue_review_id))
      const extra = merged.filter((r) => r.venue_review_id && !seen.has(r.venue_review_id))
      return [...prev, ...extra]
    })
    reviewsNextOffsetRef.current += list.length
    const total = totalReviewCount ?? 0
    setHasMoreReviews(reviewsNextOffsetRef.current < total)
    setLoadingMoreReviews(false)
  }, [venueId, loadingMoreReviews, hasMoreReviews, totalReviewCount])

  const handleToggleFavorite = async (vid) => {
    if (!user?.id) return
    setTogglingFavorite(vid)
    const isFavorited = favoriteVenueIds.has(vid)
    try {
      if (isFavorited) {
        const { error } = await removeFavorite(vid)
        if (!error) setFavoriteVenueIds((prev) => { const s = new Set(prev); s.delete(vid); return s })
      } else {
        const { error } = await addFavorite(vid)
        if (!error) setFavoriteVenueIds((prev) => new Set([...prev, vid]))
      }
    } catch (err) {
      console.error(err)
    } finally {
      setTogglingFavorite(null)
    }
  }

  const handleAddToList = (v) => {
    setAddToListVenue(v || { id: venue?.venue_id, name: venue?.name })
  }


  const openWriteReview = () => {
    if (!venue?.venue_id) return
    navigation.navigate('WriteReview', { venueId: venue.venue_id })
  }

  const openFriendProfile = (uid) => {
    if (!uid || uid === user?.id) return
    navigation.navigate('FriendProfile', { userId: uid })
  }

  const closeButton = (
    <PressableScale
      style={[styles.floatBtn, styles.closeBtn, { top: insets.top + 8 }]}
      scaleTo={pressScale.icon}
      dimTo={0.8}
      onPress={() => navigation.goBack()}
      accessibilityRole="button"
      accessibilityLabel="Close"
    >
      <X size={iconSizes.header} color={colors.textPrimary} strokeWidth={1.75} />
    </PressableScale>
  )

  if (!venueId) {
    return (
      <View style={styles.container}>
        <EmptyState icon={MapPinOff} title="No venue specified" actionLabel="Go back" onAction={() => navigation.goBack()} />
      </View>
    )
  }

  if (loading && !venue) {
    // The shape of the page while it loads, so the venue arrives into place instead of replacing
    // a spinner.
    return (
      <View style={styles.container} accessibilityRole="progressbar" accessibilityLabel="Loading venue">
        <SkeletonBlock style={styles.skeletonHero} />
        <View style={styles.skeletonBody}>
          <SkeletonBlock style={styles.skeletonTitle} />
          <SkeletonBlock style={styles.skeletonMeta} />
          <SkeletonBlock style={styles.skeletonLine} />
          <SkeletonBlock style={styles.skeletonLine} />
          <SkeletonBlock style={[styles.skeletonLine, styles.skeletonLineShort]} />
        </View>
        {closeButton}
      </View>
    )
  }

  if (!venue && !loading) {
    return (
      <View style={styles.container}>
        <EmptyState icon={MapPinOff} title="Venue not found" actionLabel="Go back" onAction={() => navigation.goBack()} />
      </View>
    )
  }

  const photos =
    Array.isArray(venue.photo_urls) && venue.photo_urls.length > 0
      ? venue.photo_urls
      : venue.primary_photo_url
        ? [venue.primary_photo_url]
        : []

  return (
    <View style={styles.container}>
      <Animated.ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
      >
        <VenueHeroGallery
          photos={photos}
          onPhotoClick={(i) => setPhotoViewerIndex(i)}
          venueName={venue.name}
          venueId={venue.venue_id}
          controlsTop={insets.top + 8}
          showShareButton={false}
        />
        <FadeInView>

        {isVenueTemporarilyClosed(venue) ? <VenueTemporarilyClosedBanner /> : null}

        <VenueHeader venue={venue} />

        <VenueActionBar
          venue={venue}
          user={user}
          onAddToList={handleAddToList}
          onReview={openWriteReview}
          onSendVenue={() => setShowDmShareModal(true)}
          onToggleFavorite={handleToggleFavorite}
          isFavorited={favoriteVenueIds.has(venue.venue_id)}
          togglingFavorite={togglingFavorite}
          hasUserReview={!!userReview}
          actionsRef={tourActionsTarget}
        />

        <VenueCrowdSentimentSection crowdSentimentTags={venue.crowd_sentiment_tags} />

        <VenueReviewList
            reviews={venueReviews}
            loading={loadingReviews}
            userReview={userReview}
            onReviewClick={openWriteReview}
            currentUserId={user?.id}
            onReviewerPress={openFriendProfile}
            hasMoreReviews={hasMoreReviews}
            loadingMoreReviews={loadingMoreReviews}
            onLoadMoreReviews={loadMoreReviews}
            totalReviewCount={totalReviewCount}
          />
        {/* Attribution belongs to the venue data that genuinely comes from the Places API --
            photo, rating, editorial summary, hours, price level -- not to the review list, where
            most rows are scraped rather than API-sourced. */}
        <PoweredByGoogle style={{ paddingHorizontal: spacing.xl, paddingBottom: spacing.md }} />
        </FadeInView>
      </Animated.ScrollView>

      {/* Once the photograph has scrolled away, a plain bar with the venue's name takes the top of
          the screen, so the page never runs under the clock and the buttons always have a ground. */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.topBar,
          {
            height: insets.top + TOP_BAR_HEIGHT,
            paddingTop: insets.top,
            opacity: scrollY.interpolate({
              inputRange: [HERO_HEIGHT - insets.top - TOP_BAR_HEIGHT - 48, HERO_HEIGHT - insets.top - TOP_BAR_HEIGHT],
              outputRange: [0, 1],
              extrapolate: 'clamp',
            }),
          },
        ]}
      >
        <Text style={styles.topBarTitle} numberOfLines={1}>
          {venue.name}
        </Text>
      </Animated.View>

      {closeButton}
      <PressableScale
        ref={tourShareTarget}
        style={[styles.floatBtn, styles.shareBtn, { top: insets.top + 8 }]}
        scaleTo={pressScale.icon}
        dimTo={0.8}
        haptic="tap"
        onPress={() => shareVenue({ venueId: venue.venue_id, venueName: venue.name })}
        accessibilityRole="button"
        accessibilityLabel="Share venue"
      >
        <ShareIcon size={iconSizes.button} color={colors.textPrimary} strokeWidth={1.75} />
      </PressableScale>

      {photoViewerIndex != null && photos.length > 0 ? (
        <VenuePhotoViewer
          photos={photos}
          initialIndex={photoViewerIndex}
          onClose={() => setPhotoViewerIndex(null)}
        />
      ) : null}

      <AddToListModal
        isOpen={!!addToListVenue}
        onClose={() => setAddToListVenue(null)}
        venueId={addToListVenue?.id}
        venueName={addToListVenue?.name}
        onAdded={() => setAddToListVenue(null)}
        onNavigateToFullCreateList={({ venueId: vid, venueName: vName }) => {
          navigation.navigate('CreateList', {
            listBuilderOrigin: LIST_BUILDER_ORIGIN_VENUE_PROFILE_ADD_TO_LIST,
            venueId: vid,
            venueName: vName,
          })
        }}
      />

      {user?.id ? (
        <VenueDmShareModal
          visible={showDmShareModal}
          venue={venue}
          onClose={() => setShowDmShareModal(false)}
          navigation={navigation}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.backgroundCanvas },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: spacing['3xl'] },
  // The two round buttons that stay at the top of the page: close, and share.
  floatBtn: {
    position: 'absolute',
    zIndex: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 3,
  },
  closeBtn: { left: spacing.base },
  shareBtn: { right: spacing.base },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 64,
    backgroundColor: colors.backgroundCanvas,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  topBarTitle: {
    fontFamily: fontFamilies.frauncesSemiBold,
    fontSize: 17,
    lineHeight: 22,
    color: colors.textPrimary,
  },
  skeletonHero: { height: HERO_HEIGHT, borderRadius: 0 },
  skeletonBody: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
  skeletonTitle: { height: 34, width: '68%', marginBottom: spacing.md },
  skeletonMeta: { height: 10, width: '46%', marginBottom: spacing.xl },
  skeletonLine: { height: 14, marginBottom: 14 },
  skeletonLineShort: { width: '58%' },
})
