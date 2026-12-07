/**
 * Figma NewCo — Friend Profile (106:1911): Back, identity, stats, Follow + Message, Top 5, Reviews | Lists.
 */
import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
} from 'react-native'
import { useNavigation, useRoute } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, ChevronRight, Lock, MoreVertical } from 'lucide-react-native'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { PUBLIC_PROFILE_COLUMNS } from '../services/myProfile'
import {
  getFollowCounts,
  getFollowStatus,
  getTargetIsPrivate,
  canViewPrivateProfile,
  followOrRequest,
  unfollowUser,
  cancelFollowRequest,
} from '../services/follows'
import { getUserTopTenVenues, getUserTopTenEligibility } from '../services/userTopTen'
import { getOrCreateDirectConversation } from '../services/messaging'
import ReportContentModal from '../components/ReportContentModal'
import { REPORT_CONTENT_TYPE } from '../services/contentReports'
import { blockUser, unblockUser, getBlockState } from '../services/userBlocks'
import { config } from '../lib/config'
import { getPublicListsForUser } from '../utils/venueLists'
import {
  VENUE_MICRO_NEIGHBORHOOD_SELECT,
  venueMicroNeighborhoodName,
  venueNeighborhoodLabel,
} from '../utils/venueNeighborhood'
import {
  getLikeCountsByListIds,
  getLikedListIds,
  toggleListLike,
} from '../services/listLikes'
import ProfileListEngagementRow from '../components/ProfileListEngagementRow'
import { colors, fontSizes, spacing, fontFamilies, pressScale } from '../theme'
import PressableScale from '../components/ui/PressableScale'
import FadeImage from '../components/ui/FadeImage'
import FadeInView from '../components/ui/FadeInView'
import RatingBadge from '../components/ui/RatingBadge'
import VenueRow from '../components/ui/VenueRow'
import { EmptyState, LoadingState } from '../components/ui/StateViews'
import { haptics } from '../utils/haptics'
import ProfilePhotoViewerModal from '../components/ProfilePhotoViewerModal'
import ProfileReviewEngagementRow from '../components/ProfileReviewEngagementRow'
import { useProfileReviewEngagement } from '../hooks/useProfileReviewEngagement'
import { maybeAskForPushAfterFollow } from '../services/pushNotifications'

const TABS = ['reviews', 'lists']

function deriveHandle(displayName) {
  if (!displayName || !displayName.trim()) return null
  const parts = displayName.trim().split(/\s+/)
  const first = (parts[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const last = parts.length > 1 ? (parts[1] || '').charAt(0).toLowerCase() : ''
  return first && first + last ? `@${first}${last}` : null
}

function resolveProfileHandle(profile, displayName) {
  const u = profile?.username != null ? String(profile.username).trim() : ''
  if (u) {
    const clean = u.replace(/^@/, '').toLowerCase()
    if (clean) return `@${clean}`
  }
  return deriveHandle(displayName)
}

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

/** Caps relative date for list meta — matches ProfileScreen lists tab. */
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

export default function FriendProfileScreen() {
  const navigation = useNavigation()
  const route = useRoute()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const userId = route.params?.userId

  const [profile, setProfile] = useState(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [blockState, setBlockState] = useState({ blocked: false, canUnblock: false })
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('reviews')
  const [myReviews, setMyReviews] = useState([])
  const [topTen, setTopTen] = useState([])
  const [topTenEligibility, setTopTenEligibility] = useState({
    has_unlocked_top_five: false,
    has_unlocked_top_ten: false,
  })
  const [followCounts, setFollowCounts] = useState({ followers: 0, following: 0 })
  const [publicLists, setPublicLists] = useState([])
  const [listLikeCounts, setListLikeCounts] = useState({})
  const [listLikedIds, setListLikedIds] = useState(new Set())
  const [listEngageLoading, setListEngageLoading] = useState(true)
  const [listLikeBusyId, setListLikeBusyId] = useState(null)
  const [followStatus, setFollowStatus] = useState('none')
  const [targetIsPrivate, setTargetIsPrivate] = useState(false)
  const [profileLocked, setProfileLocked] = useState(false)
  const [followLoading, setFollowLoading] = useState(false)
  const [messageLoading, setMessageLoading] = useState(false)
  const [reviewCount, setReviewCount] = useState(0)
  const [photoViewerVisible, setPhotoViewerVisible] = useState(false)
  const scrollRef = useRef(null)
  const scrollYTracked = useRef(0)
  const tabChangeScrollLockRef = useRef(null)
  const [tabsLayoutY, setTabsLayoutY] = useState(0)

  const topFive = useMemo(() => topTen.slice(0, 5), [topTen])

  const load = useCallback(async () => {
    if (!userId || !user?.id) return
    setLoading(true)
    try {
      const [
        profileRes,
        reviewsRes,
        topTenRes,
        eligRes,
        countsRes,
        listsRes,
        privRes,
        canView,
        status,
        reviewCountRes,
      ] = await Promise.all([
        supabase.from('profiles').select(PUBLIC_PROFILE_COLUMNS).eq('id', userId).single(),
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
          .eq('user_id', userId)
          .order('review_date', { ascending: false })
          .limit(50),
        getUserTopTenVenues(userId),
        getUserTopTenEligibility(userId),
        getFollowCounts(userId),
        getPublicListsForUser(userId),
        getTargetIsPrivate(userId),
        canViewPrivateProfile(userId, user.id),
        getFollowStatus(user.id, userId),
        supabase
          .from('venue_review')
          .select('venue_review_id', { count: 'exact', head: true })
          .eq('user_id', userId),
      ])
      if (profileRes.data) setProfile(profileRes.data)
      if (reviewsRes.data) setMyReviews(reviewsRes.data)
      setTopTen(topTenRes || [])
      if (eligRes) setTopTenEligibility(eligRes)
      if (countsRes) setFollowCounts(countsRes)
      setPublicLists(listsRes?.data || [])
      setTargetIsPrivate(!!privRes)
      setFollowStatus(status || 'none')
      setProfileLocked(!!privRes && !canView)
      const rc = reviewCountRes?.count
      setReviewCount(typeof rc === 'number' ? rc : 0)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }, [userId, user?.id])

  useEffect(() => {
    if (user?.id && userId && userId === user.id) {
      navigation.replace('MainTabs', { screen: 'Profile' })
    }
  }, [user?.id, userId, navigation])

  useEffect(() => {
    if (userId && user?.id) load()
  }, [userId, user?.id, load])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const ids = (publicLists || []).map((l) => l.list_id).filter(Boolean)
      if (!ids.length || !user?.id) {
        if (!cancelled) {
          setListLikeCounts({})
          setListLikedIds(new Set())
          setListEngageLoading(false)
        }
        return
      }
      setListEngageLoading(true)
      const [counts, liked] = await Promise.all([
        getLikeCountsByListIds(ids),
        getLikedListIds(user.id, ids),
      ])
      if (cancelled) return
      setListLikeCounts(counts)
      setListLikedIds(liked)
      setListEngageLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [publicLists, user?.id])

  const handleListLike = async (listId) => {
    if (!user?.id || listLikeBusyId != null) return
    const liked = listLikedIds.has(listId)
    setListLikeBusyId(listId)
    const { success } = await toggleListLike(user.id, listId, liked)
    if (success) {
      setListLikedIds((prev) => {
        const next = new Set(prev)
        if (liked) next.delete(listId)
        else next.add(listId)
        return next
      })
      setListLikeCounts((prev) => {
        const n = prev[listId] || 0
        return { ...prev, [listId]: Math.max(0, liked ? n - 1 : n + 1) }
      })
    }
    setListLikeBusyId(null)
  }

  const listShareUrl = (listId) => {
    const path = `/lists/${listId}`
    return config.webAppUrl ? `${String(config.webAppUrl).replace(/\/$/, '')}${path}` : path
  }

  const displayName = profile?.first_name
    ? [profile.first_name, profile.last_name].filter(Boolean).join(' ')
    : 'User'
  const handle = resolveProfileHandle(profile, displayName)

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack()
    else navigation.navigate('MainTabs', { screen: 'Social' })
  }

  const handleFollow = async () => {
    if (!user?.id || !userId || followLoading) return
    setFollowLoading(true)
    try {
      const st = followStatus || 'none'
      if (st === 'following') {
        const { success } = await unfollowUser(user.id, userId)
        if (success) {
          setFollowStatus('none')
          getFollowCounts(userId).then(setFollowCounts)
        }
      } else if (st === 'pending') {
        const { success } = await cancelFollowRequest(user.id, userId)
        if (success) setFollowStatus('none')
      } else {
        const { success, status: newStatus, error } = await followOrRequest(user.id, userId)
        if (success) {
          haptics.success()
          maybeAskForPushAfterFollow()
          if (newStatus) {
            setFollowStatus(newStatus)
            getFollowCounts(userId).then(setFollowCounts)
            if (newStatus === 'following') {
              setProfileLocked(false)
              load()
            }
          }
        } else if (error) {
          console.warn('followOrRequest:', error)
        }
      }
    } finally {
      setFollowLoading(false)
    }
  }

  const followLabel =
    followLoading ? '...'
    : followStatus === 'following' ? 'Following'
    : followStatus === 'pending' ? 'Requested'
    : targetIsPrivate ? 'Request to Follow'
    : 'Follow'

  useEffect(() => {
    let cancelled = false
    if (!userId) return undefined
    getBlockState(userId).then((st) => {
      if (!cancelled) setBlockState(st)
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  // Guideline 1.2 needs blocking reachable from a profile, not only from a conversation -- someone
  // may never have messaged the person they want gone.
  const openProfileOptions = () => {
    if (!userId) return
    const blockAction = blockState.blocked
      ? {
          text: blockState.canUnblock ? 'Unblock' : 'Blocked',
          onPress: blockState.canUnblock
            ? async () => {
                const { error } = await unblockUser(userId)
                if (error) Alert.alert('Could not unblock', error.message)
                else setBlockState({ blocked: false, canUnblock: false })
              }
            : undefined,
        }
      : {
          text: 'Block',
          style: 'destructive',
          onPress: () =>
            Alert.alert(
              'Block this person?',
              'You will no longer see each other. Any conversation between you disappears for both of you.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Block',
                  style: 'destructive',
                  onPress: async () => {
                    const { error } = await blockUser(userId)
                    if (error) Alert.alert('Could not block', error.message)
                    else setBlockState({ blocked: true, canUnblock: true })
                  },
                },
              ],
            ),
        }
    Alert.alert(displayName || 'Profile', undefined, [
      { text: 'Report profile', onPress: () => setReportOpen(true) },
      blockAction,
      { text: 'Cancel', style: 'cancel' },
    ])
  }

  const handleMessage = async () => {
    if (!userId || messageLoading) return
    setMessageLoading(true)
    try {
      const conversationId = await getOrCreateDirectConversation(userId)
      navigation.navigate('DMConversation', { conversationId })
    } catch (e) {
      // A block is an expected outcome here, not a fault: say so rather than appearing to do
      // nothing. Anything else stays a warning.
      if (e?.code === 'blocked') {
        setBlockState((prev) => ({ ...prev, blocked: true }))
        Alert.alert('Unavailable', 'You cannot message this person.')
      } else {
        console.warn('getOrCreateDirectConversation:', e)
      }
    } finally {
      setMessageLoading(false)
    }
  }

  const handleVenuePress = (venue) => {
    const venueId = venue?.venue_id
    if (!venueId) return
    navigation.navigate('VenueProfile', { venueId })
  }

  const handleListPress = (list) => {
    // Root stack ListDetail (AppNavigator) — not Profile tab's ListDetail — so Back returns here, not Browse/own profile.
    navigation.navigate('ListDetail', { listId: list.list_id })
  }

  const openReviewedVenuesList = () => {
    if (!userId) return
    navigation.navigate('ReviewedVenuesList', { userId })
  }

  const openFollowers = () => {
    if (!userId) return
    navigation.navigate('FollowList', { userId, mode: 'followers' })
  }

  const openFollowing = () => {
    if (!userId) return
    navigation.navigate('FollowList', { userId, mode: 'following' })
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
    navigation.navigate('SocialReviewDetail', { reviewId })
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

  if (!userId) {
    return <EmptyState message="Missing profile." style={styles.center} />
  }

  if (loading && !profile) {
    return <LoadingState style={styles.center} />
  }

  const isFollowing = followStatus === 'following'
  const isPending = followStatus === 'pending'

  // The identity block is drawn the same way whether or not the account is private.
  const avatarButton = (
    <PressableScale
      onPress={() => profile && setPhotoViewerVisible(true)}
      disabled={!profile}
      dimTo={0.9}
      style={styles.avatarWrap}
      accessibilityRole="button"
      accessibilityLabel="View profile photo"
    >
      {profile?.avatar_url ? (
        <Image source={{ uri: profile.avatar_url }} style={styles.avatar} resizeMode="cover" />
      ) : (
        <Text style={styles.avatarLetter}>{(displayName || '?')[0]}</Text>
      )}
    </PressableScale>
  )

  const identityText = (
    <>
      <Text style={styles.displayName} accessibilityRole="header">
        {displayName}
      </Text>
      {handle ? <Text style={styles.handle}>{handle}</Text> : null}
    </>
  )

  const actionRow =
    user?.id && user.id !== userId ? (
      <View style={styles.actionRow}>
        <PressableScale
          style={[
            styles.followBtn,
            isFollowing && styles.followBtnFollowing,
            isPending && styles.followBtnPending,
          ]}
          onPress={handleFollow}
          disabled={followLoading}
          accessibilityRole="button"
          accessibilityLabel={followLoading ? 'Loading' : followLabel}
          accessibilityState={{ disabled: followLoading, busy: followLoading, selected: isFollowing }}
        >
          {followLoading ? (
            <ActivityIndicator
              size="small"
              color={isFollowing ? colors.browseAccent : isPending ? colors.textSecondary : colors.textOnDark}
            />
          ) : (
            <Text
              style={[
                styles.followBtnText,
                isFollowing && styles.followBtnTextFollowing,
                isPending && styles.followBtnTextPending,
              ]}
            >
              {followLabel}
            </Text>
          )}
        </PressableScale>
        <PressableScale
          style={styles.messageBtn}
          onPress={handleMessage}
          disabled={messageLoading}
          accessibilityRole="button"
          accessibilityLabel="Message"
          accessibilityState={{ disabled: messageLoading, busy: messageLoading }}
        >
          {messageLoading ? (
            <ActivityIndicator size="small" color={colors.textPrimary} />
          ) : (
            <Text style={styles.messageBtnText}>Message</Text>
          )}
        </PressableScale>
      </View>
    ) : null

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.topBar}>
        <PressableScale
          style={styles.backBtn}
          onPress={goBack}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <ChevronLeft size={22} color={colors.textPrimary} strokeWidth={2} />
          <Text style={styles.backText}>BACK</Text>
        </PressableScale>
        <PressableScale
          style={styles.profileOptionsBtn}
          onPress={openProfileOptions}
          scaleTo={pressScale.icon}
          dimTo={0.6}
          accessibilityRole="button"
          accessibilityLabel="Profile options"
        >
          <MoreVertical size={20} color={colors.textPrimary} strokeWidth={2} />
        </PressableScale>
      </View>

      <FadeInView style={styles.scroll}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: spacing['3xl'] + insets.bottom }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => {
          scrollYTracked.current = e.nativeEvent.contentOffset.y
        }}
      >
        {profileLocked ? (
          <>
            <View style={styles.hero}>
              <View style={styles.identityTopRow}>
                {avatarButton}
                <View style={styles.lockIconTopRight} accessible accessibilityLabel="Private account">
                  <Lock size={22} color={colors.textSecondary} strokeWidth={1.75} />
                </View>
              </View>
              {identityText}
              <View style={styles.stats}>
                <View style={[styles.statCell, styles.statCellDivider]}>
                  <Text style={styles.statValue}>{followCounts.followers}</Text>
                  <Text style={styles.statLabel}>Followers</Text>
                </View>
                <View style={[styles.statCell, styles.statCellDivider]}>
                  <Text style={styles.statValue}>{followCounts.following}</Text>
                  <Text style={styles.statLabel}>Following</Text>
                </View>
                <View style={styles.statCell}>
                  <Text style={styles.statValue}>{reviewCount}</Text>
                  <Text style={styles.statLabel}>Reviews</Text>
                </View>
              </View>
              {actionRow}
            </View>
            <EmptyState
              icon={Lock}
              title="This account is private"
              message="Follow this account to see their reviews and saved lists."
              style={styles.privateLockedBody}
            />
          </>
        ) : (
          <>
            <View style={styles.hero}>
              <View style={styles.identityTopRow}>{avatarButton}</View>
              {identityText}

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

              {actionRow}
            </View>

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
                <Text style={styles.sectionNote}>Review more venues to unlock your Top 5</Text>
              ) : topFive.length === 0 ? (
                <Text style={styles.sectionNote}>No venues yet.</Text>
              ) : (
                topFive.map((row, i) => (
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
                ))
              )}
            </View>

            <View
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
                            {meta ? <Text style={styles.reviewMetaCaps}>{meta.toUpperCase()}</Text> : null}
                          </PressableScale>
                          {r.rating10 != null ? (
                            <RatingBadge value={Number(r.rating10).toFixed(1)} size="md" style={styles.reviewBadge} />
                          ) : null}
                        </View>
                        <PressableScale
                          scaleTo={pressScale.card}
                          onPress={() => openSocialReview(r.venue_review_id)}
                          accessibilityRole="button"
                        >
                          <Text style={styles.reviewBody} numberOfLines={8}>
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
                {publicLists.length === 0 ? (
                  <EmptyState message="No lists to show yet." style={styles.tabEmpty} />
                ) : (
                  publicLists.map((list) => {
                    const pv = list.preview_venues?.[0]
                    const thumb = pv?.primary_photo_url
                    const n = list.item_count ?? 0
                    const lid = list.list_id
                    return (
                      <View key={lid} style={styles.listBlock}>
                        <PressableScale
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
                        <ProfileListEngagementRow
                          likeCount={listLikeCounts[lid] ?? 0}
                          liked={listLikedIds.has(lid)}
                          loading={listEngageLoading}
                          likeDisabled={listLikeBusyId === lid}
                          onLike={() => handleListLike(lid)}
                          shareUrl={listShareUrl(lid)}
                          shareTitle={list.list_name}
                          currentUserId={user?.id}
                        />
                      </View>
                    )
                  })
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>
      </FadeInView>

      <ProfilePhotoViewerModal
        visible={photoViewerVisible}
        onClose={() => setPhotoViewerVisible(false)}
        avatarUrl={profile?.avatar_url}
        initialLetter={(displayName || '?')[0]}
        showEditActions={false}
      />
      <ReportContentModal
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
        contentType={REPORT_CONTENT_TYPE.PROFILE}
        contentId={userId}
        reportedUserId={userId}
        title="Report profile"
        onAlsoBlock={async () => {
          const { error } = await blockUser(userId)
          if (error) Alert.alert('Could not block', error.message)
          else setBlockState({ blocked: true, canUnblock: true })
        }}
      />
    </View>
  )
}

const TAB_GAP = spacing.sm

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.backgroundCanvas },
  center: { backgroundColor: colors.backgroundCanvas },
  scroll: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    paddingHorizontal: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  profileOptionsBtn: {
    width: 44,
    height: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  // The chevron's own margin is pulled back so its stroke sits on the screen's side padding.
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, marginLeft: -6 },
  backText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    color: colors.textPrimary,
  },

  // Identity, counts, actions: the same block, in the same order, as the person's own profile.
  hero: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
  },
  identityTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.base,
  },
  avatarWrap: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    backgroundColor: colors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: { width: '100%', height: '100%' },
  avatarLetter: {
    fontSize: fontSizes['4xl'],
    lineHeight: 44,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textSecondary,
  },
  lockIconTopRight: {
    width: 44,
    height: 44,
    alignItems: 'flex-end',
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
  // Follow: filled burgundy while there is something to do, outlined once you follow, quiet while a
  // request is waiting.
  followBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
    borderWidth: 1,
    borderColor: colors.browseAccent,
  },
  followBtnFollowing: {
    backgroundColor: colors.backgroundElevated,
  },
  followBtnPending: {
    backgroundColor: colors.backgroundMuted,
    borderColor: colors.borderInput,
  },
  followBtnText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    color: colors.textOnDark,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },
  followBtnTextFollowing: { color: colors.browseAccent },
  followBtnTextPending: { color: colors.textSecondary },
  messageBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.textPrimary,
  },
  messageBtnText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    color: colors.textPrimary,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
  },

  top5Section: {
    marginTop: spacing.xl,
    paddingHorizontal: spacing.xl,
  },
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

  // The same square tabs as Browse.
  tabBar: {
    flexDirection: 'row',
    gap: TAB_GAP,
    marginTop: spacing.xl,
    paddingHorizontal: spacing.xl,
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

  section: { paddingHorizontal: spacing.xl, marginTop: spacing.sm },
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
  listBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
    paddingBottom: spacing.xs,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.md,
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
  privateLockedBody: {
    flex: 0,
    paddingTop: spacing['3xl'],
  },
})
