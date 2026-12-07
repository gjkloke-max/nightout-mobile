import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { View, Text, StyleSheet, Pressable, ActivityIndicator, Alert, Modal, Animated } from 'react-native'
import { useRoute, useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, MoreVertical, Share2, Heart } from 'lucide-react-native'
import { useAuth } from '../contexts/AuthContext'
import { getListWithItems, removeVenueFromList, deleteList } from '../utils/venueLists'
import {
  getLikeCountsByListIds,
  getLikedListIds,
  toggleListLike,
} from '../services/listLikes'
import { deriveBrowseTagPair } from '../utils/browseVenueTags'
import { venueNeighborhoodLabel } from '../utils/venueNeighborhood'
import AddVenuesToListModal from '../components/AddVenuesToListModal'
import SavePlacesToListModal from '../components/SavePlacesToListModal'
import { shareList } from '../utils/listShare'
import { colors, fontSizes, fontFamilies, spacing } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from '../components/ui/PressableScale'
import FadeImage from '../components/ui/FadeImage'
import FadeInView from '../components/ui/FadeInView'
import VenueRow from '../components/ui/VenueRow'
import { SkeletonBlock, VenueListSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/StateViews'

/** Height of the row that holds the back and menu buttons, below the status bar. */
const LIST_HEADER_ROW_HEIGHT = 52

function displayNameFromProfile(p) {
  const fn = (p?.first_name || '').trim()
  const ln = (p?.last_name || '').trim()
  return [fn, ln].filter(Boolean).join(' ') || ''
}

function formatUpdatedLabel(d) {
  if (!d) return ''
  const date = new Date(d)
  const now = new Date()
  const diffDays = Math.ceil((now - date) / (1000 * 60 * 60 * 24))
  if (diffDays <= 0) return 'Updated today'
  if (diffDays === 1) return 'Updated yesterday'
  if (diffDays < 7) return `Updated ${diffDays} days ago`
  if (diffDays < 30) return `Updated ${Math.floor(diffDays / 7)} weeks ago`
  return `Updated ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
}

export default function ListDetailScreen() {
  const route = useRoute()
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const listId = route?.params?.listId

  const [list, setList] = useState(null)
  const [loading, setLoading] = useState(true)
  const [removingId, setRemovingId] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [showAddVenues, setShowAddVenues] = useState(false)
  const [showSavePlaces, setShowSavePlaces] = useState(false)
  const [likeCount, setLikeCount] = useState(0)
  const [liked, setLiked] = useState(false)
  const [likeEngageLoading, setLikeEngageLoading] = useState(true)
  const [likeToggling, setLikeToggling] = useState(false)
  // How far the list has scrolled: the header draws its rule only once something is under it.
  const scrollY = useRef(new Animated.Value(0)).current

  useLayoutEffect(() => {
    navigation.setOptions({ headerShown: false })
  }, [navigation])

  const loadList = useCallback(async () => {
    setLoading(true)
    const { data, error } = await getListWithItems(listId)
    if (error && !data) {
      setList(null)
    } else {
      setList(data)
    }
    setLoading(false)
  }, [listId])

  useEffect(() => {
    if (listId) loadList()
  }, [listId, loadList])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const id = list?.list_id
      if (!id || !user?.id) {
        if (!cancelled) {
          setLikeCount(0)
          setLiked(false)
          setLikeEngageLoading(false)
        }
        return
      }
      setLikeEngageLoading(true)
      const [counts, likedSet] = await Promise.all([
        getLikeCountsByListIds([id]),
        getLikedListIds(user.id, [id]),
      ])
      if (cancelled) return
      setLikeCount(counts[id] ?? 0)
      setLiked(likedSet.has(id))
      setLikeEngageLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [list?.list_id, user?.id])

  const handleToggleLike = async () => {
    if (!user?.id || !list?.list_id || likeToggling) return
    if (list.user_id === user.id) return
    const id = list.list_id
    setLikeToggling(true)
    const { success } = await toggleListLike(user.id, id, liked)
    if (success) {
      setLiked((v) => !v)
      setLikeCount((c) => Math.max(0, liked ? c - 1 : c + 1))
    }
    setLikeToggling(false)
  }

  const handleVenuePress = (venue) => {
    const vid = venue?.venue_id
    if (!vid) return
    navigation.navigate('VenueProfile', { venueId: vid })
  }

  const handleRemove = async (listItemId) => {
    setRemovingId(listItemId)
    await removeVenueFromList(listItemId)
    setList((prev) => (prev ? { ...prev, items: prev.items.filter((i) => i.list_item_id !== listItemId) } : null))
    setRemovingId(null)
  }

  const handleShare = async () => {
    setMenuOpen(false)
    const result = await shareList({
      listId,
      listName: list?.list_name,
      isOwn: Boolean(user?.id && list?.user_id === user.id),
      visibility: list?.list_visibility,
    })
    // Sharing a private list offers to make it public; keep this screen's copy in step.
    if (result.visibility) setList((prev) => (prev ? { ...prev, list_visibility: result.visibility } : prev))
  }

  const handleDeleteList = () => {
    setMenuOpen(false)
    Alert.alert('Delete list', `Delete "${list?.list_name}"? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const { error } = await deleteList(listId)
          if (error) {
            Alert.alert('Error', error.message || 'Could not delete')
            return
          }
          navigation.goBack()
        },
      },
    ])
  }

  // A solid bar, in the layout rather than floating over it: nothing scrolls behind the status bar
  // or the buttons. `showMenu` is off until there is a list to act on.
  const renderTopBar = (showMenu) => (
    <View style={[styles.topBar, { paddingTop: insets.top }]}>
      <View style={styles.topBarRow}>
        <PressableScale
          style={styles.iconBtn}
          scaleTo={pressScale.icon}
          dimTo={0.6}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <ChevronLeft size={24} color={colors.textPrimary} strokeWidth={1.75} />
        </PressableScale>
        {showMenu ? (
          <PressableScale
            style={styles.iconBtn}
            scaleTo={pressScale.icon}
            dimTo={0.6}
            haptic="tap"
            onPress={() => setMenuOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="More options"
          >
            <MoreVertical size={22} color={colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        ) : null}
      </View>
      <Animated.View
        style={[
          styles.topBarRule,
          { opacity: scrollY.interpolate({ inputRange: [0, 12], outputRange: [0, 1], extrapolate: 'clamp' }) },
        ]}
      />
    </View>
  )

  if (!listId) {
    return (
      <View style={styles.screen}>
        {renderTopBar(false)}
        <EmptyState title="No list specified" />
      </View>
    )
  }

  if (loading && !list) {
    return (
      <View style={styles.screen}>
        {renderTopBar(false)}
        <View style={styles.loadingBody}>
          <SkeletonBlock style={styles.heroSkeleton} />
          <SkeletonBlock style={styles.titleSkeleton} />
          <SkeletonBlock style={styles.metaSkeleton} />
          <VenueListSkeleton count={4} imageWidth={84} imageHeight={96} />
        </View>
      </View>
    )
  }

  if (!list) {
    return (
      <View style={styles.screen}>
        {renderTopBar(false)}
        {/* A shared link can lead here: the list was deleted, or its owner keeps it private. */}
        <EmptyState
          title="This list is private or no longer exists."
          actionLabel="Go back"
          onAction={() => navigation.goBack()}
        />
      </View>
    )
  }

  const isOwner = user?.id && list.user_id === user.id
  const items = list.items || []
  const heroPhotos = items
    .map((i) => i.venue?.primary_photo_url)
    .filter(Boolean)
    .slice(0, 3)
  const creatorName = displayNameFromProfile(list.creator_profile || {})
  const venueIds = items.map((i) => i.venue_id).filter(Boolean)
  const metaLine = [`${items.length} ${items.length === 1 ? 'place' : 'places'}`, formatUpdatedLabel(list.updated_at)].join(
    ' • '
  )

  return (
    <View style={styles.screen}>
      {renderTopBar(true)}
      <Animated.ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + spacing['3xl'] }]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
      >
        <FadeInView>
          {heroPhotos.length >= 2 ? (
            <View style={styles.heroSplit}>
              <FadeImage uri={heroPhotos[0]} style={styles.heroMain} iconSize={28} />
              <View style={styles.heroStack}>
                <FadeImage uri={heroPhotos[1]} style={styles.heroSmall} />
                {heroPhotos[2] ? <FadeImage uri={heroPhotos[2]} style={styles.heroSmall} /> : null}
              </View>
            </View>
          ) : (
            <FadeImage uri={heroPhotos[0]} style={styles.heroOne} iconSize={28} />
          )}

          <Text style={styles.title} accessibilityRole="header">
            {list.list_name}
          </Text>
          <Text style={styles.meta}>{metaLine}</Text>
          {creatorName ? <Text style={styles.creator}>Created by {creatorName}</Text> : null}

          <View style={styles.actions}>
            {isOwner ? (
              <PressableScale
                style={styles.primaryBtn}
                dimTo={1}
                haptic="tap"
                onPress={() => setShowAddVenues(true)}
                accessibilityRole="button"
              >
                <Text style={styles.primaryBtnText}>+ Add Place</Text>
              </PressableScale>
            ) : (
              <PressableScale
                style={styles.primaryBtn}
                dimTo={1}
                haptic="tap"
                onPress={() => setShowSavePlaces(true)}
                accessibilityRole="button"
              >
                <Text style={styles.primaryBtnText}>Save to My Lists</Text>
              </PressableScale>
            )}
            {!isOwner && (
              <PressableScale
                style={[styles.outlineBtn, liked && styles.outlineBtnActive]}
                scaleTo={pressScale.icon}
                haptic="selection"
                onPress={handleToggleLike}
                disabled={likeEngageLoading || likeToggling}
                accessibilityRole="button"
                accessibilityLabel={liked ? 'Unlike list' : 'Like list'}
                accessibilityState={{ selected: liked }}
              >
                <Heart
                  size={20}
                  color={liked ? colors.browseAccent : colors.textSecondary}
                  fill={liked ? colors.browseAccent : 'transparent'}
                  strokeWidth={1.75}
                />
                {!likeEngageLoading && likeCount > 0 ? (
                  <Text style={[styles.likeCountText, liked && styles.likeCountTextActive]}>{likeCount}</Text>
                ) : null}
              </PressableScale>
            )}
            <PressableScale
              style={styles.outlineBtn}
              scaleTo={pressScale.icon}
              haptic="tap"
              onPress={handleShare}
              accessibilityRole="button"
              accessibilityLabel="Share list"
            >
              <Share2 size={20} color={colors.textPrimary} strokeWidth={1.75} />
            </PressableScale>
          </View>

          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>Places in this list</Text>
          </View>

          {!items.length ? (
            <EmptyState
              title="No places yet."
              style={styles.emptyPlaces}
              actionLabel={isOwner ? '+ Add Place' : undefined}
              onAction={isOwner ? () => setShowAddVenues(true) : undefined}
            />
          ) : (
            items.map((item, index) => {
              const v = item.venue
              if (!v) return null
              const tags = deriveBrowseTagPair(v)
              const rating = v.rating10 != null && v.rating10 !== '' ? Number(v.rating10).toFixed(1) : null
              const neighborhood = venueNeighborhoodLabel(v) || (v.city || '').trim()
              const removing = removingId === item.list_item_id
              return (
                <VenueRow
                  key={item.list_item_id}
                  size="standard"
                  rank={index + 1}
                  name={v.name || 'Venue'}
                  photoUrl={v.primary_photo_url}
                  rating={rating}
                  neighborhood={neighborhood}
                  tags={[tags.primary, tags.secondary]}
                  onPress={() => handleVenuePress(v)}
                  footer={
                    isOwner ? (
                      <PressableScale
                        style={styles.removeBtn}
                        onPress={() => handleRemove(item.list_item_id)}
                        disabled={removing}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${v.name || 'Venue'}`}
                        accessibilityState={{ busy: removing }}
                      >
                        {removing ? (
                          <ActivityIndicator size="small" color={colors.error} />
                        ) : (
                          <Text style={styles.remove}>Remove</Text>
                        )}
                      </PressableScale>
                    ) : null
                  }
                />
              )
            })
          )}
        </FadeInView>
      </Animated.ScrollView>

      <Modal
        visible={menuOpen}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <View style={styles.menuModalRoot}>
          <Pressable
            style={styles.menuBackdrop}
            onPress={() => setMenuOpen(false)}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          />
          <View style={[styles.menuSheet, { top: insets.top + LIST_HEADER_ROW_HEIGHT - spacing.xs }]}>
            <Pressable
              style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
              onPress={() => handleShare()}
              accessibilityRole="button"
            >
              <Text style={styles.menuItemText}>Share list</Text>
            </Pressable>
            {isOwner ? (
              <Pressable
                style={({ pressed }) => [styles.menuItem, styles.menuItemDivided, pressed && styles.menuItemPressed]}
                onPress={handleDeleteList}
                accessibilityRole="button"
              >
                <Text style={[styles.menuItemText, styles.menuDanger]}>Delete list</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Modal>

      {isOwner && (
        <AddVenuesToListModal
          visible={showAddVenues}
          onClose={() => setShowAddVenues(false)}
          listId={listId}
          listName={list.list_name}
          existingVenueIds={venueIds}
          onAdded={loadList}
        />
      )}

      {!isOwner && (
        <SavePlacesToListModal
          visible={showSavePlaces}
          onClose={() => setShowSavePlaces(false)}
          venueIds={venueIds}
          sourceTitle={list.list_name}
          onSaved={loadList}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.backgroundCanvas },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.xl, paddingTop: spacing.xs },
  topBar: { backgroundColor: colors.backgroundCanvas },
  topBarRow: {
    height: LIST_HEADER_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // The 24 pt chevron sits in a 44 pt target; this lines its edge up with the page margin.
    paddingHorizontal: spacing.xl - 10,
  },
  topBarRule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.borderInput },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  loadingBody: { flex: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.xs },
  heroSkeleton: { width: '100%', aspectRatio: 3 / 2 },
  titleSkeleton: { height: 28, width: '70%', marginTop: spacing.lg },
  metaSkeleton: { height: 10, width: 84, marginTop: spacing.md, marginBottom: spacing.xl },
  heroOne: { width: '100%', aspectRatio: 3 / 2 },
  // Three photographs as one block: a large one and two stacked, with a thin gap between them.
  heroSplit: { flexDirection: 'row', width: '100%', aspectRatio: 3 / 2, gap: 2 },
  heroMain: { flex: 2 },
  heroStack: { flex: 1, gap: 2 },
  heroSmall: { flex: 1 },
  title: {
    marginTop: spacing.lg,
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: colors.textPrimary,
  },
  meta: {
    marginTop: spacing.sm,
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    lineHeight: 16,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  creator: {
    marginTop: 6,
    fontFamily: fontFamilies.frauncesItalic,
    fontSize: 15,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.lg },
  primaryBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.base,
    backgroundColor: colors.browseAccent,
  },
  primaryBtnText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.xs,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
  // Like and share: square outline buttons, the same height as the main action beside them.
  outlineBtn: {
    minWidth: 48,
    height: 48,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.borderInput,
  },
  outlineBtnActive: { borderColor: colors.browseAccent },
  likeCountText: {
    fontFamily: fontFamilies.interSemiBold,
    fontSize: fontSizes.xs,
    color: colors.textSecondary,
  },
  likeCountTextActive: { color: colors.browseAccent },
  sectionHead: {
    marginTop: spacing.xl,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  emptyPlaces: { flex: 0, paddingVertical: spacing['2xl'] },
  sectionTitle: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  // The whole 44 pt block is the target; the word sits at its left edge under the tags.
  removeBtn: {
    alignSelf: 'flex-start',
    minHeight: 44,
    minWidth: 64,
    justifyContent: 'center',
    alignItems: 'flex-start',
    marginTop: -spacing.xs,
    marginBottom: -spacing.md,
  },
  remove: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.error,
  },
  menuModalRoot: { flex: 1 },
  menuBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(24,24,27,0.2)',
  },
  // The menu floats over the page, so it keeps a shadow; square like everything else.
  menuSheet: {
    position: 'absolute',
    right: spacing.base,
    minWidth: 184,
    backgroundColor: colors.backgroundElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 8,
  },
  menuItem: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.lg },
  menuItemDivided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  menuItemPressed: { backgroundColor: 'rgba(24,24,27,0.04)' },
  menuItemText: { fontFamily: fontFamilies.inter, fontSize: fontSizes.base, color: colors.textPrimary },
  menuDanger: { color: colors.error },
})
