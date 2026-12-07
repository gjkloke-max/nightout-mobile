/**
 * Reason picker for reporting content, shared by every surface that can be reported.
 *
 * Deliberately a modal rather than an Alert: there are seven reasons plus an optional free-text
 * box, and Alert on iOS degrades badly past three buttons. Keeping it in one component also means
 * the reasons and the wording cannot drift between the places a report can be filed from.
 */
import { useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check } from 'lucide-react-native'
import { colors, fontFamilies, fontSizes, spacing } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from './ui/PressableScale'
import { ErrorNotice } from './ui/StateViews'
import { usePresence } from '../hooks/usePresence'
import { haptics } from '../utils/haptics'
import { REPORT_REASONS, submitReport } from '../services/contentReports'

/**
 * @param {object} props
 * @param {boolean} props.visible
 * @param {() => void} props.onClose
 * @param {string} props.contentType one of REPORT_CONTENT_TYPE
 * @param {string|number} props.contentId
 * @param {string|null} [props.reportedUserId]
 * @param {string} [props.title]
 * @param {(result: { blocked?: boolean }) => void} [props.onReported]
 * @param {() => Promise<void>|void} [props.onAlsoBlock] when given, offers blocking after reporting
 */
export default function ReportContentModal({
  visible,
  onClose,
  contentType,
  contentId,
  reportedUserId,
  title = 'Report content',
  onReported,
  onAlsoBlock,
}) {
  const [reason, setReason] = useState(null)
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [sent, setSent] = useState(false)
  // Presentation only: the sheet's slide in and out, the room it leaves for the home indicator,
  // and the note box's focus border.
  const presence = usePresence(visible)
  const insets = useSafeAreaInsets()
  const [detailsFocused, setDetailsFocused] = useState(false)

  const reset = () => {
    setReason(null)
    setDetails('')
    setBusy(false)
    setError(null)
    setSent(false)
  }

  const close = () => {
    reset()
    onClose?.()
  }

  const send = async () => {
    if (!reason || busy) return
    setBusy(true)
    setError(null)
    const { error: err } = await submitReport({
      contentType,
      contentId,
      reportedUserId,
      reason,
      details,
    })
    setBusy(false)
    if (err) {
      setError(err.message)
      return
    }
    haptics.success()
    // Reporting and blocking are different decisions, so the block is offered rather than implied.
    if (onAlsoBlock) {
      setSent(true)
      return
    }
    onReported?.({ blocked: false })
    close()
  }

  const blockToo = async () => {
    setBusy(true)
    await onAlsoBlock?.()
    setBusy(false)
    onReported?.({ blocked: true })
    close()
  }

  return (
    <Modal visible={presence.mounted} transparent statusBarTranslucent animationType="none" onRequestClose={close}>
      {/* The sheet rides above the keyboard, so the note box and the buttons stay in reach. */}
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <Animated.View style={[styles.backdrop, { opacity: presence.progress }]}>
          <Pressable style={styles.backdropPress} onPress={close} accessibilityRole="button" accessibilityLabel="Close" />
        </Animated.View>
        <Animated.View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, spacing.base) + spacing.sm },
            presence.reduced
              ? { opacity: presence.progress }
              : {
                  transform: [
                    {
                      translateY: presence.progress.interpolate({ inputRange: [0, 1], outputRange: [SHEET_TRAVEL, 0] }),
                    },
                  ],
                },
          ]}
          accessibilityViewIsModal
        >
          {sent ? (
            <View>
              <Text style={styles.title} accessibilityRole="header">
                Report sent
              </Text>
              <Text style={styles.body}>
                Thanks — we review every report. You can also stop seeing this person entirely.
              </Text>
              <PressableScale
                style={styles.primaryBtn}
                dimTo={1}
                haptic="warning"
                onPress={blockToo}
                disabled={busy}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy, busy }}
              >
                {busy ? (
                  <ActivityIndicator size="small" color={colors.textOnDark} />
                ) : (
                  <Text style={styles.primaryBtnText}>Block this person</Text>
                )}
              </PressableScale>
              <PressableScale style={styles.secondaryBtn} onPress={close} disabled={busy} accessibilityRole="button">
                <Text style={styles.secondaryBtnText}>Not now</Text>
              </PressableScale>
            </View>
          ) : (
            <View style={styles.form}>
              <Text style={styles.title} accessibilityRole="header">
                {title}
              </Text>
              <Text style={styles.body}>Why are you reporting this?</Text>
              <ScrollView
                style={styles.reasons}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                accessibilityRole="radiogroup"
              >
                {REPORT_REASONS.map((r, index) => {
                  const selected = reason === r
                  return (
                    <PressableScale
                      key={r}
                      style={[styles.reason, index === 0 && styles.reasonFirst]}
                      scaleTo={pressScale.card}
                      dimTo={0.7}
                      onPress={() => {
                        haptics.selection()
                        setReason(r)
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected, checked: selected }}
                    >
                      <Text style={[styles.reasonText, selected && styles.reasonTextSelected]}>{r}</Text>
                      {selected ? <Check size={18} color={colors.browseAccent} strokeWidth={2} /> : null}
                    </PressableScale>
                  )
                })}
              </ScrollView>
              <TextInput
                style={[styles.details, detailsFocused && styles.detailsFocused]}
                placeholder="Anything else we should know? (optional)"
                placeholderTextColor={colors.textMuted}
                value={details}
                onChangeText={setDetails}
                multiline
                maxLength={1000}
                onFocus={() => setDetailsFocused(true)}
                onBlur={() => setDetailsFocused(false)}
              />
              <ErrorNotice message={error} style={styles.error} />
              <PressableScale
                style={[styles.primaryBtn, !reason && !busy && styles.primaryBtnDisabled]}
                dimTo={1}
                onPress={send}
                disabled={!reason || busy}
                accessibilityRole="button"
                accessibilityState={{ disabled: !reason || busy, busy }}
              >
                {busy ? (
                  <ActivityIndicator size="small" color={colors.textOnDark} />
                ) : (
                  <Text style={[styles.primaryBtnText, !reason && styles.primaryBtnTextDisabled]}>Send report</Text>
                )}
              </PressableScale>
              <PressableScale style={styles.secondaryBtn} onPress={close} disabled={busy} accessibilityRole="button">
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </PressableScale>
            </View>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

/** How far the sheet travels as it slides in: a little more than it is ever tall. */
const SHEET_TRAVEL = 640

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(24,24,27,0.4)' },
  backdropPress: { flex: 1 },
  sheet: {
    maxHeight: '92%',
    flexShrink: 1,
    backgroundColor: colors.backgroundElevated,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderInput,
    paddingTop: spacing.xl,
    paddingHorizontal: spacing.xl,
  },
  // Lets the list of reasons give up height when the keyboard is up on a small phone.
  form: { flexShrink: 1 },
  title: {
    fontSize: fontSizes.xl,
    lineHeight: 26,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  body: {
    fontSize: fontSizes.sm,
    lineHeight: 20,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  reasons: { maxHeight: 264, flexShrink: 1 },
  // Flat rows with a hairline between them; the chosen one is marked with a tick.
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 48,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  reasonFirst: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderInput,
  },
  reasonText: {
    flex: 1,
    fontSize: fontSizes.sm,
    lineHeight: 20,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
  },
  reasonTextSelected: { fontFamily: fontFamilies.interSemiBold },
  details: {
    borderWidth: 1,
    borderColor: colors.borderInput,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    minHeight: 72,
    maxHeight: 120,
    textAlignVertical: 'top',
    fontSize: fontSizes.sm,
    lineHeight: 20,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
    marginTop: spacing.base,
  },
  detailsFocused: { borderColor: colors.textPrimary },
  error: { marginTop: spacing.md },
  primaryBtn: {
    marginTop: spacing.lg,
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundDark,
  },
  primaryBtnDisabled: { backgroundColor: colors.backgroundMuted },
  primaryBtnText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
  primaryBtnTextDisabled: { color: colors.textMuted },
  secondaryBtn: {
    marginTop: spacing.xs,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    color: colors.textSecondary,
  },
})
