import {
  Modal,
  View,
  Text,
  Pressable,
  Image,
  StyleSheet,
  ActivityIndicator,
  Animated,
  Dimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from 'lucide-react-native'
import { colors, fontFamilies, fontSizes, spacing, durations, pressScale } from '../theme'
import PressableScale from './ui/PressableScale'
import { usePresence } from '../hooks/usePresence'

const { width: W } = Dimensions.get('window')
const IMG_MAX = Math.min(W * 0.92, 420)

/**
 * Full-screen style viewer for a profile avatar. Optional edit actions for the current user only.
 */
export default function ProfilePhotoViewerModal({
  visible,
  onClose,
  avatarUrl,
  initialLetter = '?',
  showEditActions = false,
  onChangePhoto,
  onRemovePhoto,
  busy = false,
}) {
  const insets = useSafeAreaInsets()
  const hasPhoto = !!(avatarUrl && String(avatarUrl).trim())
  // The backdrop fades and the photograph settles into place; both run back out on close.
  const { mounted, progress, reduced } = usePresence(visible, {
    inDuration: durations.base,
    outDuration: durations.fast,
  })
  const photoMotion = reduced
    ? null
    : { transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] }) }] }

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View
        style={[
          styles.root,
          { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, spacing.base), opacity: progress },
        ]}
        accessibilityViewIsModal
      >
        <View style={styles.topBar}>
          <PressableScale
            onPress={onClose}
            style={styles.closeBtn}
            scaleTo={pressScale.icon}
            dimTo={0.6}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <X size={24} color={colors.textOnDark} strokeWidth={1.75} />
          </PressableScale>
        </View>

        <Pressable style={styles.centerArea} onPress={onClose}>
          <Animated.View style={photoMotion}>
            <Pressable style={styles.imageShell} onPress={(e) => e.stopPropagation()}>
              {hasPhoto ? (
                <Image
                  source={{ uri: avatarUrl }}
                  style={styles.image}
                  resizeMode="contain"
                />
              ) : (
                <View style={styles.placeholderLarge}>
                  <Text style={styles.placeholderLetter}>{(initialLetter || '?').charAt(0).toUpperCase()}</Text>
                </View>
              )}
            </Pressable>
          </Animated.View>
        </Pressable>

        {showEditActions ? (
          <View style={styles.actions}>
            <PressableScale
              style={styles.primaryBtn}
              onPress={() => !busy && onChangePhoto?.()}
              disabled={busy}
              haptic="tap"
              accessibilityRole="button"
              accessibilityLabel={hasPhoto ? 'Change profile photo' : 'Add profile photo'}
              accessibilityState={{ disabled: busy, busy }}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.textOnDark} />
              ) : (
                <Text style={styles.primaryBtnText}>{hasPhoto ? 'Change photo' : 'Add photo'}</Text>
              )}
            </PressableScale>
            {hasPhoto && onRemovePhoto ? (
              <PressableScale
                style={styles.secondaryBtn}
                onPress={() => !busy && onRemovePhoto()}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="Remove profile photo"
                accessibilityState={{ disabled: busy }}
              >
                <Text style={[styles.secondaryBtnText, busy ? styles.textDisabled : null]}>Remove photo</Text>
              </PressableScale>
            ) : null}
          </View>
        ) : null}
      </Animated.View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.94)',
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerArea: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
  },
  imageShell: {
    maxWidth: IMG_MAX,
    maxHeight: IMG_MAX,
    width: IMG_MAX,
    height: IMG_MAX,
    borderRadius: IMG_MAX / 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  placeholderLarge: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundMuted,
  },
  placeholderLetter: {
    fontSize: 120,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textMuted,
  },
  actions: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    gap: spacing.xs,
  },
  primaryBtn: {
    backgroundColor: colors.browseAccent,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  primaryBtnText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    color: colors.textOnDark,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  secondaryBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    color: 'rgba(255,255,255,0.75)',
  },
  // PressableScale drives the button's own opacity, so the disabled look goes on the label.
  textDisabled: { opacity: 0.55 },
})
