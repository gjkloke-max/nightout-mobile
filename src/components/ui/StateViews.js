import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { colors, fontFamilies, fontSizes, spacing } from '../../theme'
import FadeInView from './FadeInView'
import PressableScale from './PressableScale'

/**
 * The three states every list and screen has besides its content, drawn the same way everywhere:
 * waiting, nothing here, and something went wrong.
 */

/** A quiet centred spinner, for places where a placeholder layout would not make sense. */
export function LoadingState({ label, style }) {
  return (
    <View style={[styles.center, style]} accessibilityRole="progressbar" accessibilityLabel={label || 'Loading'}>
      <ActivityIndicator size="small" color={colors.browseAccent} />
      {label ? <Text style={styles.loadingLabel}>{label}</Text> : null}
    </View>
  )
}

/**
 * Nothing to show. `title` in Fraunces, a line of plain explanation, and at most one action.
 * `icon` is a lucide icon component.
 */
export function EmptyState({ icon: Icon, title, message, actionLabel, onAction, style }) {
  return (
    <FadeInView style={[styles.center, style]}>
      {Icon ? (
        <View style={styles.iconWrap}>
          <Icon size={22} color={colors.textSecondary} strokeWidth={1.5} />
        </View>
      ) : null}
      {title ? <Text style={styles.emptyTitle}>{title}</Text> : null}
      {message ? <Text style={styles.emptyMessage}>{message}</Text> : null}
      {actionLabel && onAction ? (
        <PressableScale style={styles.action} onPress={onAction} haptic="tap" accessibilityRole="button">
          <Text style={styles.actionLabel}>{actionLabel}</Text>
        </PressableScale>
      ) : null}
    </FadeInView>
  )
}

/** Something failed. Says so plainly and, where it can be retried, offers to. */
export function ErrorNotice({ message, onRetry, retryLabel = 'Try again', style }) {
  if (!message) return null
  return (
    <View style={[styles.notice, style]} accessibilityRole="alert">
      <Text style={styles.noticeText}>{message}</Text>
      {onRetry ? (
        <PressableScale onPress={onRetry} haptic="tap" hitSlop={12} accessibilityRole="button">
          <Text style={styles.noticeAction}>{retryLabel}</Text>
        </PressableScale>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing['2xl'],
    paddingVertical: spacing['2xl'],
  },
  loadingLabel: {
    marginTop: spacing.md,
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.sm,
    color: colors.textMuted,
  },
  iconWrap: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderInput,
    marginBottom: spacing.base,
  },
  emptyTitle: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes.xl,
    lineHeight: 26,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  emptyMessage: {
    marginTop: spacing.sm,
    maxWidth: 300,
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.sm,
    lineHeight: 21,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  action: {
    marginTop: spacing.lg,
    minHeight: 44,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
  },
  actionLabel: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.base,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(251, 44, 54, 0.35)',
    backgroundColor: 'rgba(251, 44, 54, 0.05)',
  },
  noticeText: {
    flex: 1,
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.sm,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  noticeAction: {
    fontFamily: fontFamilies.interSemiBold,
    fontSize: fontSizes.sm,
    color: colors.browseAccent,
  },
})
