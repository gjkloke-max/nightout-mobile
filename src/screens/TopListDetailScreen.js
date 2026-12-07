import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { View, Text, StyleSheet, Animated } from 'react-native'
import { useRoute, useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, Share2 } from 'lucide-react-native'
import { getPublishedTopListWithVenues } from '../services/adminTopLists'
import { deriveBrowseTagPair } from '../utils/browseVenueTags'
import { venueNeighborhoodLabel } from '../utils/venueNeighborhood'
import { shareTopList } from '../utils/listShare'
import { colors, fontFamilies, fontSizes, spacing } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from '../components/ui/PressableScale'
import FadeImage from '../components/ui/FadeImage'
import FadeInView from '../components/ui/FadeInView'
import VenueRow from '../components/ui/VenueRow'
import { SkeletonBlock, VenueListSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/StateViews'

/** Height of the row that holds the back button, below the status bar. */
const LIST_HEADER_ROW_HEIGHT = 52

export default function TopListDetailScreen() {
  const route = useRoute()
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const topListId = route?.params?.topListId

  const [list, setList] = useState(null)
  const [loading, setLoading] = useState(true)
  // How far the list has scrolled: the header draws its rule only once something is under it.
  const scrollY = useRef(new Animated.Value(0)).current

  useLayoutEffect(() => {
    navigation.setOptions({ headerShown: false })
  }, [navigation])

  const loadList = useCallback(async () => {
    setLoading(true)
    const data = await getPublishedTopListWithVenues(topListId)
    setList(data)
    setLoading(false)
  }, [topListId])

  useEffect(() => {
    if (topListId) loadList()
  }, [topListId, loadList])

  const handleVenuePress = (venue) => {
    const vid = venue?.venue_id
    if (!vid) return
    navigation.navigate('VenueProfile', { venueId: vid })
  }

  const handleShare = () => shareTopList({ topListId, title: list?.title })

  // A solid bar, in the layout rather than floating over it: nothing scrolls behind the status bar
  // or the back button.
  const topBar = (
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
      </View>
      <Animated.View
        style={[
          styles.topBarRule,
          { opacity: scrollY.interpolate({ inputRange: [0, 12], outputRange: [0, 1], extrapolate: 'clamp' }) },
        ]}
      />
    </View>
  )

  if (!topListId) {
    return (
      <View style={styles.screen}>
        {topBar}
        <EmptyState title="No list specified" />
      </View>
    )
  }

  if (loading && !list) {
    return (
      <View style={styles.screen}>
        {topBar}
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
        {topBar}
        <EmptyState title="List not found" actionLabel="Go back" onAction={() => navigation.goBack()} />
      </View>
    )
  }

  const venues = list.venues || []
  const heroPhotos = venues.map((v) => v.primary_photo_url).filter(Boolean).slice(0, 3)
  const metaLine = `${venues.length} ${venues.length === 1 ? 'place' : 'places'}`

  return (
    <View style={styles.screen}>
      {topBar}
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

          <View style={styles.titleRow}>
            <View style={styles.titleCol}>
              <Text style={styles.title} accessibilityRole="header">
                {list.title}
              </Text>
              <Text style={styles.meta}>{metaLine}</Text>
              {list.subtitle ? <Text style={styles.creator}>{list.subtitle}</Text> : null}
            </View>
            <PressableScale
              style={styles.shareBtn}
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

          {!venues.length ? (
            <EmptyState title="No places yet." style={styles.emptyPlaces} />
          ) : (
            venues.map((v, index) => {
              const tags = deriveBrowseTagPair(v)
              const rating = v.rating10 != null && v.rating10 !== '' ? Number(v.rating10).toFixed(1) : null
              const neighborhood = venueNeighborhoodLabel(v) || (v.city || '').trim()
              return (
                <VenueRow
                  key={v.venue_id}
                  size="standard"
                  rank={index + 1}
                  name={v.name || 'Venue'}
                  photoUrl={v.primary_photo_url}
                  rating={rating}
                  neighborhood={neighborhood}
                  tags={[tags.primary, tags.secondary]}
                  onPress={() => handleVenuePress(v)}
                />
              )
            })
          )}
        </FadeInView>
      </Animated.ScrollView>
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
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.base, marginTop: spacing.lg },
  titleCol: { flex: 1, minWidth: 0 },
  title: {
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
  shareBtn: {
    width: 44,
    height: 44,
    marginTop: 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderInput,
  },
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
})
