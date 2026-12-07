import { useState, useEffect, useCallback, useRef } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  RefreshControl,
  FlatList,
  Pressable,
  Image,
  ActivityIndicator,
  Keyboard,
} from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../contexts/AuthContext'
import { getSocialFeed } from '../services/socialFeed'
import { searchUsers } from '../services/userSearch'
import {
  followOrRequest,
  unfollowUser,
  cancelFollowRequest,
  getFollowStatusBatch,
} from '../services/follows'
import { useDebounce } from '../hooks/useDebounce'
import ReviewPostCard from '../components/ReviewPostCard'
import NotificationsBellButton from '../components/NotificationsBellButton'
import { Plus, Search, MessageCircle, UserPlus, Users } from 'lucide-react-native'
import { inviteFriends } from '../utils/inviteFriends'
import { getGlobalUnreadDmCount } from '../services/messaging'
import { colors, fontSizes, spacing, fontFamilies, iconSizes } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from '../components/ui/PressableScale'
import FadeInView from '../components/ui/FadeInView'
import { SkeletonBlock } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/StateViews'
import { WRITE_REVIEW_ORIGIN } from '../navigation/writeReviewOrigin'
import { subscribeReviewMutated } from '../constants/reviewMutated'
import { maybeAskForPushAfterFollow } from '../services/pushNotifications'

/** Figma Social — search placeholder (ellipsis) */
const SEARCH_PLACEHOLDER = 'Search friends or reviews…'

function displayName(p) {
  if (!p) return 'Anonymous'
  const parts = [p.first_name, p.last_name].filter(Boolean)
  return parts.length ? parts.join(' ') : 'Anonymous'
}

export default function SocialScreen() {
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const [feed, setFeed] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [followStatusMap, setFollowStatusMap] = useState(new Map())
  const [followLoading, setFollowLoading] = useState(null)
  const [searchFocused, setSearchFocused] = useState(false)
  const [dmUnread, setDmUnread] = useState(0)
  const searchInputRef = useRef(null)
  /** Skip first focus so initial load runs only via useEffect (avoids double fetch on mount). */
  const skipNextFocusRef = useRef(true)

  const debouncedQuery = useDebounce(searchQuery, 300)

  const loadFeed = useCallback(async () => {
    if (!user?.id) return
    const data = await getSocialFeed(user.id)
    setFeed(data)
  }, [user?.id])

  useEffect(() => {
    skipNextFocusRef.current = true
  }, [user?.id])

  useEffect(() => {
    loadFeed().finally(() => setLoading(false))
  }, [loadFeed])

  useFocusEffect(
    useCallback(() => {
      if (!user?.id) return
      if (skipNextFocusRef.current) {
        skipNextFocusRef.current = false
        return
      }
      loadFeed()
    }, [user?.id, loadFeed])
  )

  useEffect(() => {
    if (!user?.id) return undefined
    return subscribeReviewMutated(() => {
      loadFeed()
    })
  }, [user?.id, loadFeed])

  useEffect(() => {
    if (!user?.id) return
    const refreshDm = () => getGlobalUnreadDmCount().then(setDmUnread)
    refreshDm()
    const interval = setInterval(refreshDm, 15000)
    return () => clearInterval(interval)
  }, [user?.id])

  useFocusEffect(
    useCallback(() => {
      if (user?.id) getGlobalUnreadDmCount().then(setDmUnread)
    }, [user?.id])
  )

  const onRefresh = async () => {
    setRefreshing(true)
    await loadFeed()
    setRefreshing(false)
  }

  useEffect(() => {
    if (!debouncedQuery || debouncedQuery.length < 2) {
      setSearchResults([])
      setFollowStatusMap(new Map())
      return
    }
    let cancelled = false
    setSearchLoading(true)
    searchUsers(user?.id, debouncedQuery)
      .then((data) => {
        if (!cancelled) setSearchResults(data || [])
      })
      .finally(() => {
        if (!cancelled) setSearchLoading(false)
      })
    return () => { cancelled = true }
  }, [debouncedQuery, user?.id])

  useEffect(() => {
    if (!user?.id || searchResults.length === 0) return
    getFollowStatusBatch(user.id, searchResults.map((u) => u.id)).then(setFollowStatusMap)
  }, [user?.id, searchResults])

  const handleFollow = async (targetId) => {
    if (!user?.id || targetId === user.id || followLoading) return
    setFollowLoading(targetId)
    try {
      const status = followStatusMap.get(targetId) || 'none'
      if (status === 'following') {
        const { success } = await unfollowUser(user.id, targetId)
        if (success) {
          setFollowStatusMap((m) => new Map(m).set(targetId, 'none'))
        }
      } else if (status === 'pending') {
        const { success } = await cancelFollowRequest(user.id, targetId)
        if (success) {
          setFollowStatusMap((m) => new Map(m).set(targetId, 'none'))
        }
      } else {
        const { success, status: newStatus } = await followOrRequest(user.id, targetId)
        if (success && newStatus) {
          maybeAskForPushAfterFollow()
          setFollowStatusMap((m) => new Map(m).set(targetId, newStatus))
          loadFeed()
        }
      }
    } finally {
      setFollowLoading(null)
    }
  }

  const handleVenuePress = (venue) => {
    const root = navigation.getParent()?.getParent?.()
    root?.navigate?.('VenueProfile', { venueId: venue?.venue_id })
  }

  const handleAuthorPress = (authorUserId) => {
    const root = navigation.getParent()?.getParent?.()
    root?.navigate?.('FriendProfile', { userId: authorUserId })
  }

  /** Open friend profile from search (or own Profile tab when self). */
  const handleSearchUserPress = (targetUserId) => {
    if (!targetUserId) return
    if (user?.id && targetUserId === user.id) {
      navigation.navigate('Profile', { screen: 'ProfileMain' })
      return
    }
    const root = navigation.getParent()?.getParent?.()
    root?.navigate?.('FriendProfile', { userId: targetUserId })
  }

  /**
   * A card has already shown its own like or unlike. Keep the feed's copy in step with it, instead
   * of downloading the whole feed again for one tap.
   */
  const handleLikeChange = (reviewId, delta) => {
    const me = user?.id
    if (!me || reviewId == null) return
    setFeed((prev) =>
      (prev || []).map((post) => {
        if (post.venue_review_id !== reviewId) return post
        const others = (post.likedBy || []).filter((id) => id !== me)
        const likedBy = delta > 0 ? [...others, me] : others
        return { ...post, likedBy, likeCount: likedBy.length }
      })
    )
  }

  const openDmHome = () => {
    const root = navigation.getParent()?.getParent?.()
    root?.navigate?.('DMMessagesHome')
  }

  const isSearching = searchQuery.trim().length >= 2

  const openWriteReview = () => {
    const root = navigation.getParent()?.getParent?.()
    root?.navigate?.('WriteReview', { origin: WRITE_REVIEW_ORIGIN.SOCIAL_FEED })
  }

  const exitSearchMode = () => {
    setSearchQuery('')
    setSearchFocused(false)
    Keyboard.dismiss()
    searchInputRef.current?.blur?.()
  }

  const showSearchCancel = searchFocused || searchQuery.trim().length > 0

  if (!user) return null

  const renderPost = ({ item: post, index }) => (
    <ReviewPostCard
      post={post}
      currentUserId={user?.id}
      onLikeChange={handleLikeChange}
      onVenuePress={handleVenuePress}
      onAuthorPress={handleAuthorPress}
      isLastInFeed={index === feed.length - 1}
      navigation={navigation}
    />
  )

  return (
    <View style={[styles.container, { paddingTop: Math.max(spacing.lg, insets.top) + spacing.md }]}>
      {/* Title on the left, as on Browse; the tab's three actions on the right. */}
      <View style={styles.headerBlock}>
        <View style={styles.headerRow}>
          <Text style={styles.headerTitle} accessibilityRole="header">
            Social
          </Text>
          <View style={styles.headerActions}>
            <PressableScale
              onPress={openDmHome}
              style={styles.headerIconBtn}
              scaleTo={pressScale.icon}
              dimTo={0.6}
              accessibilityRole="button"
              accessibilityLabel={dmUnread > 0 ? 'Messages, unread' : 'Messages'}
            >
              <MessageCircle size={iconSizes.header} color={colors.textPrimary} strokeWidth={1.75} />
              {dmUnread > 0 ? <View style={styles.dmDot} /> : null}
            </PressableScale>
            <NotificationsBellButton />
            <PressableScale
              onPress={openWriteReview}
              style={styles.reviewBtn}
              dimTo={1}
              haptic="tap"
              accessibilityRole="button"
              accessibilityLabel="Write a review"
            >
              <Plus size={14} color={colors.textOnDark} strokeWidth={2.5} />
              <Text style={styles.reviewBtnText}>Review</Text>
            </PressableScale>
          </View>
        </View>

        <View style={[styles.searchRow, searchFocused && styles.searchRowFocused]}>
          <View style={styles.searchIconSlot}>
            <Search size={18} color={colors.borderInput} strokeWidth={2} />
          </View>
          <TextInput
            ref={searchInputRef}
            style={styles.searchInput}
            placeholder={SEARCH_PLACEHOLDER}
            placeholderTextColor={colors.textTag}
            value={searchQuery}
            onChangeText={setSearchQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onSubmitEditing={() => Keyboard.dismiss()}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search friends or reviews"
          />
          {showSearchCancel ? (
            <PressableScale
              onPress={exitSearchMode}
              style={styles.cancelBtn}
              hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Cancel search"
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </PressableScale>
          ) : null}
        </View>
      </View>

      {isSearching ? (
        <View style={styles.searchSection}>
          {searchLoading ? (
            <View style={styles.peopleSkeleton}>
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={styles.personSkeletonRow}>
                  <SkeletonBlock style={styles.personSkeletonAvatar} />
                  <SkeletonBlock style={styles.personSkeletonName} />
                </View>
              ))}
            </View>
          ) : searchResults.length === 0 ? (
            <EmptyState icon={Search} title="No users found" />
          ) : (
            <ScrollView
              style={styles.searchList}
              contentContainerStyle={styles.searchListContent}
              keyboardShouldPersistTaps="handled"
            >
              <FadeInView>
                {searchResults.map((u) => {
                  const status = followStatusMap.get(u.id) || 'none'
                  const loadingFollow = followLoading === u.id
                  const label = status === 'following' ? 'Following' : status === 'pending' ? 'Requested' : 'Follow'
                  const quiet = status === 'following' || status === 'pending'
                  return (
                    <View key={u.id} style={styles.personRow}>
                      <Pressable
                        style={({ pressed }) => [styles.personMain, pressed && styles.pressedDim]}
                        onPress={() => handleSearchUserPress(u.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Open profile for ${displayName(u)}`}
                      >
                        <View style={styles.avatarWrap}>
                          {u.avatar_url ? (
                            <Image source={{ uri: u.avatar_url }} style={styles.avatar} />
                          ) : (
                            <Text style={styles.avatarText}>{displayName(u).slice(0, 2).toUpperCase()}</Text>
                          )}
                        </View>
                        <Text style={styles.personName} numberOfLines={1}>
                          {displayName(u)}
                        </Text>
                      </Pressable>
                      <PressableScale
                        style={[
                          styles.followBtn,
                          status === 'following' && styles.followBtnFollowing,
                          status === 'pending' && styles.followBtnPending,
                        ]}
                        dimTo={quiet ? 0.6 : 1}
                        haptic="selection"
                        onPress={() => handleFollow(u.id)}
                        disabled={loadingFollow}
                        accessibilityRole="button"
                        accessibilityLabel={`${label} ${displayName(u)}`}
                        accessibilityState={{ busy: loadingFollow }}
                      >
                        {loadingFollow ? (
                          <ActivityIndicator size="small" color={quiet ? colors.textSecondary : colors.textOnDark} />
                        ) : (
                          <Text style={[styles.followBtnText, quiet && styles.followBtnTextQuiet]}>{label}</Text>
                        )}
                      </PressableScale>
                    </View>
                  )
                })}
              </FadeInView>
            </ScrollView>
          )}
        </View>
      ) : loading ? (
        <View accessibilityRole="progressbar" accessibilityLabel="Loading feed">
          {[0, 1].map((i) => (
            <View key={i} style={styles.postSkeleton}>
              <View style={styles.postSkeletonHead}>
                <SkeletonBlock style={styles.personSkeletonAvatar} />
                <View style={styles.postSkeletonHeadText}>
                  <SkeletonBlock style={styles.postSkeletonName} />
                  <SkeletonBlock style={styles.postSkeletonTime} />
                </View>
              </View>
              <SkeletonBlock style={styles.postSkeletonVenue} />
              <SkeletonBlock style={styles.postSkeletonLine} />
              <SkeletonBlock style={styles.postSkeletonLine} />
              <SkeletonBlock style={[styles.postSkeletonLine, styles.postSkeletonLineShort]} />
            </View>
          ))}
        </View>
      ) : feed.length === 0 ? (
        <FadeInView style={styles.emptyState}>
          <View style={styles.emptyIcon}>
            <Users size={22} color={colors.textSecondary} strokeWidth={1.5} />
          </View>
          <Text style={styles.emptyTitle}>Your feed is empty</Text>
          <Text style={styles.emptyMessage}>
            Follow friends to see their reviews here. Search above for people already on Brio, or invite the ones who
            are not.
          </Text>
          <PressableScale
            style={styles.inviteBtn}
            dimTo={1}
            haptic="tap"
            onPress={() => inviteFriends({ userId: user.id })}
            accessibilityRole="button"
            accessibilityLabel="Invite friends"
          >
            <UserPlus size={16} color={colors.textOnDark} strokeWidth={2} />
            <Text style={styles.inviteBtnText}>Invite Friends</Text>
          </PressableScale>
        </FadeInView>
      ) : (
        <FlatList
          style={styles.scroll}
          data={feed}
          keyExtractor={(post) => String(post.venue_review_id)}
          renderItem={renderPost}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          initialNumToRender={4}
          windowSize={9}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.browseAccent]}
              tintColor={colors.browseAccent}
            />
          }
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.backgroundCanvas },
  headerBlock: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
    gap: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes['4xl'],
    lineHeight: 42,
    letterSpacing: -0.5,
    color: colors.textPrimary,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerIconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dmDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.browseAccent,
  },
  // The one thing this tab is for making: given a label and the accent, not just a plus sign.
  reviewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    marginLeft: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.browseAccent,
  },
  reviewBtnText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderInput,
    paddingBottom: 12,
  },
  searchRowFocused: {
    borderBottomColor: colors.textPrimary,
  },
  cancelBtn: {
    justifyContent: 'center',
    paddingLeft: spacing.md,
  },
  cancelText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  searchIconSlot: {
    width: 18,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
  },
  pressedDim: { opacity: 0.6 },
  searchSection: { flex: 1 },
  searchList: { flex: 1 },
  searchListContent: { paddingHorizontal: spacing.xl, paddingBottom: spacing['3xl'] },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 68,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  personMain: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0, minHeight: 68 },
  avatarWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
    overflow: 'hidden',
  },
  avatar: { width: '100%', height: '100%' },
  avatarText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interSemiBold,
    letterSpacing: 0.4,
    color: colors.textSecondary,
  },
  personName: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
  },
  followBtn: {
    minWidth: 104,
    height: 36,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.browseAccent,
    backgroundColor: colors.browseAccent,
  },
  followBtnFollowing: { backgroundColor: 'transparent', borderColor: colors.borderInput },
  followBtnPending: { backgroundColor: 'transparent', borderColor: colors.browseAccent },
  followBtnText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
  followBtnTextQuiet: { color: colors.textPrimary },
  peopleSkeleton: { paddingHorizontal: spacing.xl },
  personSkeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 68,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  personSkeletonAvatar: { width: 44, height: 44, borderRadius: 22 },
  personSkeletonName: { width: 140, height: 14, marginLeft: spacing.md },
  postSkeleton: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  postSkeletonHead: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.base },
  postSkeletonHeadText: { marginLeft: spacing.md, gap: 8 },
  postSkeletonName: { width: 120, height: 11 },
  postSkeletonTime: { width: 64, height: 10 },
  postSkeletonVenue: { height: 76, marginBottom: spacing.base },
  postSkeletonLine: { height: 13, marginBottom: 12 },
  postSkeletonLineShort: { width: '60%' },
  emptyState: {
    flex: 1,
    paddingHorizontal: spacing['2xl'],
    paddingBottom: spacing['3xl'],
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyIcon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderInput,
    marginBottom: spacing.base,
  },
  emptyTitle: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes.xl,
    lineHeight: 26,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  emptyMessage: {
    maxWidth: 300,
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.sm,
    lineHeight: 21,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  inviteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.lg,
    minHeight: 44,
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.browseAccent,
  },
  inviteBtnText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
  scroll: { flex: 1 },
  scrollContent: {
    paddingBottom: spacing['3xl'],
  },
})
