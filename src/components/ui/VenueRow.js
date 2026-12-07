import { StyleSheet, Text, View } from 'react-native'
import { colors, fontFamilies, spacing } from '../../theme'
import { pressScale } from '../../theme/motion'
import PressableScale from './PressableScale'
import FadeImage from './FadeImage'
import RatingBadge from './RatingBadge'

/**
 * A venue in a list. One row for the whole app, so a venue reads the same wherever it turns up:
 * photograph, name, rating, neighbourhood, then its tags.
 *
 * Sizes:
 * - 'feature': browsing lists (Trending, For You). A taller photograph and a larger name.
 * - 'standard': ranked and saved lists.
 * - 'compact': search results and tight places (map preview, pickers).
 *
 * The row only presents what it is given. `tags` is a list of short labels; empty and repeated
 * ones are dropped, as is one that only repeats the neighbourhood printed on the line above, so a
 * venue never shows the same word twice.
 */
export default function VenueRow({
  name,
  photoUrl,
  rating,
  neighborhood,
  tags,
  size = 'feature',
  rank,
  nameAccessory,
  footer,
  trailing,
  divider = true,
  onPress,
  onLongPress,
  style,
  accessibilityHint,
}) {
  const dims = SIZES[size] || SIZES.feature
  const shownTags = uniqueLabels(tags, neighborhood)
  const hasOwnControls = Boolean(footer || trailing)
  const label = [rank != null ? `Number ${rank}` : null, name, neighborhood, rating && rating !== '—' ? `rated ${rating}` : null]
    .filter(Boolean)
    .join(', ')

  return (
    <PressableScale
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress && !onLongPress}
      scaleTo={pressScale.card}
      dimTo={0.9}
      style={[styles.row, dims.row, divider ? styles.rowDivider : null, style]}
      // A row that carries its own controls (Remove, Add) must not swallow them: a screen reader
      // then reads the row's parts and reaches each control separately.
      accessible={hasOwnControls ? false : undefined}
      accessibilityRole={hasOwnControls ? undefined : 'button'}
      accessibilityLabel={hasOwnControls ? undefined : label}
      accessibilityHint={accessibilityHint}
    >
      {rank != null ? (
        <Text style={[styles.rank, dims.rank]} maxFontSizeMultiplier={1.2}>
          {rank}
        </Text>
      ) : null}
      <FadeImage uri={photoUrl} style={dims.image} iconSize={dims.icon} />
      <View style={styles.body}>
        <View style={styles.titleRow}>
          <View style={styles.nameWrap}>
            <Text style={[styles.name, dims.name]} numberOfLines={2}>
              {name || 'Unknown'}
              {nameAccessory ? ' ' : null}
              {nameAccessory || null}
            </Text>
          </View>
          {rating != null ? <RatingBadge value={rating} size={dims.badge} style={styles.badge} /> : null}
        </View>
        {neighborhood ? (
          <Text style={[styles.hood, dims.hood]} numberOfLines={1}>
            {String(neighborhood).toUpperCase()}
          </Text>
        ) : null}
        {shownTags.length > 0 ? (
          <Text style={[styles.tags, dims.tags]} numberOfLines={1}>
            {shownTags.join(' · ')}
          </Text>
        ) : null}
        {footer || null}
      </View>
      {trailing || null}
    </PressableScale>
  )
}

function uniqueLabels(tags, alreadyShown) {
  const seen = new Set()
  if (typeof alreadyShown === 'string' && alreadyShown.trim()) seen.add(alreadyShown.trim().toLowerCase())
  const out = []
  for (const tag of Array.isArray(tags) ? tags : []) {
    const text = typeof tag === 'string' ? tag.trim() : ''
    const key = text.toLowerCase()
    if (!text || seen.has(key)) continue
    seen.add(key)
    out.push(text)
  }
  return out
}

const SIZES = {
  feature: {
    row: { paddingVertical: spacing.md + 2 },
    image: { width: 104, height: 124 },
    icon: 24,
    name: { fontSize: 22, lineHeight: 27 },
    hood: { marginTop: 6 },
    tags: { fontSize: 15, lineHeight: 20, marginTop: 5 },
    rank: { fontSize: 20, width: 30 },
    badge: 'md',
  },
  standard: {
    row: { paddingVertical: spacing.md },
    image: { width: 84, height: 96 },
    icon: 22,
    name: { fontSize: 19, lineHeight: 24 },
    hood: { marginTop: 5 },
    tags: { fontSize: 14, lineHeight: 19, marginTop: 4 },
    rank: { fontSize: 18, width: 28 },
    badge: 'md',
  },
  compact: {
    row: { paddingVertical: spacing.md - 2 },
    image: { width: 68, height: 76 },
    icon: 20,
    name: { fontSize: 18, lineHeight: 23 },
    hood: { marginTop: 4 },
    tags: { fontSize: 14, lineHeight: 18, marginTop: 3 },
    rank: { fontSize: 16, width: 24 },
    badge: 'sm',
  },
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  rank: {
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textMuted,
    textAlign: 'left',
  },
  body: {
    flex: 1,
    minWidth: 0,
    marginLeft: spacing.base,
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  nameWrap: { flex: 1, minWidth: 0 },
  name: {
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  // Sits on the first line of the name, whatever size the name is.
  badge: { marginTop: 1 },
  // Where it is: small Inter capitals, the same voice as the labels on the venue page.
  hood: {
    fontFamily: fontFamilies.interMedium,
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 1.1,
    color: colors.textSecondary,
  },
  // What it is: Fraunces italic, as a line of prose rather than a row of chips.
  tags: {
    fontFamily: fontFamilies.frauncesItalic,
    color: colors.textSecondary,
  },
})
