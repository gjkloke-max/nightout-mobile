import { useState, useEffect, useCallback, useRef } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  RefreshControl,
  TouchableOpacity,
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
import { Plus, Search, MessageCircle, UserPlus } from 'lucide-react-native'
import { inviteFriends } from '../utils/inviteFriends'
import { getGlobalUnreadDmCount } from '../services/messaging'
import { colors, fontSizes, fontWeights, spacing, borderRadius, fontFamilies, hitSlop, textStyles } from '../theme'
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

  return (
    <View style={[styles.container, { paddingTop: Math.max(spacing.lg, insets.top) }]}>
      {/* Figma 93:6 — 70px bar, + | Social | bell */}
      <View style={styles.headerBar}>
        <View style={styles.headerInner}>
          <View style={styles.headerLeft}>
            <View style={styles.dmWrap}>
              <TouchableOpacity
                onPress={openDmHome}
                style={styles.headerIconBtn}
                accessibilityRole="button"
                accessibilityLabel="Messages"
                hitSlop={hitSlop.md}
                activeOpacity={0.85}
              >
                <MessageCircle size={20} color={colors.textPrimary} strokeWidth={2} />
              </TouchableOpacity>
              {dmUnread > 0 ? <View style={styles.dmDot} /> : null}
            </View>
            <TouchableOpacity
              onPress={openWriteReview}
              style={styles.headerIconBtn}
              accessibilityRole="button"
              accessibilityLabel="Write a review"
              hitSlop={hitSlop.md}
              activeOpacity={0.85}
            >
              <Plus size={20} color={colors.textPrimary} strokeWidth={2} />
            </TouchableOpacity>
          </View>
          <View style={styles.headerTitleWrap} pointerEvents="none">
            <Text style={styles.headerTitle}>Social</Text>
          </View>
          <View style={styles.headerRight}>
            <NotificationsBellButton />
          </View>
        </View>
      </View>

      {/* Figma 88:5729 Social — search strip (Text Input + icon); Cancel is app addition */}
      <View style={styles.searchFieldWrap}>
        <View style={styles.figmaSearchRow}>
          <View style={styles.searchIconSlot}>
            <Search size={18} color={colors.borderInput} strokeWidth={2} />
          </View>
          <TextInput
            ref={searchInputRef}
            style={styles.figmaSearchInput}
            placeholder={SEARCH_PLACEHOLDER}
            placeholderTextColor={colors.textTag}
            value={searchQuery}
            onChangeText={setSearchQuery}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onSubmitEditing={() => Keyboard.dismiss()}
            returnKeyType="search"
            autoCorrect={false}
          />
          {showSearchCancel ? (
            <TouchableOpacity
              onPress={exitSearchMode}
              style={styles.cancelBtn}
              hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {isSearching ? (
        <View style={styles.searchSection}>
          {searchLoading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={colors.browseAccent} />
              <Text style={styles.searchingText}>Searching...</Text>
            </View>
          ) : searchResults.length === 0 ? (
            <View style={styles.center}>
              <Text style={styles.emptySearchText}>No users found</Text>
            </View>
          ) : (
            <ScrollView
              style={styles.searchList}
              contentContainerStyle={styles.searchListContent}
              keyboardShouldPersistTaps="handled"
            >
              {searchResults.map((u) => {
                const status = followStatusMap.get(u.id) || 'none'
                const loadingFollow = followLoading === u.id
                const label = loadingFollow ? '...' : status === 'following' ? 'Following' : status === 'pending' ? 'Requested' : 'Follow'
                return (
                  <View key={u.id} style={styles.searchItem}>
                    <Pressable
                      style={styles.searchItemLeft}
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
                      <Text style={styles.searchItemName}>{displayName(u)}</Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.followBtn,
                        status === 'following' && styles.followBtnFollowing,
                        status === 'pending' && styles.followBtnPending,
                        loadingFollow && styles.followBtnDisabled,
                      ]}
                      onPress={() => handleFollow(u.id)}
                      disabled={loadingFollow}
                    >
                      <Text style={[
                        styles.followBtnText,
                        (status === 'following' || status === 'pending') && styles.followBtnTextMuted,
                      ]}>
                        {label}
                      </Text>
                    </Pressable>
                  </View>
                )
              })}
            </ScrollView>
          )}
        </View>
      ) : loading ? (
        <View style={styles.center}>
          <Text style={styles.loadingText}>Loading feed...</Text>
        </View>
      ) : feed.length === 0 ? (
        <View style={styles.emptyState}>
          <Text style={[textStyles.emptyTitle, styles.emptyTitleSpacing]}>Your feed is empty</Text>
          <Text style={textStyles.emptySubtitle}>
            Follow friends to see their reviews here. Search above for people already on Brio, or invite the ones who
            are not.
          </Text>
          <TouchableOpacity
            style={styles.inviteBtn}
            onPress={() => inviteFriends({ userId: user.id })}
            accessibilityRole="button"
            accessibilityLabel="Invite friends"
            activeOpacity={0.85}
          >
            <UserPlus size={18} color={colors.textOnDark} strokeWidth={2} />
            <Text style={styles.inviteBtnText}>Invite Friends</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.browseAccent]} />}
        >
          {feed.map((post, index) => (
            <ReviewPostCard
              key={post.venue_review_id}
              post={post}
              currentUserId={user?.id}
              onLikeChange={handleLikeChange}
              onVenuePress={handleVenuePress}
              onAuthorPress={handleAuthorPress}
              isLastInFeed={index === feed.length - 1}
              navigation={navigation}
            />
          ))}
        </ScrollView>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.backgroundCanvas },
  headerBar: {
    borderBottomWidth: 2,
    borderBottomColor: colors.border,
    backgroundColor: colors.backgroundCanvas,
  },
  headerInner: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingVertical: 16,
    minHeight: 70,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    zIndex: 1,
  },
  dmWrap: {
    position: 'relative',
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dmDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#a50036',
    borderWidth: 2,
    borderColor: colors.backgroundCanvas,
  },
  /** True center over full bar; left/right controls stay at zIndex 1 */
  headerTitleWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 0,
  },
  headerTitle: {
    fontFamily: fontFamilies.frauncesSemiBold,
    fontSize: fontSizes['2xl'],
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  headerRight: {
    zIndex: 1,
    minWidth: 40,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  headerIconBtn: {
    zIndex: 1,
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderInput,
    borderRadius: borderRadius.sm,
  },
  /** Figma 88:5729 — Container x=24 y=16; Text Input underline #d4d4d8, h~41.33 */
  searchFieldWrap: {
    paddingHorizontal: spacing.xl,
    paddingTop: 16,
    paddingBottom: 16,
    backgroundColor: colors.backgroundCanvas,
  },
  figmaSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 41.33,
    borderBottomWidth: 2,
    borderBottomColor: colors.borderInput,
    paddingVertical: 10,
    paddingRight: 16,
  },
  cancelBtn: {
    justifyContent: 'center',
    paddingLeft: spacing.sm,
    marginLeft: spacing.xs,
  },
  cancelText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    fontWeight: fontWeights.medium,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  searchIconSlot: {
    width: 18,
    marginRight: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  figmaSearchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    fontWeight: fontWeights.medium,
    color: colors.textPrimary,
  },
  searchSection: { flex: 1 },
  searchList: { flex: 1 },
  searchListContent: { paddingHorizontal: spacing.xl, paddingBottom: spacing['3xl'] },
  searchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.base,
    backgroundColor: colors.backgroundElevated,
    borderRadius: borderRadius.md,
    marginBottom: spacing.sm,
  },
  searchItemLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  avatarWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
    overflow: 'hidden',
  },
  avatar: { width: '100%', height: '100%' },
  avatarText: { fontSize: fontSizes.sm, color: colors.textMuted, fontWeight: fontWeights.semibold },
  searchItemName: { fontSize: fontSizes.base, color: colors.textPrimary, fontWeight: fontWeights.medium },
  followBtn: {
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.md,
    backgroundColor: colors.browseAccent,
  },
  followBtnFollowing: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  followBtnPending: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.browseAccent },
  followBtnDisabled: { opacity: 0.6 },
  followBtnText: {
    fontSize: fontSizes.sm,
    fontWeight: fontWeights.semibold,
    color: colors.textOnDark,
  },
  followBtnTextMuted: { color: colors.textPrimary },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  searchingText: { marginTop: spacing.sm, fontSize: fontSizes.sm, color: colors.textMuted },
  emptySearchText: { fontSize: fontSizes.base, color: colors.textMuted },
  loadingText: { fontSize: fontSizes.sm, color: colors.textMuted },
  emptyState: { flex: 1, padding: spacing.xl, justifyContent: 'center', alignItems: 'center' },
  emptyTitleSpacing: { marginBottom: spacing.sm },
  inviteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xl,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
    backgroundColor: colors.browseAccent,
  },
  inviteBtnText: {
    fontFamily: fontFamilies.interSemiBold,
    fontSize: fontSizes.base,
    fontWeight: fontWeights.semibold,
    color: colors.textOnDark,
  },
  scroll: { flex: 1 },
  scrollContent: {
    paddingTop: spacing['2xl'],
    paddingBottom: spacing['3xl'],
  },
})
