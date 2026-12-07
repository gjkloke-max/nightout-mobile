import { useState, useEffect, useRef, useCallback } from 'react'
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
} from 'react-native'
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native'
import { WRITE_REVIEW_ORIGIN } from '../navigation/writeReviewOrigin'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { X, Search } from 'lucide-react-native'
import { supabase } from '../lib/supabase'
import { searchVenuesByName, fetchVenueById } from '../lib/venueService'
import { uploadReviewPhotos } from '../lib/reviewPhotoStorage'
import { triggerVenueSearchReindex } from '../lib/triggerVenueSearchReindex'
import { venueNeighborhoodLabel } from '../utils/venueNeighborhood'
import { emitReviewMutated } from '../constants/reviewMutated'
import { useAuth } from '../contexts/AuthContext'
import VenueReviewComposer from '../components/VenueProfile/VenueReviewComposer'
import { colors, fontFamilies, fontSizes, spacing } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from '../components/ui/PressableScale'
import FadeInView from '../components/ui/FadeInView'
import VenueRow from '../components/ui/VenueRow'
import { VenueListSkeleton } from '../components/ui/Skeleton'
import { LoadingState, EmptyState } from '../components/ui/StateViews'

/**
 * Root stack: Write a review — search (Profile) or preset venue (Venue detail).
 */
export default function WriteReviewScreen() {
  const navigation = useNavigation()
  const route = useRoute()
  const presetVenueId = route.params?.venueId
  const origin = route.params?.origin
  const { user } = useAuth()
  const composerRef = useRef(null)

  const [step, setStep] = useState(() => (presetVenueId ? 'compose' : 'search'))
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [selectedVenue, setSelectedVenue] = useState(null)
  const [existingReview, setExistingReview] = useState(null)
  const [composerSubmitting, setComposerSubmitting] = useState(false)
  const [canPostReview, setCanPostReview] = useState(false)
  const [presetLoading, setPresetLoading] = useState(!!presetVenueId)
  const [presetError, setPresetError] = useState(null)
  /** Presentation only: the search line darkens while it has the cursor. */
  const [searchFocused, setSearchFocused] = useState(false)
  const insets = useSafeAreaInsets()

  useEffect(() => {
    if (!presetVenueId) return
    let cancelled = false
    setPresetLoading(true)
    setPresetError(null)
    ;(async () => {
      const { data: venue, error } = await fetchVenueById(presetVenueId)
      if (cancelled) return
      if (error || !venue) {
        setPresetError('Could not load this venue.')
        setPresetLoading(false)
        return
      }
      setSelectedVenue(venue)
      setStep('compose')
      if (user?.id) {
        const { data: reviews } = await supabase
          .from('venue_review')
          .select('venue_review_id, rating10, review_text')
          .eq('venue_id', venue.venue_id)
          .eq('user_id', user.id)
          .limit(1)
        if (!cancelled) {
          const ex = reviews?.[0] || null
          setExistingReview(ex)
          setCanPostReview(!!(ex?.review_text || '').trim())
        }
      } else {
        setCanPostReview(false)
      }
      setPresetLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [presetVenueId, user?.id])

  useEffect(() => {
    if (presetVenueId) return
    const q = searchQuery.trim()
    if (!q) {
      setSearchResults([])
      return
    }
    const t = setTimeout(async () => {
      setSearching(true)
      const { data } = await searchVenuesByName(q, 15)
      setSearchResults(data || [])
      setSearching(false)
    }, 300)
    return () => clearTimeout(t)
  }, [searchQuery, presetVenueId])

  const handleSelectVenue = async (venue) => {
    setSelectedVenue(venue)
    if (user?.id) {
      const { data: reviews } = await supabase
        .from('venue_review')
        .select('venue_review_id, rating10, review_text')
        .eq('venue_id', venue.venue_id)
        .eq('user_id', user.id)
        .limit(1)
      const ex = reviews?.[0] || null
      setExistingReview(ex)
      setCanPostReview(!!(ex?.review_text || '').trim())
    } else {
      setCanPostReview(false)
    }
    setStep('compose')
  }

  const handleSubmitReview = useCallback(
    async ({ venueId, rating, text, photos = [] }) => {
      if (!user?.id) return
      const existing = existingReview
      let reviewId

      if (existing) {
        reviewId = existing.venue_review_id
        const { error } = await supabase
          .from('venue_review')
          .update({
            rating10: Number(rating),
            review_text: text?.trim() || null,
            review_date: new Date().toISOString(),
            mentioned_user_ids: [],
          })
          .eq('venue_review_id', existing.venue_review_id)
        if (error) throw error
      } else {
        const { data: inserted, error } = await supabase
          .from('venue_review')
          .insert({
            venue_id: venueId,
            user_id: user.id,
            rating10: Number(rating),
            review_text: text?.trim() || null,
            review_date: new Date().toISOString(),
            mentioned_user_ids: [],
          })
          .select('venue_review_id')
          .single()
        if (error) throw error
        reviewId = inserted?.venue_review_id
      }

      if (photos?.length > 0 && reviewId) {
        const urls = await uploadReviewPhotos(photos, user.id, reviewId)
        if (urls.length > 0) {
          const { error: photoErr } = await supabase
            .from('review_photos')
            .insert(urls.map((photo_url) => ({ review_id: reviewId, photo_url })))
          if (photoErr) {
            console.error('review_photos insert', photoErr)
            throw new Error(photoErr.message || 'Could not save review photos')
          }
        } else {
          console.warn('[WriteReviewScreen] Photo upload produced no URLs (storage or validation).')
          throw new Error('Photos could not be uploaded. Use JPEG, PNG, or WebP under 10MB.')
        }
      }

      const reindex = await triggerVenueSearchReindex(venueId, { reviewText: text?.trim() || null })
      if (!reindex.ok) {
        console.warn('[WriteReviewScreen] venue search reindex failed:', reindex.reason)
      }

      emitReviewMutated(venueId)
    },
    [user?.id, existingReview]
  )

  const handleBackToSearch = () => {
    if (presetVenueId) return
    setStep('search')
    setSelectedVenue(null)
    setExistingReview(null)
    setCanPostReview(false)
  }

  const exitWriteReview = useCallback(() => {
    if (origin === WRITE_REVIEW_ORIGIN.SOCIAL_FEED) {
      navigation.navigate('MainTabs', {
        screen: 'Social',
        params: { screen: 'SocialMain' },
      })
      return
    }
    navigation.goBack()
  }, [navigation, origin])

  useFocusEffect(
    useCallback(() => {
      if (origin !== WRITE_REVIEW_ORIGIN.SOCIAL_FEED || Platform.OS !== 'android') return undefined
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        exitWriteReview()
        return true
      })
      return () => sub.remove()
    }, [origin, exitWriteReview])
  )

  const headerTitle = 'Write a Review'

  const postDisabled =
    presetLoading ||
    step === 'search' ||
    composerSubmitting ||
    (step === 'compose' && !canPostReview)

  // The bar is the same in every state of the page, so the way out is always in the same place.
  const header = (
    <View style={styles.header}>
      <PressableScale
        style={styles.iconBtn}
        scaleTo={pressScale.icon}
        dimTo={0.6}
        onPress={exitWriteReview}
        accessibilityRole="button"
        accessibilityLabel="Close"
      >
        <X size={22} color={colors.textPrimary} strokeWidth={1.75} />
      </PressableScale>
      <View style={styles.headerTitleWrap} pointerEvents="none">
        <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
          {headerTitle}
        </Text>
      </View>
      <PressableScale
        style={[styles.postBtn, !postDisabled && styles.postBtnActive, composerSubmitting && styles.postBtnBusy]}
        dimTo={1}
        onPress={() => {
          if (step === 'compose') composerRef.current?.submit?.()
        }}
        disabled={postDisabled}
        hitSlop={POST_HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel="Post review"
        accessibilityState={{ disabled: postDisabled, busy: composerSubmitting }}
      >
        {composerSubmitting ? (
          <ActivityIndicator size="small" color={colors.textOnDark} />
        ) : (
          <Text style={[styles.postBtnText, !postDisabled && styles.postBtnTextActive]}>Post</Text>
        )}
      </PressableScale>
    </View>
  )

  if (presetVenueId && presetLoading) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <LoadingState />
      </SafeAreaView>
    )
  }

  if (presetVenueId && presetError) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <EmptyState title={presetError} actionLabel="Go back" onAction={exitWriteReview} />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        {header}

        <View style={styles.body}>
          {step === 'search' && (
            <>
              <View style={styles.searchBlock}>
                <Text style={styles.fieldLabel}>Search for a place</Text>
                <View style={[styles.searchRow, searchFocused && styles.searchRowFocused]}>
                  <View style={styles.searchIconSlot}>
                    <Search size={18} color={colors.borderInput} strokeWidth={2} />
                  </View>
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Restaurant name, neighborhood, or cuisine..."
                    placeholderTextColor={colors.textTag}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    autoFocus
                    autoCorrect={false}
                    autoCapitalize="none"
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => setSearchFocused(false)}
                    accessibilityLabel="Search for a place"
                  />
                </View>
              </View>
              {searching ? (
                <VenueListSkeleton count={4} imageWidth={68} imageHeight={76} style={styles.resultsLoading} />
              ) : null}
              {!searching && searchQuery.trim() ? (
                searchResults.length === 0 ? (
                  // Held back a moment: the results are empty for an instant after the first
                  // letter is typed, before the search has started, and this should not flash then.
                  <FadeInView delay={350} rise={0}>
                    <EmptyState
                      icon={Search}
                      message="No venues found. Try a different search."
                      style={styles.resultsEmpty}
                    />
                  </FadeInView>
                ) : (
                  <ScrollView
                    style={styles.results}
                    contentContainerStyle={[styles.resultsContent, { paddingBottom: insets.bottom + spacing['2xl'] }]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                  >
                    <FadeInView>
                      {searchResults.map((v) => {
                        const state = Array.isArray(v.state) ? v.state[0] : v.state
                        const type = Array.isArray(v.venue_type) ? v.venue_type[0] : v.venue_type
                        return (
                          <VenueRow
                            key={v.venue_id}
                            name={v.name || 'Unnamed'}
                            photoUrl={v.primary_photo_url}
                            tags={[type?.venue_type_name, v.city, state?.state_code]}
                            size="compact"
                            onPress={() => handleSelectVenue(v)}
                          />
                        )
                      })}
                    </FadeInView>
                  </ScrollView>
                )
              ) : null}
            </>
          )}

          {step === 'compose' && selectedVenue ? (
            <ScrollView
              style={styles.composeScroll}
              contentContainerStyle={{ paddingBottom: insets.bottom + spacing['2xl'] }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              showsVerticalScrollIndicator={false}
            >
              <FadeInView>
                <VenueReviewComposer
                  key={selectedVenue.venue_id}
                  ref={composerRef}
                  venueId={selectedVenue.venue_id}
                  venueName={selectedVenue.name}
                  venuePhotoUrl={selectedVenue.primary_photo_url}
                  venueNeighborhood={venueNeighborhoodLabel(selectedVenue).toUpperCase() || selectedVenue.city || ''}
                  existingReview={existingReview}
                  currentUserId={user?.id}
                  onSubmit={handleSubmitReview}
                  onCancel={exitWriteReview}
                  embeddedInFlow
                  onSubmittingChange={setComposerSubmitting}
                  onChangePlace={presetVenueId ? undefined : handleBackToSearch}
                  onPostValidityChange={setCanPostReview}
                />
              </FadeInView>
            </ScrollView>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

/** The Post button is 36 points tall; this brings its touch area up to 44. */
const POST_HIT_SLOP = { top: 4, bottom: 4, left: 8, right: 8 }

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.backgroundCanvas },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 52,
    // The 22 pt cross sits in a 44 pt target; this lines its edge up with the page margin.
    paddingLeft: spacing.xl - 11,
    paddingRight: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
    backgroundColor: colors.backgroundCanvas,
  },
  /** The title is layered across the bar, clear of the two controls, so it is centred on the page. */
  headerTitleWrap: {
    position: 'absolute',
    left: 96,
    right: 96,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  // Post: a quiet grey block until there is something to post, burgundy when there is, and
  // burgundy with a spinner while the review is being saved.
  postBtn: {
    height: 36,
    minWidth: 72,
    paddingHorizontal: spacing.base,
    backgroundColor: colors.backgroundMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  postBtnActive: {
    backgroundColor: colors.browseAccent,
  },
  postBtnBusy: {
    backgroundColor: colors.browseAccent,
  },
  postBtnText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  postBtnTextActive: {
    color: colors.textOnDark,
  },
  body: {
    flex: 1,
    backgroundColor: colors.backgroundCanvas,
  },
  searchBlock: {
    paddingTop: spacing.xl,
    paddingHorizontal: spacing.xl,
  },
  fieldLabel: {
    marginBottom: spacing.md,
    fontSize: fontSizes.meta,
    lineHeight: 14,
    fontFamily: fontFamilies.interSemiBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  // The same search line as Browse: an underline that darkens while it has the cursor.
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderInput,
  },
  searchRowFocused: {
    borderBottomColor: colors.textPrimary,
  },
  searchIconSlot: {
    width: 18,
    marginRight: spacing.md,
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
  resultsLoading: {
    paddingHorizontal: spacing.xl,
  },
  // Sits under the search line rather than in the middle of what is left above the keyboard.
  resultsEmpty: {
    flex: 0,
    paddingTop: spacing['3xl'],
  },
  results: {
    flex: 1,
  },
  resultsContent: {
    paddingHorizontal: spacing.xl,
  },
  composeScroll: {
    flex: 1,
  },
})
