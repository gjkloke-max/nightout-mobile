import { useState, useEffect, useMemo, useRef } from 'react'
import { View, Text, StyleSheet, Pressable, Image, Animated } from 'react-native'
import { Heart, MessageCircle, ChevronRight } from 'lucide-react-native'
import { likeReview, unlikeReview } from '../services/reviewLikes'
import VenuePhotoViewer from './VenueProfile/VenuePhotoViewer'
import { venueFeedThumbUrl } from '../utils/venueFeedThumb'
import { venueNeighborhoodLabel } from '../utils/venueNeighborhood'
import { colors, fontSizes, spacing, iconSizes, fontFamilies } from '../theme'
import { pressScale, springs } from '../theme/motion'
import PressableScale from './ui/PressableScale'
import FadeImage from './ui/FadeImage'
import RatingBadge from './ui/RatingBadge'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { haptics } from '../utils/haptics'

function displayName(p) {
  if (!p) return 'Anonymous'
  const parts = [p.first_name, p.last_name].filter(Boolean)
  return parts.length ? parts.join(' ') : 'Anonymous'
}

function formatTime(d) {
  if (!d) return ''
  const date = new Date(d)
  const now = new Date()
  const diffMins = Math.floor((now - date) / 60000)
  const diffHours = Math.floor((now - date) / 3600000)
  const diffDays = Math.floor((now - date) / 86400000)
  if (diffMins < 1) return 'Just now'
  if (diffMins < 60) return `${diffMins}m ago`
  if (diffHours < 24) return `${diffHours}h ago`
  if (diffDays === 1) return '1 day ago'
  if (diffDays < 7) return `${diffDays} days ago`
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export default function ReviewPostCard({
  post,
  currentUserId,
  onLikeChange,
  onVenuePress,
  onAuthorPress,
  isLastInFeed = false,
  navigation,
}) {
  const [likeCount, setLikeCount] = useState(post.likeCount ?? 0)
  const [liked, setLiked] = useState(!!(currentUserId && (post.likedBy || []).includes(currentUserId)))
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false)
  const [photoIndex, setPhotoIndex] = useState(0)
  const heartScale = useRef(new Animated.Value(1)).current
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    setLikeCount(post.likeCount ?? 0)
    setLiked(!!(currentUserId && (post.likedBy || []).includes(currentUserId)))
  }, [post.venue_review_id, post.likeCount, post.likedBy, currentUserId])

  const commentCount = (post.comments || []).length

  const venue = Array.isArray(post.venue) ? post.venue[0] : post.venue
  const venueThumb = venueFeedThumbUrl(venue)
  const photos = useMemo(
    () => [...(post.photos || [])].sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0)),
    [post.photos, post.venue_review_id]
  )
  const authorId = post.author?.id || post.user_id
  const authorTappable = !!(onAuthorPress && authorId && currentUserId && authorId !== currentUserId)
  const authorName = displayName(post.author)
  const neighborhood = venueNeighborhoodLabel(venue)
  const ratingText = post.rating10 != null ? Number(post.rating10).toFixed(1) : null

  const goToReviewDetail = () => {
    navigation?.navigate?.('SocialReviewDetail', { reviewId: post.venue_review_id })
  }

  /** The heart answers the finger straight away: a tick, and a small pop when it fills. */
  const acknowledgeLike = (next) => {
    haptics.selection()
    if (!next || reducedMotion) return
    heartScale.setValue(0.8)
    Animated.spring(heartScale, { toValue: 1, ...springs.pop, useNativeDriver: true }).start()
  }

  const handleLike = async () => {
    if (!currentUserId) return
    const next = !liked
    acknowledgeLike(next)
    setLiked(next)
    setLikeCount((c) => (next ? c + 1 : Math.max(0, c - 1)))
    if (next) {
      await likeReview(currentUserId, post.venue_review_id)
      onLikeChange?.(post.venue_review_id, 1)
    } else {
      await unlikeReview(currentUserId, post.venue_review_id)
      onLikeChange?.(post.venue_review_id, -1)
    }
  }

  const photoCellStyle = photos.length === 1 ? styles.photoSingle : photos.length === 2 ? styles.photoHalf : styles.photoThird

  return (
    <View style={[styles.post, isLastInFeed && styles.postLast]}>
      {/* Who, when, and what they gave it */}
      <View style={styles.headerRow}>
        <Pressable
          style={({ pressed }) => [styles.headerMain, authorTappable && pressed && styles.pressedDim]}
          onPress={() => authorTappable && onAuthorPress(authorId)}
          disabled={!authorTappable}
          accessibilityRole={authorTappable ? 'button' : undefined}
          accessibilityLabel={authorTappable ? `Open profile for ${authorName}` : undefined}
        >
          <View style={styles.avatar}>
            {post.author?.avatar_url ? (
              <Image source={{ uri: post.author.avatar_url }} style={styles.avatarImg} />
            ) : (
              <Text style={styles.avatarText}>{authorName.slice(0, 2).toUpperCase()}</Text>
            )}
          </View>
          <View style={styles.authorInfo}>
            <Text style={styles.authorName} numberOfLines={1}>
              {authorName}
            </Text>
            <Text style={styles.time}>{formatTime(post.review_date || post.created_at)}</Text>
          </View>
        </Pressable>
        {ratingText ? <RatingBadge value={ratingText} size="md" /> : null}
      </View>

      {/* Where: the photograph runs to the edge of the panel */}
      <PressableScale
        style={styles.venueRow}
        scaleTo={pressScale.card}
        dimTo={0.9}
        onPress={() => onVenuePress?.(venue)}
        accessibilityRole="button"
        accessibilityLabel={[venue?.name || 'Venue', neighborhood].filter(Boolean).join(', ')}
      >
        <FadeImage uri={venueThumb} style={styles.venueThumb} iconSize={20} />
        <View style={styles.venueInfo}>
          <Text style={styles.venueName} numberOfLines={2}>
            {venue?.name || 'Venue'}
          </Text>
          {neighborhood ? (
            <Text style={styles.venueNeighborhood} numberOfLines={1}>
              {neighborhood}
            </Text>
          ) : null}
        </View>
        <ChevronRight size={16} color={colors.textMuted} strokeWidth={1.75} style={styles.venueChevron} />
      </PressableScale>

      {post.review_text ? (
        <Pressable
          onPress={goToReviewDetail}
          style={({ pressed }) => [pressed && navigation && styles.pressedDim]}
          accessibilityRole={navigation ? 'button' : undefined}
          accessibilityHint={navigation ? 'Opens the review and its comments' : undefined}
        >
          <Text style={styles.reviewText}>{post.review_text}</Text>
        </Pressable>
      ) : null}

      {photos.length > 0 ? (
        <View style={styles.reviewPhotos}>
          {photos.map((p, i) => (
            <PressableScale
              key={p.id != null ? String(p.id) : `rp-${i}`}
              style={photoCellStyle}
              scaleTo={pressScale.card}
              dimTo={0.9}
              onPress={() => {
                setPhotoIndex(i)
                setPhotoViewerOpen(true)
              }}
              accessibilityRole="imagebutton"
              accessibilityLabel={`Photo ${i + 1} of ${photos.length}`}
            >
              <FadeImage uri={p.photo_url} style={styles.reviewPhotoImg} />
            </PressableScale>
          ))}
        </View>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          style={({ pressed }) => [styles.actionBtn, pressed && styles.pressedDim]}
          onPress={handleLike}
          accessibilityRole="button"
          accessibilityLabel={liked ? 'Unlike' : 'Like'}
          accessibilityValue={{ text: `${likeCount} ${likeCount === 1 ? 'like' : 'likes'}` }}
          accessibilityState={{ selected: liked }}
        >
          <Animated.View style={{ transform: [{ scale: heartScale }] }}>
            <Heart
              size={iconSizes.card}
              color={liked ? colors.browseAccent : colors.textSecondary}
              fill={liked ? colors.browseAccent : 'transparent'}
              strokeWidth={1.75}
            />
          </Animated.View>
          <Text style={[styles.actionText, liked && styles.actionTextLiked]}>{likeCount}</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.actionBtn, pressed && styles.pressedDim]}
          onPress={goToReviewDetail}
          accessibilityRole="button"
          accessibilityLabel="Comments"
          accessibilityValue={{ text: `${commentCount} ${commentCount === 1 ? 'comment' : 'comments'}` }}
        >
          <MessageCircle size={iconSizes.card} color={colors.textSecondary} strokeWidth={1.75} />
          <Text style={styles.actionText}>{commentCount}</Text>
        </Pressable>
      </View>

      {photoViewerOpen && photos.length > 0 ? (
        <VenuePhotoViewer
          photos={photos.map((x) => x.photo_url)}
          initialIndex={photoIndex}
          onClose={() => setPhotoViewerOpen(false)}
        />
      ) : null}
    </View>
  )
}

// Half the space between two photographs: each cell carries it as padding, and the row pulls it
// back at the edges, so the cells are exact fractions of the width at any screen size.
const PHOTO_INSET = 3

const styles = StyleSheet.create({
  post: {
    backgroundColor: colors.backgroundCanvas,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  postLast: {
    borderBottomWidth: 0,
  },
  pressedDim: { opacity: 0.6 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.base,
  },
  headerMain: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0, paddingRight: spacing.md },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interSemiBold,
    letterSpacing: 0.4,
    color: colors.textSecondary,
  },
  authorInfo: { flex: 1, minWidth: 0, marginLeft: spacing.md },
  authorName: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    color: colors.textPrimary,
    lineHeight: 16,
  },
  time: {
    fontSize: 13,
    fontFamily: fontFamilies.frauncesItalic,
    color: colors.textSecondary,
    lineHeight: 18,
    marginTop: 1,
  },
  venueRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginBottom: spacing.base,
    backgroundColor: colors.backgroundElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
  },
  venueThumb: {
    width: 76,
    minHeight: 76,
  },
  venueInfo: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    paddingVertical: spacing.md,
    paddingLeft: spacing.base,
    paddingRight: spacing.sm,
  },
  venueName: {
    fontSize: 19,
    lineHeight: 24,
    letterSpacing: -0.2,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
  },
  venueNeighborhood: {
    fontSize: 10.5,
    lineHeight: 14,
    fontFamily: fontFamilies.interMedium,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginTop: 4,
  },
  venueChevron: { alignSelf: 'center', marginRight: spacing.md },
  reviewText: {
    fontSize: 17,
    lineHeight: 27,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
    marginBottom: spacing.md,
  },
  reviewPhotos: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    margin: -PHOTO_INSET,
    marginBottom: spacing.sm - PHOTO_INSET,
  },
  // One photograph is shown wide; two share the row; three or more sit three to a row.
  photoSingle: { width: '100%', aspectRatio: 3 / 2, padding: PHOTO_INSET },
  photoHalf: { width: '50%', aspectRatio: 1, padding: PHOTO_INSET },
  photoThird: { width: '33.333%', aspectRatio: 1, padding: PHOTO_INSET },
  reviewPhotoImg: { width: '100%', height: '100%' },
  actions: {
    flexDirection: 'row',
    gap: spacing.lg,
    marginLeft: -2,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    minWidth: 44,
    paddingRight: spacing.sm,
  },
  actionText: {
    fontSize: fontSizes.sm,
    color: colors.textSecondary,
    fontFamily: fontFamilies.interMedium,
    lineHeight: 20,
  },
  actionTextLiked: { color: colors.browseAccent },
})
