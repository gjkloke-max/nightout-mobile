import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Image,
  TextInput,
  Platform,
  KeyboardAvoidingView,
  Keyboard,
  Animated,
} from 'react-native'
import { useRoute, useNavigation } from '@react-navigation/native'
import { Heart, MessageCircle, ChevronLeft, ChevronRight, Send } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { getSocialReviewById } from '../services/socialFeed'
import VenuePhotoViewer from '../components/VenueProfile/VenuePhotoViewer'
import { venueFeedThumbUrl } from '../utils/venueFeedThumb'
import { venueNeighborhoodLabel } from '../utils/venueNeighborhood'
import { likeReview, unlikeReview } from '../services/reviewLikes'
import { addComment } from '../services/reviewComments'
import { toggleCommentLike } from '../services/commentLikes'
import { colors, fontSizes, spacing, iconSizes, fontFamilies } from '../theme'
import { pressScale, springs } from '../theme/motion'
import PressableScale from '../components/ui/PressableScale'
import FadeImage from '../components/ui/FadeImage'
import FadeInView from '../components/ui/FadeInView'
import RatingBadge from '../components/ui/RatingBadge'
import { LoadingState, EmptyState } from '../components/ui/StateViews'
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

function formatCommentTime(d) {
  if (!d) return ''
  const date = new Date(d)
  const now = new Date()
  const diffMins = Math.floor((now - date) / 60000)
  const diffHours = Math.floor((now - date) / 3600000)
  const diffDays = Math.floor((now - date) / 86400000)
  if (diffMins < 1) return 'now'
  if (diffMins < 60) return `${diffMins}m`
  if (diffHours < 24) return `${diffHours}h`
  if (diffDays === 1) return '1d'
  if (diffDays < 7) return `${diffDays}d`
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function composerInitials(user) {
  const meta = user?.user_metadata
  if (meta?.first_name) return String(meta.first_name).slice(0, 2).toUpperCase()
  const email = user?.email || ''
  return email.slice(0, 2).toUpperCase() || '?'
}

/** When opened at a comment, leave this much of the screen above it so the reader sees context. */
const TARGET_COMMENT_TOP_GAP = 96
/** Brand accent (#9d174d) at low strength; fades to transparent. */
const HIGHLIGHT_BG = 'rgba(157, 23, 77, 0.10)'
const HIGHLIGHT_BG_CLEAR = 'rgba(157, 23, 77, 0)'

export default function SocialReviewDetailScreen() {
  const route = useRoute()
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const reviewId = route.params?.reviewId
  const scrollRef = useRef(null)
  /** Top of the comments block inside the scroll content; null until laid out. */
  const [commentsY, setCommentsY] = useState(null)

  // Opened from a notification about a comment (comment, reply, comment like, mention): scroll to that
  // comment and highlight it briefly. The key changes when a new notification is tapped while this
  // screen is already open, which may be for a comment that isn't loaded yet.
  const commentIdParam = route.params?.commentId
  const targetCommentId = commentIdParam != null && commentIdParam !== '' ? String(commentIdParam) : null
  const targetKey = targetCommentId && reviewId != null ? `${reviewId}:${targetCommentId}` : null
  const targetKeyRef = useRef(targetKey)
  targetKeyRef.current = targetKey
  /** The target key the latest load was started for. */
  const loadedForKeyRef = useRef(null)
  /** The target key already scrolled to (or given up on), so later reloads don't jump back. */
  const handledTargetKeyRef = useRef(null)
  /** Each comment row's y inside the comments block, by comment id. */
  const commentYsRef = useRef({})
  const [targetLayoutTick, setTargetLayoutTick] = useState(0)
  const [highlightId, setHighlightId] = useState(null)
  const highlightAnim = useRef(new Animated.Value(0)).current
  const [post, setPost] = useState(null)
  const [loading, setLoading] = useState(true)
  const [likeCount, setLikeCount] = useState(0)
  const [liked, setLiked] = useState(false)
  const [comments, setComments] = useState([])
  const [commentText, setCommentText] = useState('')
  const [replyParentId, setReplyParentId] = useState(null)
  const commentInputRef = useRef(null)
  /** Current user's profile row — used for composer avatar and optimistic comment names */
  const [myProfile, setMyProfile] = useState(null)
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false)
  const [photoIndex, setPhotoIndex] = useState(0)
  // Presentation only: the heart's pop, the comment box's focus ring, and whether the keyboard is
  // up (it then covers the home indicator, so the comment box needs no extra room beneath it).
  const heartScale = useRef(new Animated.Value(1)).current
  const reducedMotion = useReducedMotion()
  const [composerFocused, setComposerFocused] = useState(false)
  const [keyboardOpen, setKeyboardOpen] = useState(false)

  useEffect(() => {
    const ios = Platform.OS === 'ios'
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardOpen(true))
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardOpen(false))
    return () => {
      shown.remove()
      hidden.remove()
    }
  }, [])

  const load = useCallback(async () => {
    if (!user?.id || reviewId == null) {
      setLoading(false)
      return
    }
    loadedForKeyRef.current = targetKeyRef.current
    commentYsRef.current = {}
    setLoading(true)
    const data = await getSocialReviewById(user.id, reviewId)
    setPost(data)
    if (data) {
      setLikeCount(data.likeCount ?? 0)
      setLiked(!!(user.id && (data.likedBy || []).includes(user.id)))
      setComments(data.comments || [])
    }
    setLoading(false)
  }, [user?.id, reviewId])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!targetKey || loading || !post) return
    // Still showing the previous post for a moment after reviewId changed; its load is under way.
    if (String(post.venue_review_id) !== String(reviewId)) return
    if (handledTargetKeyRef.current === targetKey) return

    const target = comments.find((c) => String(c.id) === targetCommentId)
    if (!target) {
      if (loadedForKeyRef.current !== targetKey) {
        // A newer notification for this same post: its comment came after our last load.
        load()
      } else {
        // Deleted, or by someone the viewer blocked: stay at the top of the post.
        handledTargetKeyRef.current = targetKey
      }
      return
    }

    const rowY = commentYsRef.current[target.id]
    if (commentsY == null || rowY == null) return // wait for layout (targetLayoutTick re-runs this)

    handledTargetKeyRef.current = targetKey
    scrollRef.current?.scrollTo({ y: Math.max(0, commentsY + rowY - TARGET_COMMENT_TOP_GAP), animated: true })
    setHighlightId(target.id)
    highlightAnim.stopAnimation()
    highlightAnim.setValue(1)
    Animated.timing(highlightAnim, {
      toValue: 0,
      duration: 1800,
      delay: 900,
      useNativeDriver: false, // backgroundColor
    }).start(({ finished }) => {
      if (finished) setHighlightId(null)
    })
  }, [targetKey, targetCommentId, loading, post, reviewId, comments, commentsY, targetLayoutTick, load, highlightAnim])

  useEffect(() => {
    if (!user?.id || !supabase) {
      setMyProfile(null)
      return
    }
    let cancelled = false
    supabase
      .from('profiles')
      .select('first_name, last_name, avatar_url, username')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setMyProfile(data ?? null)
      })
    return () => {
      cancelled = true
    }
  }, [user?.id])

  const venue = post ? (Array.isArray(post.venue) ? post.venue[0] : post.venue) : null
  const venueThumb = venueFeedThumbUrl(venue)
  const photos = useMemo(
    () => [...(post?.photos || [])].sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0)),
    [post?.photos, post?.venue_review_id]
  )

  /** The heart answers the finger straight away: a tick, and a small pop when it fills. */
  const acknowledgeLike = (next) => {
    haptics.selection()
    if (!next || reducedMotion) return
    heartScale.setValue(0.8)
    Animated.spring(heartScale, { toValue: 1, ...springs.pop, useNativeDriver: true }).start()
  }

  const handleLike = async () => {
    if (!user?.id || !post) return
    const next = !liked
    acknowledgeLike(next)
    setLiked(next)
    setLikeCount((c) => (next ? c + 1 : c - 1))
    if (liked) {
      await unlikeReview(user.id, post.venue_review_id)
    } else {
      await likeReview(user.id, post.venue_review_id)
    }
  }

  const handleCommentSubmit = async () => {
    if (!user?.id || !post || !commentText.trim()) return
    haptics.tap()
    const { success } = await addComment(user.id, post.venue_review_id, commentText.trim(), {
      parentCommentId: replyParentId,
    })
    if (success) {
      setCommentText('')
      setReplyParentId(null)
      Keyboard.dismiss()
      await load()
      requestAnimationFrame(() => {
        scrollRef.current?.scrollToEnd({ animated: true })
      })
    }
  }

  const handleToggleCommentLike = async (c) => {
    if (!user?.id || !post) return
    const prevCount = c.likeCount ?? 0
    const prevLiked = !!c.likedByViewer
    const nextLiked = !prevLiked
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1))
    setComments((prev) =>
      prev.map((x) => (x.id === c.id ? { ...x, likeCount: nextCount, likedByViewer: nextLiked } : x))
    )
    const res = await toggleCommentLike(user.id, c.id, post.venue_review_id)
    if (!res.success) {
      setComments((prev) =>
        prev.map((x) => (x.id === c.id ? { ...x, likeCount: prevCount, likedByViewer: prevLiked } : x))
      )
    } else {
      setComments((prev) =>
        prev.map((x) =>
          x.id === c.id ? { ...x, likeCount: res.likeCount ?? x.likeCount, likedByViewer: res.liked } : x
        )
      )
    }
  }

  const startReply = (c) => {
    setReplyParentId(c.id)
    const un = (c.profile?.username || '').trim().toLowerCase()
    const prefix = un ? `@${un} ` : `@${displayName(c.profile)} `
    setCommentText(prefix)
    requestAnimationFrame(() => {
      scrollRef.current?.scrollToEnd({ animated: true })
    })
  }

  const openVenue = (venue) => {
    const root = navigation.getParent()?.getParent?.()
    root?.navigate?.('VenueProfile', { venueId: venue?.venue_id })
  }

  const openFriendProfile = (userId) => {
    if (!userId || !user?.id || userId === user.id) return
    const root = navigation.getParent()?.getParent?.()
    root?.navigate?.('FriendProfile', { userId })
  }

  const scrollToComments = () => {
    scrollRef.current?.scrollTo({ y: Math.max(0, (commentsY ?? 0) - 8), animated: true })
  }

  // A solid bar in the layout, below the status bar: nothing scrolls behind the clock or the back
  // button.
  const header = (
    <View style={styles.header}>
      <PressableScale
        style={styles.headerBtn}
        scaleTo={pressScale.icon}
        dimTo={0.6}
        onPress={() => navigation.goBack()}
        accessibilityRole="button"
        accessibilityLabel="Back"
      >
        <ChevronLeft size={24} color={colors.textPrimary} strokeWidth={1.75} />
      </PressableScale>
      <Text style={styles.headerTitle} accessibilityRole="header">
        Review
      </Text>
      <View style={styles.headerBtnPlaceholder} />
    </View>
  )

  if (loading) {
    return (
      <View style={[styles.page, { paddingTop: insets.top }]}>
        {header}
        <LoadingState />
      </View>
    )
  }

  if (!post) {
    return (
      <View style={[styles.page, { paddingTop: insets.top }]}>
        {header}
        <EmptyState icon={MessageCircle} message="Review not found or you don't have access." />
      </View>
    )
  }

  const postAuthorId = post.author?.id || post.user_id
  const authorRowTappable = !!(postAuthorId && user?.id && postAuthorId !== user.id)
  const authorName = displayName(post.author)
  const neighborhood = venueNeighborhoodLabel(venue)
  const photoCellStyle = photos.length === 1 ? styles.photoSingle : photos.length === 2 ? styles.photoHalf : styles.photoThird
  const canPost = !!commentText.trim()

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      {header}

      <KeyboardAvoidingView
        style={styles.keyboardAvoid}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        <View style={styles.scrollWrap}>
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <FadeInView>
              {/* The review itself, drawn as it is in the feed (ReviewPostCard). */}
              <View style={styles.post}>
                {/* Who, when, and what they gave it */}
                <View style={styles.authorRow}>
                  <Pressable
                    style={({ pressed }) => [styles.authorMain, authorRowTappable && pressed && styles.pressedDim]}
                    onPress={() => authorRowTappable && openFriendProfile(postAuthorId)}
                    disabled={!authorRowTappable}
                    accessibilityRole={authorRowTappable ? 'button' : undefined}
                    accessibilityLabel={authorRowTappable ? `Open profile for ${authorName}` : undefined}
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
                  {post.rating10 != null ? <RatingBadge value={Number(post.rating10).toFixed(1)} size="md" /> : null}
                </View>

                {/* Where: the photograph runs to the edge of the panel */}
                <PressableScale
                  style={styles.venueRow}
                  scaleTo={pressScale.card}
                  dimTo={0.9}
                  onPress={() => openVenue(venue)}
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

                {post.review_text ? <Text style={styles.reviewText}>{post.review_text}</Text> : null}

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
                    <Text style={[styles.actionText, liked && styles.actionTextLiked]}>
                      {likeCount > 0 ? likeCount : 'Like'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [styles.actionBtn, pressed && styles.pressedDim]}
                    onPress={scrollToComments}
                    accessibilityRole="button"
                    accessibilityLabel="Comments"
                    accessibilityValue={{ text: `${comments.length} ${comments.length === 1 ? 'comment' : 'comments'}` }}
                  >
                    <MessageCircle size={iconSizes.card} color={colors.textSecondary} strokeWidth={1.75} />
                    <Text style={styles.actionText}>{comments.length > 0 ? comments.length : 'Comment'}</Text>
                  </Pressable>
                </View>
              </View>

              {photoViewerOpen && photos.length > 0 ? (
                <VenuePhotoViewer
                  photos={photos.map((x) => x.photo_url)}
                  initialIndex={photoIndex}
                  onClose={() => setPhotoViewerOpen(false)}
                />
              ) : null}

              {/* The comments: flat rows on the page, a hairline between them. */}
              <View
                style={styles.commentsBlock}
                onLayout={(e) => setCommentsY(e.nativeEvent.layout.y)}
                collapsable={false}
              >
                {comments.map((c, idx) => {
                  const cid = c.user_id || c.profile?.id
                  const canOpen = !!(cid && user?.id && cid !== user.id)
                  const isReply = !!c.parent_comment_id
                  const commenterName = displayName(c.profile)
                  const commentLikes = c.likeCount ?? 0
                  return (
                    <View
                      key={c.id}
                      style={[
                        styles.commentRow,
                        isReply && styles.commentRowIndented,
                        idx === comments.length - 1 && styles.commentRowLast,
                      ]}
                      onLayout={(e) => {
                        commentYsRef.current[c.id] = e.nativeEvent.layout.y
                        if (String(c.id) === targetCommentId) setTargetLayoutTick((t) => t + 1)
                      }}
                    >
                      {highlightId === c.id ? (
                        <Animated.View
                          pointerEvents="none"
                          style={[
                            styles.commentHighlight,
                            {
                              backgroundColor: highlightAnim.interpolate({
                                inputRange: [0, 1],
                                outputRange: [HIGHLIGHT_BG_CLEAR, HIGHLIGHT_BG],
                              }),
                            },
                          ]}
                        />
                      ) : null}
                      <Pressable
                        style={({ pressed }) => [canOpen && pressed && styles.pressedDim]}
                        onPress={() => canOpen && openFriendProfile(cid)}
                        disabled={!canOpen}
                        hitSlop={6}
                        accessibilityRole={canOpen ? 'button' : undefined}
                        accessibilityLabel={canOpen ? `Open profile for ${commenterName}` : undefined}
                      >
                        <View style={styles.commentAvatar}>
                          {c.profile?.avatar_url ? (
                            <Image source={{ uri: c.profile.avatar_url }} style={styles.avatarImg} />
                          ) : (
                            <Text style={styles.commentAvatarText}>{commenterName.slice(0, 2).toUpperCase()}</Text>
                          )}
                        </View>
                      </Pressable>
                      <View style={styles.commentMain}>
                        <View style={styles.commentMeta}>
                          <Text style={styles.commentName}>{commenterName}</Text>
                          <Text style={styles.commentWhen}>{formatCommentTime(c.created_at)}</Text>
                        </View>
                        <Text style={styles.commentBody}>{c.comment_text}</Text>
                        {user?.id ? (
                          <Pressable
                            style={({ pressed }) => [styles.commentReplyBtn, pressed && styles.pressedDim]}
                            onPress={() => startReply(c)}
                            hitSlop={REPLY_HIT_SLOP}
                            accessibilityRole="button"
                            accessibilityLabel={`Reply to ${commenterName}`}
                          >
                            <Text style={styles.commentReply}>Reply</Text>
                          </Pressable>
                        ) : null}
                      </View>
                      <Pressable
                        style={({ pressed }) => [styles.commentLikeCol, pressed && styles.pressedDim]}
                        onPress={() => {
                          haptics.selection()
                          handleToggleCommentLike(c)
                        }}
                        disabled={!user?.id}
                        accessibilityRole="button"
                        accessibilityLabel={c.likedByViewer ? 'Unlike comment' : 'Like comment'}
                        accessibilityValue={{ text: `${commentLikes} ${commentLikes === 1 ? 'like' : 'likes'}` }}
                        accessibilityState={{ selected: !!c.likedByViewer }}
                      >
                        <Heart
                          size={16}
                          color={c.likedByViewer ? colors.browseAccent : colors.textSecondary}
                          fill={c.likedByViewer ? colors.browseAccent : 'transparent'}
                          strokeWidth={1.75}
                        />
                        <Text style={[styles.commentLikeCount, c.likedByViewer && styles.actionTextLiked]}>
                          {commentLikes}
                        </Text>
                      </Pressable>
                    </View>
                  )
                })}
              </View>
            </FadeInView>
          </ScrollView>
        </View>

        {user?.id ? (
          <View
            style={[
              styles.composer,
              { paddingBottom: keyboardOpen ? spacing.sm : Math.max(spacing.sm, insets.bottom) },
            ]}
          >
            {replyParentId != null ? (
              <View style={styles.replyHintRow}>
                <Text style={styles.replyHint}>Replying in thread — </Text>
                <Pressable
                  style={({ pressed }) => [pressed && styles.pressedDim]}
                  onPress={() => setReplyParentId(null)}
                  hitSlop={14}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel reply"
                >
                  <Text style={styles.replyCancel}>Cancel</Text>
                </Pressable>
              </View>
            ) : null}
            <View style={styles.composerRow}>
              <View style={styles.composerAvatar}>
                {myProfile?.avatar_url || user?.user_metadata?.avatar_url ? (
                  <Image
                    source={{ uri: myProfile?.avatar_url || user.user_metadata.avatar_url }}
                    style={styles.avatarImg}
                  />
                ) : (
                  <Text style={styles.commentAvatarText}>{composerInitials(user)}</Text>
                )}
              </View>
              {/* The same box as the Concierge's: the field and its send button in one frame. */}
              <View style={[styles.composerField, composerFocused && styles.composerFieldFocused]}>
                <TextInput
                  ref={commentInputRef}
                  style={styles.composerInput}
                  value={commentText}
                  onChangeText={setCommentText}
                  placeholder="Add a comment..."
                  placeholderTextColor={colors.textTag}
                  onSubmitEditing={handleCommentSubmit}
                  returnKeyType="send"
                  blurOnSubmit={false}
                  onFocus={() => setComposerFocused(true)}
                  onBlur={() => setComposerFocused(false)}
                  accessibilityLabel="Add a comment"
                />
                <PressableScale
                  style={[styles.sendBtn, !canPost && styles.sendBtnDisabled]}
                  scaleTo={pressScale.icon}
                  dimTo={1}
                  onPress={handleCommentSubmit}
                  disabled={!canPost}
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityLabel="Post comment"
                  accessibilityState={{ disabled: !canPost }}
                >
                  <Send size={18} color={canPost ? colors.textOnDark : colors.textMuted} strokeWidth={2} />
                </PressableScale>
              </View>
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  )
}

// Half the space between two photographs (see ReviewPostCard): each cell carries it as padding and
// the row pulls it back at the edges, so the cells are exact fractions of the width.
const PHOTO_INSET = 3
/** "Reply" is a short word: this brings its touch area up to 44 points. */
const REPLY_HIT_SLOP = { top: 8, bottom: 8, left: 12, right: 12 }
const COMMENT_AVATAR = 32

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.backgroundCanvas,
  },
  pressedDim: { opacity: 0.6 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 52,
    // The 24 pt chevron sits in a 44 pt target; this lines its edge up with the page margin.
    paddingHorizontal: spacing.xl - 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
    backgroundColor: colors.backgroundCanvas,
  },
  headerBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBtnPlaceholder: { width: 44, height: 44 },
  headerTitle: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.xs,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
    color: colors.textPrimary,
    pointerEvents: 'none',
  },
  /** Required — KAV without flex:1 collapses and ScrollView gets 0 height */
  keyboardAvoid: {
    flex: 1,
    width: '100%',
  },
  scrollWrap: {
    flex: 1,
    minHeight: 0,
  },
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: spacing['2xl'] },

  // The review: the same parts, sizes and spacing as ReviewPostCard in the feed.
  post: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.base,
  },
  authorMain: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0, paddingRight: spacing.md },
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

  // Comments
  commentsBlock: {
    paddingHorizontal: spacing.xl,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingTop: spacing.base,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  // A reply starts under its parent's text, not under the avatar.
  commentRowIndented: {
    marginLeft: COMMENT_AVATAR + spacing.md,
  },
  commentRowLast: { borderBottomWidth: 0 },
  /** Behind a comment opened from a notification: the whole row, out to the screen edges. */
  commentHighlight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: -spacing.xl,
    right: -spacing.xl,
  },
  commentAvatar: {
    width: COMMENT_AVATAR,
    height: COMMENT_AVATAR,
    borderRadius: COMMENT_AVATAR / 2,
    backgroundColor: colors.backgroundMuted,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentAvatarText: {
    fontSize: fontSizes.micro,
    fontFamily: fontFamilies.interSemiBold,
    letterSpacing: 0.3,
    color: colors.textSecondary,
  },
  commentMain: { flex: 1, minWidth: 0 },
  commentMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: spacing.sm,
    marginBottom: 3,
  },
  commentName: {
    fontSize: fontSizes.meta,
    lineHeight: 16,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    color: colors.textPrimary,
  },
  commentWhen: {
    fontSize: fontSizes.xs,
    lineHeight: 16,
    fontFamily: fontFamilies.frauncesItalic,
    color: colors.textSecondary,
  },
  commentBody: {
    fontSize: 15,
    lineHeight: 22,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
  },
  commentReplyBtn: {
    alignSelf: 'flex-start',
    minHeight: 28,
    justifyContent: 'center',
    marginTop: 2,
  },
  commentReply: {
    fontSize: fontSizes.micro,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.browseAccent,
  },
  // A 44 pt target whose heart lines up with the page margin on the right.
  commentLikeCol: {
    width: 44,
    minHeight: 44,
    marginRight: -14,
    marginTop: -4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  commentLikeCount: {
    fontSize: fontSizes.meta,
    lineHeight: 14,
    fontFamily: fontFamilies.interMedium,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },

  // The comment box: the Concierge composer's shape, with the writer's avatar beside it.
  composer: {
    flexShrink: 0,
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderLight,
    backgroundColor: colors.backgroundCanvas,
  },
  replyHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    minHeight: 24,
  },
  replyHint: {
    fontSize: fontSizes.xs,
    lineHeight: 16,
    color: colors.textSecondary,
    fontFamily: fontFamilies.inter,
  },
  replyCancel: {
    fontSize: fontSizes.xs,
    lineHeight: 16,
    color: colors.browseAccent,
    fontFamily: fontFamilies.interSemiBold,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  composerAvatar: {
    width: COMMENT_AVATAR,
    height: COMMENT_AVATAR,
    borderRadius: COMMENT_AVATAR / 2,
    backgroundColor: colors.backgroundMuted,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerField: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingLeft: 14,
    paddingRight: 6,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.borderInput,
    borderRadius: 12,
    gap: spacing.sm,
  },
  composerFieldFocused: {
    borderColor: colors.textSecondary,
  },
  composerInput: {
    flex: 1,
    minWidth: 0,
    height: 46,
    paddingVertical: 0,
    paddingHorizontal: 2,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: colors.textPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { backgroundColor: colors.backgroundMuted },
})
