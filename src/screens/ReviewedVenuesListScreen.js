import { useState, useEffect, useCallback } from 'react'
import {
  View,
  Text,
  StyleSheet,
  FlatList,
} from 'react-native'
import { useNavigation, useRoute } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, List } from 'lucide-react-native'
import { getUserReviewedVenuesSorted } from '../services/userTopTen'
import { venueNeighborhoodLabel } from '../utils/venueNeighborhood'
import { colors, fontSizes, fontFamilies, spacing } from '../theme'
import PressableScale from '../components/ui/PressableScale'
import VenueRow from '../components/ui/VenueRow'
import FadeInView from '../components/ui/FadeInView'
import { VenueListSkeleton } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/StateViews'

export default function ReviewedVenuesListScreen() {
  const navigation = useNavigation()
  const route = useRoute()
  const insets = useSafeAreaInsets()
  const userId = route.params?.userId

  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    try {
      const data = await getUserReviewedVenuesSorted(userId)
      setRows(data || [])
    } catch (e) {
      console.error(e)
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    load()
  }, [load])

  const openVenue = (venueId) => {
    navigation.navigate('VenueProfile', { venueId })
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <View style={styles.headerSide}>
          <PressableScale
            style={styles.backBtn}
            onPress={() => navigation.goBack()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <ChevronLeft size={22} color={colors.textPrimary} strokeWidth={2} />
            <Text style={styles.backText}>BACK</Text>
          </PressableScale>
        </View>
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          Reviewed venues
        </Text>
        <View style={styles.headerSide} />
      </View>
      {loading ? (
        <VenueListSkeleton count={7} imageWidth={68} imageHeight={76} style={styles.listPad} />
      ) : (
        <FadeInView style={styles.flex}>
          <FlatList
            data={rows}
            keyExtractor={(item) => String(item.venue_id)}
            contentContainerStyle={[
              styles.listPad,
              rows.length === 0 ? styles.listEmpty : null,
              { paddingBottom: insets.bottom + spacing['2xl'] },
            ]}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={<EmptyState icon={List} message="No venues yet." />}
            renderItem={({ item }) => (
              <VenueRow
                name={item.venue_name}
                photoUrl={item.primary_photo_url}
                rating={item.user_score.toFixed(1)}
                neighborhood={venueNeighborhoodLabel(item)}
                size="compact"
                onPress={() => openVenue(item.venue_id)}
              />
            )}
          />
        </FadeInView>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.backgroundCanvas },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  // Equal space either side keeps the title in the middle whatever the back button's width.
  headerSide: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  // The chevron's own margin is pulled back so its stroke sits on the screen's side padding.
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, marginLeft: -6 },
  backText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    color: colors.textPrimary,
  },
  title: {
    fontSize: fontSizes.lg,
    lineHeight: 24,
    fontFamily: fontFamilies.frauncesSemiBold,
    color: colors.textPrimary,
  },
  listPad: { paddingHorizontal: spacing.xl },
  listEmpty: { flexGrow: 1 },
})
