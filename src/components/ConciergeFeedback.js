/**
 * Thumbs up / down under one concierge answer. Shown only for answers that came with a trace id
 * (this session's answers, when the server is saving traces).
 *
 * A thumbs up is sent at once. A thumbs down is sent at once too, so the rating is never lost, and
 * then offers three one-tap reasons and an optional note that update it.
 */
import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { ThumbsDown, ThumbsUp } from 'lucide-react-native'
import PressableScale from './ui/PressableScale'
import { pressScale } from '../theme/motion'
import {
  buildConciergeFeedbackBody,
  CONCIERGE_FEEDBACK_NOTE_MAX,
  CONCIERGE_FEEDBACK_REASONS,
} from '../vendor/pulse-web/shared/concierge-client/feedback.js'
import { sendConciergeFeedback } from '../lib/conciergeApi'
import { colors, fontFamilies, fontSizes, spacing } from '../theme'

export default function ConciergeFeedback({ traceId }) {
  const [rating, setRating] = useState(null)
  const [reason, setReason] = useState(null)
  const [note, setNote] = useState('')
  const [noteSent, setNoteSent] = useState(false)
  const [failed, setFailed] = useState(false)
  /** Presentation only: the note box's border darkens while it has the cursor. */
  const [noteFocused, setNoteFocused] = useState(false)

  if (!traceId) return null

  const submit = async (next) => {
    const body = buildConciergeFeedbackBody({ traceId, ...next })
    if (!body) return
    setFailed(false)
    const { error } = await sendConciergeFeedback(body)
    if (error) setFailed(true)
  }

  const rate = (value) => {
    setRating(value)
    setNoteSent(false)
    if (value === 'up') setReason(null)
    submit({ rating: value, reason: value === 'down' ? reason : null, note: value === 'down' ? note : '' })
  }
  const pickReason = (id) => {
    const next = reason === id ? null : id
    setReason(next)
    submit({ rating: 'down', reason: next, note })
  }
  const sendNote = async () => {
    if (!note.trim() || noteSent) return
    await submit({ rating: 'down', reason, note })
    setNoteSent(true)
  }

  // The chosen thumb turns burgundy and fills in; the other stays a quiet outline.
  const thumbProps = (value) =>
    rating === value
      ? { color: colors.browseAccent, fill: CHOSEN_FILL, strokeWidth: 2 }
      : { color: colors.textSecondary, fill: 'transparent', strokeWidth: 1.75 }
  const noteDisabled = !note.trim() || noteSent

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Text style={styles.prompt}>{rating && !failed ? 'Thanks for the feedback.' : 'Was this helpful?'}</Text>
        <PressableScale
          style={styles.thumb}
          scaleTo={pressScale.icon}
          dimTo={0.6}
          haptic="selection"
          onPress={() => rate('up')}
          accessibilityRole="button"
          accessibilityLabel="Helpful"
          accessibilityState={{ selected: rating === 'up' }}
        >
          <ThumbsUp size={18} {...thumbProps('up')} />
        </PressableScale>
        <PressableScale
          style={styles.thumb}
          scaleTo={pressScale.icon}
          dimTo={0.6}
          haptic="selection"
          onPress={() => rate('down')}
          accessibilityRole="button"
          accessibilityLabel="Not helpful"
          accessibilityState={{ selected: rating === 'down' }}
        >
          <ThumbsDown size={18} {...thumbProps('down')} />
        </PressableScale>
      </View>
      {rating === 'down' ? (
        <View style={styles.detail}>
          <View style={styles.reasons}>
            {CONCIERGE_FEEDBACK_REASONS.map((r) => {
              const selected = reason === r.id
              return (
                <PressableScale
                  key={r.id}
                  style={[styles.reason, selected && styles.reasonSelected]}
                  dimTo={selected ? 1 : 0.7}
                  haptic="selection"
                  onPress={() => pickReason(r.id)}
                  hitSlop={REASON_HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.reasonText, selected && styles.reasonTextSelected]}>{r.label}</Text>
                </PressableScale>
              )
            })}
          </View>
          <View style={styles.noteRow}>
            <TextInput
              style={[styles.noteInput, noteFocused && styles.noteInputFocused]}
              value={note}
              onChangeText={(text) => {
                setNote(text)
                setNoteSent(false)
              }}
              placeholder="Anything else? (optional)"
              placeholderTextColor={colors.textMuted}
              maxLength={CONCIERGE_FEEDBACK_NOTE_MAX}
              returnKeyType="send"
              onSubmitEditing={sendNote}
              onFocus={() => setNoteFocused(true)}
              onBlur={() => setNoteFocused(false)}
              accessibilityLabel="Tell us more (optional)"
            />
            <PressableScale
              style={[styles.noteButton, noteDisabled && styles.noteButtonDisabled]}
              haptic="tap"
              onPress={sendNote}
              disabled={noteDisabled}
              accessibilityRole="button"
              accessibilityState={{ disabled: noteDisabled }}
            >
              <Text style={[styles.noteButtonText, noteDisabled && styles.noteButtonTextDisabled]}>
                {noteSent ? 'Sent' : 'Send'}
              </Text>
            </PressableScale>
          </View>
        </View>
      ) : null}
      {failed ? <Text style={styles.error}>Couldn’t save that. Please try again.</Text> : null}
    </View>
  )
}

/** Burgundy (#9d174d) at low strength, inside the chosen thumb. */
const CHOSEN_FILL = 'rgba(157, 23, 77, 0.16)'
/** A reason is 36 points tall; this brings its touch area up to 44. */
const REASON_HIT_SLOP = { top: 4, bottom: 4 }

const styles = StyleSheet.create({
  // Sits flush with the answer's text, which runs the full width of the page.
  wrap: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center' },
  prompt: {
    fontSize: fontSizes.xs,
    lineHeight: 16,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    marginRight: spacing.xs,
  },
  thumb: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detail: { marginTop: spacing.xs, gap: spacing.md },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  reason: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderInput,
    backgroundColor: colors.backgroundElevated,
  },
  reasonSelected: { borderColor: colors.browseAccent, backgroundColor: colors.browseAccent },
  reasonText: { fontSize: fontSizes.xs, lineHeight: 16, fontFamily: fontFamilies.interMedium, color: colors.textPrimary },
  reasonTextSelected: { color: colors.textOnDark },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  noteInput: {
    flex: 1,
    minWidth: 0,
    height: 44,
    paddingVertical: 0,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderInput,
    backgroundColor: colors.backgroundElevated,
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
  },
  noteInputFocused: { borderColor: colors.textSecondary },
  noteButton: {
    height: 44,
    minWidth: 64,
    paddingHorizontal: spacing.base,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.textPrimary,
  },
  noteButtonDisabled: { borderColor: colors.border },
  noteButtonText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textPrimary,
  },
  noteButtonTextDisabled: { color: colors.textMuted },
  error: {
    marginBottom: spacing.xs,
    fontSize: fontSizes.xs,
    lineHeight: 16,
    fontFamily: fontFamilies.inter,
    color: colors.error,
  },
})
