import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  Alert,
} from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../contexts/AuthContext'
import { useTourStepId, useTourTarget } from '../tour/TourContext'
import { supabase } from '../lib/supabase'
import { PUBLIC_PROFILE_COLUMNS } from '../services/myProfile'
import { getUserFavorites } from '../utils/favorites'
import { getUserLists } from '../utils/venueLists'
import {
  VENUE_MICRO_NEIGHBORHOOD_SELECT,
  venueMicroNeighborhoodName,
  venueNeighborhoodLabel,
} from '../utils/venueNeighborhood'
import { getUserTopTenVenues, getUserTopTenEligibility } from '../services/userTopTen'
import { getFollowCounts } from '../services/follows'
import TrendingVenueRow from '../components/TrendingVenueRow'
import { ChevronRight, Plus, Settings } from 'lucide-react-native'
import { colors, fontSizes, fontFamilies, spacing, pressScale } from '../theme'
import PressableScale from '../components/ui/PressableScale'
import FadeImage from '../components/ui/FadeImage'
import FadeInView from '../components/ui/FadeInView'
import RatingBadge from '../components/ui/RatingBadge'
import VenueRow from '../components/ui/VenueRow'
import { EmptyState, LoadingState } from '../components/ui/StateViews'
import { haptics } from '../utils/haptics'
import { WRITE_REVIEW_ORIGIN } from '../navigation/writeReviewOrigin'
import { LIST_BUILDER_ORIGIN_PROFILE } from '../constants/listBuilderOrigin'
import ProfilePhotoViewerModal from '../components/ProfilePhotoViewerModal'
import ProfileReviewEngagementRow from '../components/ProfileReviewEngagementRow'
import { pickAndUploadProfileAvatar, removeAvatar } from '../services/profileAvatar'
import { useProfileReviewEngagement } from '../hooks/useProfileReviewEngagement'
import { subscribeReviewMutated } from '../constants/reviewMutated'

const TABS = ['reviews', 'lists', 'saved']

function deriveHandle(displayName) {
  if (!displayName || !displayName.trim()) return null
  const parts = displayName.trim().split(/\s+/)
  const first = (parts[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const last = parts.length > 1 ? (parts[1] || '').charAt(0).toLowerCase() : ''
  return first && first + last ? `@${first}${last}` : null
}

/** Prefer saved username; otherwise synthetic @firstnamel from display name */
function resolveProfileHandle(profile, displayName) {
  const u = profile?.username != null ? String(profile.username).trim() : ''
  if (u) {
    const clean = u.replace(/^@/, '').toLowerCase()
    if (clean) return `@${clean}`
  }
  return deriveHandle(displayName)
}

function formatRelativeCaps(dateStr) {
  if (!dateStr) return 'RECENTLY'
  const d = new Date(dateStr)
  if (Number.isNaN(d.getTime())) return 'RECENTLY'
  const now = new Date()
  const diffMs = now - d
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000))
  if (days < 1) return 'TODAY'
  if (days === 1) return 'YESTERDAY'
  if (days < 7) return `${days} DAYS AGO`
  if (days < 30) return `${Math.floor(days / 7)} WEEKS AGO`
  if (days < 365) return `${Math.floor(days / 30)} MO AGO`
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toUpperCase()
}

/** Figma 63:629 — "Lakeview • 3 weeks ago" */
function formatRelativeSentence(dateStr) {
  if (!dateStr) return 'recently'
  const d = new Date(dateStr)
  if (Number.isNaN(d.getTime())) return 'recently'
  const now = new Date()
  const diffMs = now - d
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000))
  if (days < 1) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  if (days < 30) return `${Math.floor(days / 7)} weeks ago`
  if (days < 365) return `${Math.floor(days / 30)} months ago`
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
}

export default function ProfileScreen() {
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const [profile, setProfile] = useState(null)
  const [activeTab, setActiveTab] = useState('reviews')
  const [loading, setLoading] = useState(true)
  const [favorites, setFavorites] = useState([])
  const [lists, setLists] = useState([])
  const [myReviews, setMyReviews] = useState([])
  const [topTen, setTopTen] = useState([])
  const [topTenEligibility, setTopTenEligibility] = useState({
    total_reviewed_count: 0,
    has_unlocked_top_five: false,
    has_unlocked_top_ten: false,
  })
  const [followCounts, setFollowCounts] = useState({ followers: 0, following: 0 })
  const topFive = useMemo(() => topTen.slice(0, 5), [topTen])
  const profileRef = useRef(null)
  profileRef.current = profile
  const scrollRef = useRef(null)
  const scrollYTracked = useRef(0)
  const tabChangeScrollLockRef = useRef(null)
  const [tabsLayoutY, setTabsLayoutY] = useState(0)

  // The tour of the app (src/tour) points at the Lists and Saved tabs, and opens each as it does.
  const tourStepId = useTourStepId()
  const tourTabsTarget = useTourTarget('profile:tabs')
  useEffect(() => {
    const tab = tourStepId === 'profile-lists' ? 'lists' : tourStepId === 'profile-saved' ? 'saved' : null
    if (!tab) return
    setActiveTab(tab)
    // The tabs near the top, so the lists or saved places under them are in view.
    scrollRef.current?.scrollTo({ y: Math.max(0, tabsLayoutY - 24), animated: false })
  }, [tourStepId, tabsLayoutY])
  const [photoViewerVisible, setPhotoViewerVisible] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)

  const loadProfile = useCallback(async () => {
    if (!user?.id) return
    const showSpinner = !profileRef.current
    if (showSpinner) setLoading(true)
    try {
      const [profileRes, favRes, listsRes, reviewsRes, topTenRes, eligRes, countsRes] = await Promise.all([
        supabase.from('profiles').select(PUBLIC_PROFILE_COLUMNS).eq('id', user.id).single(),
        getUserFavorites(),
        getUserLists(),
        supabase
          .from('venue_review')
          .select(
            `
          venue_review_id,
          rating10,
          review_text,
          review_date,
          created_at,
          venue_id,
          venue:venue_id (venue_id, name, neighborhood_name, ${VENUE_MICRO_NEIGHBORHOOD_SELECT})
        `
          )
          .eq('user_id', user.id)
          .order('review_date', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .limit(50),
        getUserTopTenVenues(user.id),
        getUserTopTenEligibility(user.id),
        getFollowCounts(user.id),
      ])
      if (profileRes.data) setProfile(profileRes.data)
      if (favRes.data) setFavorites(favRes.data)
      if (listsRes.data) setLists(listsRes.data)
      if (reviewsRes.data) setMyReviews(reviewsRes.data)
      if (topTenRes) setTopTen(topTenRes)
      if (eligRes) setTopTenEligibility(eligRes)
      if (countsRes) setFollowCounts(countsRes)
    } catch (e) {
      console.error(e)
    } finally {
      if (showSpinner) setLoading(false)
    }
  }, [user?.id])

  useFocusEffect(
    useCallback(() => {
      if (user?.id) loadProfile()
    }, [user?.id, loadProfile])
  )

  useEffect(() => {
    if (!user?.id) return undefined
    return subscribeReviewMutated(() => {
      loadProfile()
    })
  }, [user?.id, loadProfile])

  const displayName = profile?.first_name
    ? [profile.first_name, profile.last_name].filter(Boolean).join(' ')
    : user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User'

  const handle = resolveProfileHandle(profile, displayName)

  const handleVenuePress = (venue) => {
    const root = navigation.getParent()?.getParent?.()
    root?.navigate?.('VenueProfile', { venueId: venue?.venue_id })
  }

  const handleWriteReview = () => {
    const root = navigation.getParent()?.getParent()
    root?.navigate('WriteReview', { origin: WRITE_REVIEW_ORIGIN.PROFILE })
  }

  const handleEditProfile = () => {
    navigation.navigate('EditProfile')
  }

  const handleOpenSettings = () => {
    navigation.navigate('Settings')
  }

  const handleListPress = (list) => {
    navigation.navigate('ListDetail', { listId: list.list_id })
  }

  const rootNav = () => navigation.getParent()?.getParent?.()

  const openReviewedVenuesList = () => {
    if (!user?.id) return
    rootNav()?.navigate?.('ReviewedVenuesList', { userId: user.id })
  }

  const openFollowers = () => {
    if (!user?.id) return
    rootNav()?.navigate?.('FollowList', { userId: user.id, mode: 'followers' })
  }

  const openFollowing = () => {
    if (!user?.id) return
    rootNav()?.navigate?.('FollowList', { userId: user.id, mode: 'following' })
  }

  const handleProfileTabChange = useCallback((tab) => {
    tabChangeScrollLockRef.current = scrollYTracked.current
    setActiveTab(tab)
  }, [])

  useLayoutEffect(() => {
    const y = tabChangeScrollLockRef.current
    if (y == null) return
    tabChangeScrollLockRef.current = null
    scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: false })
  }, [activeTab])

  const scrollToReviews = () => {
    setActiveTab('reviews')
    setTimeout(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, tabsLayoutY - 12), animated: true })
    }, 100)
  }

  const openSocialReview = (reviewId) => {
    rootNav()?.navigate?.('SocialReviewDetail', { reviewId })
  }

  const {
    engagementLoading,
    likeCounts,
    commentCounts,
    likedIds,
    toggleLike,
    countFromMap,
    likedFromSet,
  } = useProfileReviewEngagement(myReviews, user?.id)

  const handleViewerChangePhoto = useCallback(async () => {
    if (!user?.id) return
    setAvatarBusy(true)
    try {
      const res = await pickAndUploadProfileAvatar(user.id)
      if (res.error === 'PERMISSION_DENIED') {
        Alert.alert('Permission needed', 'Allow photo library access to set your profile picture.')
        return
      }
      if (res.error === 'CANCELLED') return
      if (res.success && res.avatarUrl) {
        setProfile((p) => (p ? { ...p, avatar_url: res.avatarUrl } : p))
      } else {
        Alert.alert('Upload failed', res.error || 'Please try again.')
      }
    } finally {
      setAvatarBusy(false)
    }
  }, [user?.id])

  const handleViewerRemovePhoto = useCallback(() => {
    if (!user?.id || avatarBusy) return
    Alert.alert('Remove profile photo', 'Your profile will show your initial instead.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setAvatarBusy(true)
          try {
            const res = await removeAvatar(user.id)
            if (res.success) setProfile((p) => (p ? { ...p, avatar_url: null } : p))
            else Alert.alert('Could not remove', res.error || 'Please try again.')
          } finally {
            setAvatarBusy(false)
          }
        },
      },
    ])
  }, [user?.id, avatarBusy])

  if (loading && !profile) {
    return <LoadingState style={styles.center} />
  }

  return (
    <>
    {/* The status bar area belongs to the screen, not the scrolling page, so the page never slides under the clock. */}
    <View style={[styles.container, { paddingTop: insets.top }]}>
    <FadeInView style={styles.scroll}>
    <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      onScroll={(e) => {
        scrollYTracked.current = e.nativeEvent.contentOffset.y
      }}
      contentContainerStyle={[
        styles.content,
        { paddingTop: Math.max(spacing.lg, insets.top) + spacing.md - insets.top },
      ]}
    >
      <View style={styles.profileHeader}>
        <View style={styles.identityTopRow}>
          <PressableScale
            onPress={() => setPhotoViewerVisible(true)}
            style={styles.avatarWrapper}
            dimTo={0.9}
            accessibilityRole="button"
            accessibilityLabel="View profile photo"
          >
            <View style={styles.avatarPlaceholder}>
              {profile?.avatar_url ? (
                <Image source={{ uri: profile.avatar_url }} style={styles.avatar} resizeMode="cover" />
              ) : (
                <Text style={styles.avatarText}>{(displayName || '?')[0]}</Text>
              )}
            </View>
            <View style={styles.avatarAddBadge} pointerEvents="none">
              <Plus size={14} color={colors.textOnDark} strokeWidth={2.5} />
            </View>
          </PressableScale>
          <PressableScale
            style={styles.gearBtn}
            onPress={handleOpenSettings}
            scaleTo={pressScale.icon}
            dimTo={0.6}
            accessibilityRole="button"
            accessibilityLabel="Settings"
          >
            <Settings size={22} color={colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        </View>
        <Text style={styles.displayName} accessibilityRole="header">
          {displayName}
        </Text>
        {handle ? <Text style={styles.handle}>{handle}</Text> : null}

        <View style={styles.stats}>
          <PressableScale
            style={[styles.statCell, styles.statCellDivider]}
            onPress={openFollowers}
            dimTo={0.6}
            accessibilityRole="button"
            accessibilityLabel={`${followCounts.followers} Followers`}
          >
            <Text style={styles.statValue}>{followCounts.followers}</Text>
            <Text style={styles.statLabel}>Followers</Text>
          </PressableScale>
          <PressableScale
            style={[styles.statCell, styles.statCellDivider]}
            onPress={openFollowing}
            dimTo={0.6}
            accessibilityRole="button"
            accessibilityLabel={`${followCounts.following} Following`}
          >
            <Text style={styles.statValue}>{followCounts.following}</Text>
            <Text style={styles.statLabel}>Following</Text>
          </PressableScale>
          <PressableScale
            style={styles.statCell}
            onPress={scrollToReviews}
            dimTo={0.6}
            accessibilityRole="button"
            accessibilityLabel={`${myReviews.length} Reviews`}
          >
            <Text style={styles.statValue}>{myReviews.length}</Text>
            <Text style={styles.statLabel}>Reviews</Text>
          </PressableScale>
        </View>

        <View style={styles.actionRow}>
          <PressableScale style={styles.primaryBtn} onPress={handleWriteReview} accessibilityRole="button">
            <Text style={styles.primaryBtnText}>Write review</Text>
          </PressableScale>
          <PressableScale style={styles.secondaryBtn} onPress={handleEditProfile} accessibilityRole="button">
            <Text style={styles.secondaryBtnText}>Edit profile</Text>
          </PressableScale>
        </View>
      </View>

      {/* Figma AppLayout 63:565 — Top 5 */}
      <View style={styles.top5Section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            Top 5
          </Text>
          {topTenEligibility.has_unlocked_top_five && topTen.length > 5 ? (
            <PressableScale
              style={styles.viewAllBtn}
              onPress={openReviewedVenuesList}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="View all"
            >
              <Text style={styles.viewAllText}>View all</Text>
              <ChevronRight size={14} color={colors.browseAccent} strokeWidth={2} />
            </PressableScale>
          ) : null}
        </View>
        {!topTenEligibility.has_unlocked_top_five ? (
          <View style={styles.top5Locked}>
            <Text style={styles.sectionNote}>Review more venues to unlock your Top 5</Text>
            <PressableScale style={styles.top5LockedCta} onPress={handleWriteReview} accessibilityRole="button">
              <Text style={styles.viewAllText}>Write a review</Text>
            </PressableScale>
          </View>
        ) : topFive.length === 0 ? (
          <Text style={styles.sectionNote}>No venues yet.</Text>
        ) : (
          <View style={styles.top5List}>
            {topFive.map((row, i) => (
              <VenueRow
                key={row.venue_id}
                name={row.venue_name}
                photoUrl={row.primary_photo_url}
                rating={row.user_score.toFixed(1)}
                neighborhood={venueNeighborhoodLabel(row)}
                size="compact"
                divider={i < topFive.length - 1}
                onPress={() => handleVenuePress({ venue_id: row.venue_id })}
              />
            ))}
          </View>
        )}
      </View>

      <View
        ref={tourTabsTarget}
        collapsable={false}
        style={styles.tabBar}
        onLayout={(e) => setTabsLayoutY(e.nativeEvent.layout.y)}
        accessibilityRole="tablist"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab
          return (
            <PressableScale
              key={tab}
              style={[styles.tabBtn, active ? styles.tabBtnActive : styles.tabBtnIdle]}
              onPress={() => {
                if (!active) haptics.selection()
                handleProfileTabChange(tab)
              }}
              dimTo={active ? 1 : 0.7}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={tab}
            >
              <Text style={[styles.tabBtnText, active ? styles.tabBtnTextActive : styles.tabBtnTextIdle]}>
                {tab.toUpperCase()}
              </Text>
            </PressableScale>
          )
        })}
      </View>

      <View style={styles.tabContent}>
        {activeTab === 'reviews' && (
          <View style={styles.section}>
            {myReviews.length === 0 ? (
              <EmptyState message="No reviews yet." style={styles.tabEmpty} />
            ) : (
              myReviews.map((r) => {
                const venue = Array.isArray(r.venue) ? r.venue[0] : r.venue
                const venueName = venue?.name || 'Venue'
                const hood = venue?.neighborhood_name
                const rel = formatRelativeSentence(r.review_date || r.created_at)
                // A micro neighborhood is stored as it should read; the community area is stored in capitals.
                const hoodLabel =
                  venueMicroNeighborhoodName(venue) ||
                  (hood
                    ? String(hood).replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase())
                    : null)
                const meta = [hoodLabel, rel].filter(Boolean).join(' • ')
                return (
                  <View key={r.venue_review_id} style={styles.reviewItem}>
                    <View style={styles.reviewHeaderRow}>
                      <PressableScale
                        style={styles.reviewTitleblock}
                        scaleTo={pressScale.card}
                        onPress={() => handleVenuePress(venue)}
                        accessibilityRole="button"
                      >
                        <Text style={styles.reviewVenueName} numberOfLines={2}>
                          {venueName}
                        </Text>
                        {meta ? <Text style={styles.reviewMetaCaps}>{meta}</Text> : null}
                      </PressableScale>
                      {r.rating10 != null && (
                        <RatingBadge value={Number(r.rating10).toFixed(1)} size="md" style={styles.reviewBadge} />
                      )}
                    </View>
                    <PressableScale
                      scaleTo={pressScale.card}
                      onPress={() => openSocialReview(r.venue_review_id)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.reviewBody} numberOfLines={6}>
                        {r.review_text || '—'}
                      </Text>
                    </PressableScale>
                    <ProfileReviewEngagementRow
                      likeCount={countFromMap(likeCounts, r.venue_review_id)}
                      commentCount={countFromMap(commentCounts, r.venue_review_id)}
                      liked={likedFromSet(likedIds, r.venue_review_id)}
                      loading={engagementLoading}
                      onLike={() => toggleLike(r.venue_review_id)}
                      onCommentPress={() => openSocialReview(r.venue_review_id)}
                      currentUserId={user?.id}
                    />
                  </View>
                )
              })
            )}
          </View>
        )}
        {activeTab === 'lists' && (
          <View style={styles.section}>
            <PressableScale
              style={styles.listRow}
              scaleTo={pressScale.card}
              dimTo={0.9}
              onPress={() =>
                navigation.navigate('CreateList', { listBuilderOrigin: LIST_BUILDER_ORIGIN_PROFILE })
              }
              accessibilityRole="button"
            >
              <View style={styles.listCreateIcon}>
                <Plus size={20} color={colors.textOnDark} strokeWidth={1.75} />
              </View>
              <View style={styles.listRowBody}>
                <Text style={styles.listName}>Create New List</Text>
                <Text style={styles.listMeta}>START ORGANIZING YOUR FAVORITES</Text>
              </View>
              <ChevronRight size={18} color={colors.textMuted} strokeWidth={1.75} />
            </PressableScale>
            {lists.length === 0 ? (
              <EmptyState message="No lists yet." style={styles.tabEmpty} />
            ) : (
              lists.map((list) => {
                const pv = list.preview_venues?.[0]
                const thumb = pv?.primary_photo_url
                const n = list.item_count ?? 0
                return (
                  <PressableScale
                    key={list.list_id}
                    style={styles.listRow}
                    scaleTo={pressScale.card}
                    dimTo={0.9}
                    onPress={() => handleListPress(list)}
                    accessibilityRole="button"
                  >
                    <FadeImage uri={thumb} style={styles.listThumb} iconSize={18} />
                    <View style={styles.listRowBody}>
                      <Text style={styles.listName} numberOfLines={1}>
                        {list.list_name}
                      </Text>
                      <Text style={styles.listMeta}>
                        {`${n} ${n === 1 ? 'PLACE' : 'PLACES'}`}
                        {list.updated_at ? ` · ${formatRelativeCaps(list.updated_at)}` : ''}
                      </Text>
                    </View>
                    <ChevronRight size={18} color={colors.textMuted} strokeWidth={1.75} />
                  </PressableScale>
                )
              })
            )}
          </View>
        )}
        {activeTab === 'saved' && (
          <View style={styles.section}>
            {favorites.length === 0 ? (
              <EmptyState message="No saved venues." style={styles.tabEmpty} />
            ) : (
              favorites.map((f) => (
                <TrendingVenueRow
                  key={f.venue_id}
                  venue={f.venue}
                  onPress={() => handleVenuePress(f.venue)}
                />
              ))
            )}
          </View>
        )}
      </View>
    </ScrollView>
    </FadeInView>
    </View>
    <ProfilePhotoViewerModal
      visible={photoViewerVisible}
      onClose={() => setPhotoViewerVisible(false)}
      avatarUrl={profile?.avatar_url}
      initialLetter={(displayName || '?')[0]}
      showEditActions
      onChangePhoto={handleViewerChangePhoto}
      onRemovePhoto={profile?.avatar_url ? handleViewerRemovePhoto : undefined}
      busy={avatarBusy}
    />
    </>
  )
}

const TAB_GAP = spacing.sm

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.backgroundCanvas },
  scroll: { flex: 1 },
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing['3xl'] },
  center: { backgroundColor: colors.backgroundCanvas },

  // Identity, counts, actions: the same block, in the same order, as a friend's profile.
  profileHeader: {},
  identityTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.base,
  },
  gearBtn: {
    width: 44,
    height: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  avatarWrapper: { position: 'relative' },
  avatarPlaceholder: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatar: { width: '100%', height: '100%' },
  avatarText: {
    fontSize: fontSizes['4xl'],
    lineHeight: 44,
    color: colors.textSecondary,
    fontFamily: fontFamilies.frauncesRegular,
  },
  avatarAddBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.browseAccent,
    borderWidth: 2,
    borderColor: colors.backgroundCanvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  displayName: {
    fontSize: fontSizes['4xl'],
    lineHeight: 42,
    letterSpacing: -0.5,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
  },
  handle: {
    fontSize: fontSizes.base,
    lineHeight: 22,
    fontFamily: fontFamilies.frauncesItalic,
    color: colors.textSecondary,
    marginTop: 2,
  },
  stats: {
    flexDirection: 'row',
    marginTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
  },
  statCell: {
    flex: 1,
    minHeight: 68,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statCellDivider: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.borderInput,
  },
  statValue: {
    fontSize: fontSizes['2xl'],
    lineHeight: 30,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
  },
  statLabel: {
    fontSize: fontSizes.micro,
    fontFamily: fontFamilies.interBold,
    color: colors.textSecondary,
    letterSpacing: 1.2,
    marginTop: 2,
    textTransform: 'uppercase',
  },
  actionRow: { flexDirection: 'row', gap: TAB_GAP, marginTop: spacing.lg },
  primaryBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
    borderWidth: 1,
    borderColor: colors.browseAccent,
  },
  primaryBtnText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    color: colors.textOnDark,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.textPrimary,
  },
  secondaryBtnText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    color: colors.textPrimary,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },

  top5Section: { marginTop: spacing.xl },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  sectionTitle: {
    fontSize: fontSizes['2xl'],
    lineHeight: 30,
    letterSpacing: -0.2,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
  },
  viewAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 44,
    paddingLeft: spacing.md,
  },
  viewAllText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.browseAccent,
  },
  sectionNote: {
    fontSize: fontSizes.sm,
    lineHeight: 21,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
  },
  top5Locked: { alignItems: 'flex-start' },
  top5LockedCta: { minHeight: 44, justifyContent: 'center' },
  top5List: {},

  // The same square tabs as Browse.
  tabBar: {
    flexDirection: 'row',
    gap: TAB_GAP,
    marginTop: spacing.xl,
  },
  tabBtn: {
    flex: 1,
    height: 44,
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
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  tabBtnTextActive: { color: colors.textOnTabActive },
  tabBtnTextIdle: { color: colors.textSecondary },

  tabContent: { marginTop: spacing.sm },
  section: {},
  // In a scrolling page the empty note takes its own height rather than filling the screen.
  tabEmpty: { flex: 0 },
  reviewItem: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  reviewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  reviewTitleblock: { flex: 1, minWidth: 0 },
  reviewVenueName: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes.xl,
    lineHeight: 25,
    letterSpacing: -0.2,
    color: colors.textPrimary,
  },
  reviewBadge: { marginTop: 1 },
  reviewMetaCaps: {
    fontSize: 10.5,
    lineHeight: 14,
    fontFamily: fontFamilies.interMedium,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginTop: 5,
  },
  // A review reads in Fraunces wherever it appears (the Social feed sets the pattern).
  reviewBody: {
    fontSize: 16,
    lineHeight: 25,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  listCreateIcon: {
    width: 56,
    height: 56,
    backgroundColor: colors.backgroundDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listThumb: { width: 56, height: 56 },
  listRowBody: { flex: 1, minWidth: 0 },
  listName: {
    fontSize: fontSizes.lg,
    lineHeight: 23,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
  },
  listMeta: {
    fontSize: 10.5,
    lineHeight: 14,
    fontFamily: fontFamilies.interMedium,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginTop: 4,
  },
})
