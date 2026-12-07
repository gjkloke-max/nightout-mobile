import { View, Text, StyleSheet } from 'react-native'
import { Heart, MessageCircle } from 'lucide-react-native'
import { colors, fontSizes, iconSizes, fontFamilies, spacing, hitSlop } from '../theme'
import PressableScale from './ui/PressableScale'
import { SkeletonBlock } from './ui/Skeleton'

/**
 * Likes + comments row for profile review cards (matches ReviewPostCard / Figma profile reviews).
 */
export default function ProfileReviewEngagementRow({
  likeCount,
  commentCount,
  liked,
  loading,
  onLike,
  onCommentPress,
  currentUserId,
}) {
  if (loading) {
    // Holds the row's height, so the review does not jump when the counts arrive.
    return (
      <View style={styles.row} accessibilityRole="progressbar" accessibilityLabel="Loading engagement">
        <SkeletonBlock style={styles.loadingBlock} />
      </View>
    )
  }

  return (
    <View style={styles.row}>
      <PressableScale
        style={styles.actionBtn}
        onPress={onLike}
        disabled={!currentUserId}
        haptic="selection"
        hitSlop={hitSlop.sm}
        accessibilityRole="button"
        accessibilityLabel={liked ? 'Unlike' : 'Like'}
        accessibilityValue={{ text: String(likeCount ?? 0) }}
        accessibilityState={{ disabled: !currentUserId, selected: !!liked }}
      >
        <Heart
          size={iconSizes.card}
          color={liked ? colors.browseAccent : colors.textSecondary}
          fill={liked ? colors.browseAccent : 'transparent'}
          strokeWidth={2}
        />
        <Text style={[styles.actionText, liked ? styles.actionTextActive : null]}>{likeCount}</Text>
      </PressableScale>
      <PressableScale
        style={styles.actionBtn}
        onPress={onCommentPress}
        hitSlop={hitSlop.sm}
        accessibilityRole="button"
        accessibilityLabel="Comments"
        accessibilityValue={{ text: String(commentCount ?? 0) }}
      >
        <MessageCircle size={iconSizes.card} color={colors.textSecondary} strokeWidth={2} />
        <Text style={styles.actionText}>{commentCount}</Text>
      </PressableScale>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: 44,
    marginTop: spacing.xs,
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
  actionTextActive: {
    color: colors.browseAccent,
  },
  loadingBlock: {
    width: 96,
    height: 12,
  },
})
