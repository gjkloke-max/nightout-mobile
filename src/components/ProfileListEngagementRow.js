import { View, Text, StyleSheet, Share } from 'react-native'
import { Heart, Share2 } from 'lucide-react-native'
import { colors, fontSizes, iconSizes, fontFamilies, spacing, hitSlop } from '../theme'
import { buildListShareMessage } from '../utils/listShare'
import PressableScale from './ui/PressableScale'
import { SkeletonBlock } from './ui/Skeleton'

/** Lines the row up under the list's name: the list thumbnail (56) plus the gap beside it. */
const TEXT_INSET = 56 + spacing.md

/** Like + share for list rows on friend profile (matches web ProfileListEngagementRow). */
export default function ProfileListEngagementRow({
  likeCount,
  liked,
  loading,
  likeDisabled,
  onLike,
  shareUrl,
  shareTitle,
  currentUserId,
}) {
  const handleShare = async () => {
    if (!shareUrl) return
    try {
      await Share.share({
        message: `${buildListShareMessage({ listName: shareTitle, isOwn: false })}\n\n${shareUrl}`,
        title: shareTitle || 'List',
      })
    } catch {
      /* cancelled */
    }
  }

  if (loading) {
    // Holds the row's height, so the list does not jump when the count arrives.
    return (
      <View style={styles.row} accessibilityRole="progressbar" accessibilityLabel="Loading">
        <SkeletonBlock style={styles.loadingBlock} />
      </View>
    )
  }

  return (
    <View style={styles.row}>
      <PressableScale
        style={styles.actionBtn}
        onPress={onLike}
        disabled={!currentUserId || likeDisabled}
        haptic="selection"
        hitSlop={hitSlop.sm}
        accessibilityRole="button"
        accessibilityLabel={liked ? 'Unlike' : 'Like'}
        accessibilityValue={{ text: String(likeCount ?? 0) }}
        accessibilityState={{ disabled: !currentUserId || !!likeDisabled, selected: !!liked }}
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
        onPress={handleShare}
        haptic="tap"
        hitSlop={hitSlop.sm}
        accessibilityRole="button"
        accessibilityLabel="Share list"
      >
        <Share2 size={iconSizes.card} color={colors.textSecondary} strokeWidth={2} />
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
    paddingLeft: TEXT_INSET,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    minWidth: 44,
  },
  actionText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  actionTextActive: {
    color: colors.browseAccent,
  },
  loadingBlock: {
    width: 72,
    height: 12,
  },
})
