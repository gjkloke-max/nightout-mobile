import { useState, useCallback, forwardRef, useImperativeHandle, useEffect, useRef } from 'react'
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Alert,
} from 'react-native'
import Slider from '@react-native-community/slider'
import * as ImagePicker from 'expo-image-picker'
import { Plus, X } from 'lucide-react-native'
import { colors, fontSizes, fontFamilies, spacing } from '../../theme'
import { pressScale } from '../../theme/motion'
import PressableScale from '../ui/PressableScale'
import FadeImage from '../ui/FadeImage'
import RatingBadge from '../ui/RatingBadge'
import { ErrorNotice } from '../ui/StateViews'
import { haptics } from '../../utils/haptics'

const MAX_PHOTOS = 5

const REVIEW_PLACEHOLDER_EMBEDDED =
  'What did you think? How was the vibe? The service?'

const VenueReviewComposer = forwardRef(function VenueReviewComposer(
  {
    venueId,
    venueName,
    venuePhotoUrl,
    venueNeighborhood,
    existingReview,
    currentUserId: _currentUserId,
    onSubmit,
    onCancel,
    embeddedInFlow = false,
    showEmbeddedActions = false,
    onSubmittingChange,
    onChangePlace,
    onPostValidityChange,
  },
  ref
) {
  const [rating, setRating] = useState(() => Number(existingReview?.rating10 ?? 8))
  const [text, setText] = useState(existingReview?.review_text ?? '')
  const [photos, setPhotos] = useState([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  /** Presentation only: which text box has the cursor, for its focus border. */
  const [focusedField, setFocusedField] = useState(null)
  const lastHapticSliderStepRef = useRef(
    Math.round(Number(existingReview?.rating10 ?? 8) * 10)
  )

  useEffect(() => {
    if (!embeddedInFlow) return
    onPostValidityChange?.(text.trim().length > 0)
  }, [embeddedInFlow, text, onPostValidityChange])

  const handleAddPhoto = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Allow access to photos to add images.')
      return
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.8,
    })
    if (!result.canceled && result.assets?.length) {
      const newPhotos = result.assets.slice(0, MAX_PHOTOS - photos.length).map((a) => ({ uri: a.uri }))
      setPhotos((prev) => prev.concat(newPhotos).slice(0, MAX_PHOTOS))
    }
  }

  const handleRemovePhoto = (index) => {
    setPhotos((prev) => prev.filter((_, i) => i !== index))
  }

  const handleSubmit = useCallback(async () => {
    if (!onSubmit) return
    const numRating = Number(rating)
    if (isNaN(numRating) || numRating < 0 || numRating > 10) {
      setError('Rating must be between 0 and 10')
      return
    }
    if (embeddedInFlow && !String(text).trim()) {
      setError('Add a few words to your review.')
      return
    }
    setSubmitting(true)
    onSubmittingChange?.(true)
    setError(null)
    try {
      await onSubmit({ venueId, rating: numRating, text, photos })
      haptics.success()
      onCancel?.()
    } catch (err) {
      setError(err?.message || 'Failed to save review')
    } finally {
      setSubmitting(false)
      onSubmittingChange?.(false)
    }
  }, [
    onSubmit,
    venueId,
    rating,
    text,
    photos,
    onCancel,
    onSubmittingChange,
    embeddedInFlow,
  ])

  useImperativeHandle(
    ref,
    () => ({
      submit: () => {
        handleSubmit()
      },
    }),
    [handleSubmit]
  )

  const canAddMore = photos.length < MAX_PHOTOS
  const ratingDisplay = Number.isFinite(Number(rating)) ? Number(rating) : 0

  const containerPad = embeddedInFlow ? styles.containerEmbedded : styles.container

  const handleSliderChange = useCallback((v) => {
    const rounded = Math.round(Number(v) * 10) / 10
    setRating(rounded)
    const step = Math.round(rounded * 10)
    if (lastHapticSliderStepRef.current !== step) {
      lastHapticSliderStepRef.current = step
      haptics.selection()
    }
  }, [])

  /** One attached photograph: a square tile with a remove button in its corner. */
  const renderPhotoTile = (p, i) => (
    <View key={i} style={styles.photoCell}>
      <FadeImage uri={p.uri} style={styles.photoImg} accessibilityLabel={`Photo ${i + 1} of ${photos.length}`} />
      <PressableScale
        style={styles.photoRemove}
        scaleTo={pressScale.icon}
        dimTo={0.7}
        onPress={() => handleRemovePhoto(i)}
        accessibilityRole="button"
        accessibilityLabel={`Remove photo ${i + 1}`}
      >
        <View style={styles.photoRemoveDisc}>
          <X size={14} color={colors.textOnDark} strokeWidth={2.25} />
        </View>
      </PressableScale>
    </View>
  )

  const renderEmbedded = () => (
    <>
      <View style={styles.embedSection}>
        <Text style={styles.embedLabel}>Place</Text>
        {/* The same venue panel as a review in the feed: the photograph runs to its edge. */}
        <View style={styles.placePanel}>
          <FadeImage uri={venuePhotoUrl} style={styles.placeThumb} iconSize={20} />
          <View style={styles.placeInfo}>
            <Text style={styles.placeName} numberOfLines={2}>
              {venueName || 'Venue'}
            </Text>
            {venueNeighborhood ? (
              <Text style={styles.placeHood} numberOfLines={1}>
                {venueNeighborhood}
              </Text>
            ) : null}
          </View>
          {onChangePlace ? (
            <PressableScale
              style={styles.changeBtn}
              onPress={onChangePlace}
              accessibilityRole="button"
              accessibilityLabel="Change place"
            >
              <Text style={styles.changeText}>Change</Text>
            </PressableScale>
          ) : null}
        </View>
      </View>

      <View style={styles.embedSection}>
        <View style={styles.ratingHead}>
          <Text style={[styles.embedLabel, styles.embedLabelInline]}>Your rating</Text>
          <View style={styles.ratingValue}>
            <RatingBadge value={ratingDisplay.toFixed(1)} size="lg" />
            <Text style={styles.ratingSuffix}>/10</Text>
          </View>
        </View>
        <Slider
          style={styles.slider}
          minimumValue={0}
          maximumValue={10}
          step={0.1}
          value={ratingDisplay}
          onValueChange={handleSliderChange}
          minimumTrackTintColor={colors.browseAccent}
          maximumTrackTintColor={colors.borderInput}
          thumbTintColor={colors.browseAccent}
          accessibilityLabel="Your rating"
        />
      </View>

      <View style={styles.embedSection}>
        <Text style={styles.embedLabel}>Your review</Text>
        <TextInput
          style={[styles.embedTextarea, focusedField === 'review' && styles.fieldFocused]}
          value={text}
          onChangeText={setText}
          placeholder={REVIEW_PLACEHOLDER_EMBEDDED}
          placeholderTextColor={colors.textMuted}
          multiline
          textAlignVertical="top"
          onFocus={() => setFocusedField('review')}
          onBlur={() => setFocusedField(null)}
          accessibilityLabel="Your review"
        />
      </View>

      <View style={[styles.embedSection, styles.photoGrid]}>
        <View style={styles.photoCell}>
          <PressableScale
            style={[styles.photoAdd, !canAddMore && styles.photoAddDisabled]}
            haptic="tap"
            onPress={handleAddPhoto}
            disabled={!canAddMore}
            accessibilityRole="button"
            accessibilityLabel="Add photos"
            accessibilityState={{ disabled: !canAddMore }}
          >
            <Plus size={22} color={canAddMore ? colors.textSecondary : colors.textMuted} strokeWidth={1.5} />
            <Text style={[styles.photoAddCap, !canAddMore && styles.photoAddCapDisabled]}>Add</Text>
          </PressableScale>
        </View>
        {photos.map(renderPhotoTile)}
      </View>
    </>
  )

  const renderClassic = () => (
    <>
      <View style={styles.field}>
        <Text style={styles.embedLabel}>Rating (0–10)</Text>
        <TextInput
          style={[styles.input, focusedField === 'rating' && styles.fieldFocused]}
          value={String(rating)}
          onChangeText={(t) => {
            const n = parseFloat(t.replace(',', '.'))
            if (t === '' || t === '-') {
              setRating(0)
            } else if (!Number.isNaN(n)) {
              setRating(Math.min(10, Math.max(0, n)))
            }
            setError(null)
          }}
          keyboardType="decimal-pad"
          placeholder="8"
          placeholderTextColor={colors.textMuted}
          onFocus={() => setFocusedField('rating')}
          onBlur={() => setFocusedField(null)}
        />
      </View>
      <View style={styles.field}>
        <Text style={styles.embedLabel}>Your review</Text>
        <TextInput
          style={[styles.input, styles.textArea, focusedField === 'review' && styles.fieldFocused]}
          value={text}
          onChangeText={(t) => setText(t)}
          placeholder="Share your experience..."
          placeholderTextColor={colors.textMuted}
          multiline
          numberOfLines={4}
          onFocus={() => setFocusedField('review')}
          onBlur={() => setFocusedField(null)}
        />
      </View>
      <View style={styles.field}>
        <Text style={styles.embedLabel}>Photos (optional)</Text>
        <View style={styles.photoGrid}>
          {photos.map(renderPhotoTile)}
          {canAddMore ? (
            <View style={styles.photoCell}>
              <PressableScale style={styles.photoAdd} haptic="tap" onPress={handleAddPhoto} accessibilityRole="button">
                <Text style={styles.photoAddCap}>+ Add photo</Text>
              </PressableScale>
            </View>
          ) : null}
        </View>
      </View>
    </>
  )

  const submitDisabled = submitting || (embeddedInFlow && !String(text).trim())

  return (
    <View style={containerPad}>
      {!embeddedInFlow && (
        <Text style={styles.title}>
          {existingReview ? 'Edit your review' : `Review ${venueName || 'this venue'}`}
        </Text>
      )}
      <ScrollView style={styles.form} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {embeddedInFlow ? renderEmbedded() : renderClassic()}
        <ErrorNotice message={error} style={styles.errorNotice} />
        {(!embeddedInFlow || showEmbeddedActions) && (
          <View
            style={[
              styles.actions,
              embeddedInFlow && showEmbeddedActions && styles.actionsEmbedded,
            ]}
          >
            <PressableScale style={styles.btnSecondary} onPress={onCancel} accessibilityRole="button">
              <Text style={styles.btnSecondaryText}>Cancel</Text>
            </PressableScale>
            <PressableScale
              style={[styles.btnPrimary, submitDisabled && !submitting && styles.btnPrimaryDisabled]}
              dimTo={1}
              onPress={handleSubmit}
              disabled={submitDisabled}
              accessibilityRole="button"
              accessibilityState={{ disabled: submitDisabled, busy: submitting }}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={colors.textOnDark} />
              ) : (
                <Text style={[styles.btnPrimaryText, submitDisabled && styles.btnPrimaryTextDisabled]}>
                  {embeddedInFlow && showEmbeddedActions
                    ? existingReview
                      ? 'Update'
                      : 'Post'
                    : existingReview
                      ? 'Update review'
                      : 'Submit review'}
                </Text>
              )}
            </PressableScale>
          </View>
        )}
      </ScrollView>
    </View>
  )
})

export default VenueReviewComposer

// Half the space between two photo tiles: each cell carries it as padding and the row pulls it back
// at the edges, so three tiles fill the width exactly (the same grid as a review's photographs).
const PHOTO_INSET = 3

const styles = StyleSheet.create({
  container: { paddingHorizontal: spacing.xl, paddingVertical: spacing.lg },
  containerEmbedded: { paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.xl },
  title: {
    fontSize: fontSizes.xl,
    lineHeight: 26,
    fontFamily: fontFamilies.frauncesSemiBold,
    color: colors.textPrimary,
    marginBottom: spacing.lg,
  },
  form: {},
  embedSection: { marginBottom: spacing.xl },
  // Field labels: small Inter capitals, the same voice as the labels on the venue page.
  embedLabel: {
    fontSize: fontSizes.meta,
    lineHeight: 14,
    fontFamily: fontFamilies.interSemiBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  embedLabelInline: { marginBottom: 0 },

  // The place being reviewed
  placePanel: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: colors.backgroundElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
  },
  placeThumb: { width: 76, minHeight: 76 },
  placeInfo: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    paddingVertical: spacing.md,
    paddingLeft: spacing.base,
    paddingRight: spacing.sm,
  },
  placeName: {
    fontSize: 19,
    lineHeight: 24,
    letterSpacing: -0.2,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
  },
  placeHood: {
    fontSize: 10.5,
    lineHeight: 14,
    fontFamily: fontFamilies.interMedium,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginTop: 4,
  },
  changeBtn: {
    alignSelf: 'center',
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  changeText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.browseAccent,
  },

  // The rating: its value on the right of the label, the slider across the full width beneath.
  ratingHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  ratingValue: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  ratingSuffix: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1,
    color: colors.textTag,
  },
  slider: { width: '100%', height: 44 },

  // Text boxes: a white field with a square edge that darkens while it has the cursor.
  embedTextarea: {
    minHeight: 168,
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    fontSize: fontSizes.base,
    lineHeight: 24,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.borderInput,
  },
  fieldFocused: { borderColor: colors.textPrimary },
  field: { marginBottom: spacing.lg },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.borderInput,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
    backgroundColor: colors.backgroundElevated,
  },
  textArea: { minHeight: 120, textAlignVertical: 'top' },

  // Photographs: square tiles, three to a row, the "add" tile first.
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', margin: -PHOTO_INSET },
  photoCell: { width: '33.333%', aspectRatio: 1, padding: PHOTO_INSET },
  photoImg: { width: '100%', height: '100%' },
  // A 44 pt target in the tile's corner; the dark disc is what is seen.
  photoRemove: {
    position: 'absolute',
    top: PHOTO_INSET,
    right: PHOTO_INSET,
    width: 44,
    height: 44,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    padding: 6,
  },
  photoRemoveDisc: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(24, 24, 27, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoAdd: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.borderInput,
  },
  photoAddDisabled: { borderColor: colors.border, backgroundColor: 'transparent' },
  photoAddCap: {
    fontSize: fontSizes.micro,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  photoAddCapDisabled: { color: colors.textMuted },

  errorNotice: { marginBottom: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  actionsEmbedded: {
    marginTop: spacing.lg,
    paddingTop: spacing.base,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderInput,
  },
  btnSecondary: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: spacing.base,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.backgroundDark,
  },
  btnSecondaryText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textPrimary,
  },
  btnPrimary: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: spacing.base,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
  },
  btnPrimaryDisabled: { backgroundColor: colors.backgroundMuted },
  btnPrimaryText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
  btnPrimaryTextDisabled: { color: colors.textMuted },
})
