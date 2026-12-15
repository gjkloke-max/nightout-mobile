/**
 * What the tour looks like: the app dimmed, one thing left clear, and a short card beside it.
 *
 * It sits over the whole app as an ordinary view (not a Modal), so the real screens stay live
 * underneath. The dimmed area is four plain rectangles around the clear one; they take touches, and
 * the clear one lets them through when the step says its control can be used.
 */
import { useEffect, useRef, useState } from 'react'
import { Animated, BackHandler, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors, durations, easings, fontFamilies, fontSizes, spacing } from '../theme'
import { usePresence } from '../hooks/usePresence'
import { useReducedMotion } from '../hooks/useReducedMotion'
import PressableScale from '../components/ui/PressableScale'
import { useTour, useTourStep } from './TourContext'
import { COUNTED_STEP_IDS } from './tourSteps'

/** How long to look for a step's target before showing the card without a highlight. */
const TARGET_WAIT_MS = 3000
const LOOK_EVERY_MS = 120
/** Once found, how often to check that it has not moved (a list loading, the keyboard opening). */
const FOLLOW_EVERY_MS = 400
const DEFAULT_PAD = { x: 6, top: 6, bottom: 6 }
const CARD_GAP = 14
const DIM = 0.62
const DIM_LIGHT = 0.32

/** A view's place in the window, or null (it is gone, or has no size yet). */
function measure(node) {
  return new Promise((resolve) => {
    if (!node || typeof node.measureInWindow !== 'function') return resolve(null)
    const giveUp = setTimeout(() => resolve(null), 300)
    try {
      node.measureInWindow((x, y, w, h) => {
        clearTimeout(giveUp)
        resolve(Number.isFinite(x) && Number.isFinite(y) && w > 0 && h > 0 ? { x, y, w, h } : null)
      })
    } catch {
      clearTimeout(giveUp)
      resolve(null)
    }
  })
}

const near = (a, b) => Math.abs(a - b) <= 1
const sameRect = (a, b) => !!a && !!b && near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w) && near(a.h, b.h)

export default function TourOverlay() {
  const step = useTourStep()
  const tour = useTour()
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()

  const visible = !!step && step.kind !== 'quiet'
  const { mounted, progress } = usePresence(visible, { inDuration: durations.base, outDuration: durations.fast })
  // Kept while the overlay fades out after the last step.
  const lastStep = useRef(step)
  if (visible) lastStep.current = step
  const shown = visible ? step : lastStep.current

  const rootRef = useRef(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  // The clear area, in this view's own coordinates; null when nothing is pointed at.
  const [rect, setRect] = useState(null)
  // The step whose card is up: its target has been found, or looked for long enough.
  const [cardFor, setCardFor] = useState(null)
  const tourRef = useRef(tour)
  tourRef.current = tour

  // ---------------------------------------------------------------- finding the target
  useEffect(() => {
    if (!visible) {
      setRect(null)
      setCardFor(null)
      return undefined
    }
    setCardFor(null)
    if (!step.sameScreen) setRect(null)

    let stopped = false
    let timer = null
    if (!step.target) {
      setRect(null)
      timer = setTimeout(() => !stopped && setCardFor(step.id), step.delayMs || 0)
      return () => {
        stopped = true
        clearTimeout(timer)
      }
    }

    const started = Date.now()
    const pad = { ...DEFAULT_PAD, ...(step.pad || {}) }
    let previous = null
    let found = false

    const look = async () => {
      if (stopped) return
      const [target, root] = await Promise.all([measure(tourRef.current.getTarget(step.target)), measure(rootRef.current)])
      if (stopped) return
      let next = null
      if (target && root) {
        const x = Math.max(0, target.x - root.x - pad.x)
        const y = Math.max(0, target.y - root.y - pad.top)
        const right = Math.min(root.w, target.x - root.x + target.w + pad.x)
        const bottom = Math.min(root.h, target.y - root.y + target.h + pad.bottom + (step.extendDownShare || 0) * root.h)
        if (right - x > 8 && bottom - y > 8) next = { x, y, w: right - x, h: bottom - y }
      }
      // Two looks that agree: a screen still sliding into place is not measured halfway.
      if (next && sameRect(previous, next)) {
        found = true
        setRect((current) => (sameRect(current, next) ? current : next))
        setCardFor(step.id)
      } else if (!found && Date.now() - started > TARGET_WAIT_MS) {
        setRect(null)
        setCardFor(step.id)
      }
      previous = next
      timer = setTimeout(look, found && sameRect(previous, next) ? FOLLOW_EVERY_MS : LOOK_EVERY_MS)
    }
    timer = setTimeout(look, step.settleMs ?? 200)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step?.id, visible])

  // ---------------------------------------------------------------- the clear area, moving
  const hx = useRef(new Animated.Value(0)).current
  const hy = useRef(new Animated.Value(0)).current
  const hw = useRef(new Animated.Value(0)).current
  const hh = useRef(new Animated.Value(0)).current
  const open = useRef(false)

  useEffect(() => {
    if (!size.w) return
    const to = (value, toValue) =>
      Animated.timing(value, { toValue, duration: reduced ? 0 : 280, easing: easings.inOut, useNativeDriver: false })
    if (rect) {
      if (!open.current) {
        // Opens from its own middle, not from wherever the last one closed.
        hx.setValue(rect.x + rect.w / 2)
        hy.setValue(rect.y + rect.h / 2)
        hw.setValue(0)
        hh.setValue(0)
      }
      open.current = true
      Animated.parallel([to(hx, rect.x), to(hy, rect.y), to(hw, rect.w), to(hh, rect.h)]).start()
    } else if (open.current) {
      open.current = false
      // Closes at once: the next screen is already arriving underneath.
      hw.setValue(0)
      hh.setValue(0)
    }
  }, [rect, size.w, reduced, hx, hy, hw, hh])

  // ---------------------------------------------------------------- dimming, card, ring
  const dim = useRef(new Animated.Value(DIM)).current
  useEffect(() => {
    if (!visible) return
    Animated.timing(dim, { toValue: step.light ? DIM_LIGHT : DIM, duration: durations.base, useNativeDriver: true }).start()
  }, [visible, step?.light, dim])

  const cardIn = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!cardFor) return
    cardIn.setValue(0)
    Animated.timing(cardIn, { toValue: 1, duration: reduced ? 0 : durations.base, easing: easings.out, useNativeDriver: true }).start()
  }, [cardFor, cardIn, reduced])

  const pulse = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!rect || reduced) return undefined
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: easings.inOut, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, easing: easings.inOut, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [rect, reduced, pulse])

  // Android's back button leaves the tour (it can be taken again from Settings).
  useEffect(() => {
    if (!visible) return undefined
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step.id === 'done') tour.next()
      else tour.skip()
      return true
    })
    return () => sub.remove()
  }, [visible, step?.id, tour])

  if (!mounted || !shown) return null

  const cardUp = visible && cardFor === step.id
  const counted = COUNTED_STEP_IDS.indexOf(shown.id)
  const total = COUNTED_STEP_IDS.length

  // Where the card goes: beside the clear area, on whichever side has the room.
  let cardPlace = styles.cardCentered
  let cardStyle = null
  if (rect && shown.target) {
    const roomBelow = size.h - insets.bottom - (rect.y + rect.h)
    const roomAbove = rect.y - insets.top
    if (roomBelow >= 240 || roomBelow >= roomAbove) cardStyle = { top: rect.y + rect.h + CARD_GAP }
    else cardStyle = { bottom: size.h - rect.y + CARD_GAP }
    cardPlace = styles.cardFloating
  } else if (shown.target || shown.placement === 'bottom') {
    cardStyle = { bottom: insets.bottom + 96 }
    cardPlace = styles.cardFloating
  }

  const block = { onStartShouldSetResponder: () => true }

  return (
    <Animated.View
      ref={rootRef}
      collapsable={false}
      style={[StyleSheet.absoluteFill, { opacity: progress }]}
      pointerEvents={visible ? 'box-none' : 'none'}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {/* The dimmed app: above, below, left and right of the clear area. */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: dim }]} pointerEvents="box-none">
        <Animated.View {...block} style={[styles.dim, { left: 0, right: 0, top: 0, height: hy }]} />
        <Animated.View {...block} style={[styles.dim, { left: 0, right: 0, top: Animated.add(hy, hh), bottom: 0 }]} />
        <Animated.View {...block} style={[styles.dim, { left: 0, top: hy, width: hx, height: hh }]} />
        <Animated.View {...block} style={[styles.dim, { left: Animated.add(hx, hw), right: 0, top: hy, height: hh }]} />
      </Animated.View>

      {rect ? (
        <Animated.View
          {...(shown.touchable ? {} : block)}
          pointerEvents={shown.touchable ? 'none' : 'auto'}
          style={[styles.hole, { left: hx, top: hy, width: hw, height: hh }]}
        >
          <View style={styles.ring} pointerEvents="none" />
          <Animated.View style={[styles.ringOuter, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6] }) }]} pointerEvents="none" />
        </Animated.View>
      ) : null}

      {cardUp ? (
        <View style={[StyleSheet.absoluteFill, cardPlace]} pointerEvents="box-none">
          <Animated.View
            accessibilityViewIsModal
            accessibilityLiveRegion="polite"
            style={[
              styles.card,
              cardStyle ? styles.cardFloatingCard : null,
              cardStyle,
              { opacity: cardIn, transform: [{ translateY: cardIn.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] },
            ]}
          >
            {counted >= 0 ? (
              <>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${((counted + 1) / total) * 100}%` }]} />
                </View>
                <View style={styles.cardTop}>
                  <Text style={styles.counter}>
                    {counted + 1} of {total}
                  </Text>
                  <PressableScale
                    style={styles.skip}
                    dimTo={0.6}
                    hitSlop={12}
                    onPress={tour.skip}
                    accessibilityRole="button"
                    accessibilityLabel="Skip the tour"
                  >
                    <Text style={styles.skipText}>Skip tour</Text>
                  </PressableScale>
                </View>
              </>
            ) : null}
            <Text style={[styles.title, counted < 0 && styles.titleLarge]} accessibilityRole="header">
              {shown.title}
            </Text>
            <Text style={styles.body}>{shown.body}</Text>
            <PressableScale style={styles.primaryBtn} haptic="tap" onPress={tour.primary} accessibilityRole="button">
              <Text style={styles.primaryBtnText}>{shown.primary || 'Next'}</Text>
            </PressableScale>
            {shown.secondary ? (
              <PressableScale style={styles.secondaryBtn} dimTo={0.6} onPress={tour.skip} accessibilityRole="button">
                <Text style={styles.secondaryBtnText}>{shown.secondary}</Text>
              </PressableScale>
            ) : null}
          </Animated.View>
        </View>
      ) : null}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  dim: { position: 'absolute', backgroundColor: '#000' },
  hole: { position: 'absolute' },
  ring: { ...StyleSheet.absoluteFill, borderWidth: 2, borderColor: colors.textOnDark },
  ringOuter: { position: 'absolute', left: -5, right: -5, top: -5, bottom: -5, borderWidth: 2, borderColor: colors.textOnDark },
  cardCentered: { justifyContent: 'center', paddingHorizontal: spacing.xl },
  cardFloating: {},
  cardFloatingCard: { position: 'absolute', left: spacing.xl, right: spacing.xl, width: undefined },
  // Like the app's sheets: it floats, so it has a shadow, and its corners are square.
  card: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.backgroundElevated,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 12,
  },
  progressTrack: { position: 'absolute', left: 0, right: 0, top: 0, height: 3, backgroundColor: colors.border },
  progressFill: { height: 3, backgroundColor: colors.browseAccent },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  counter: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.browseAccent,
  },
  skip: { minHeight: 24, justifyContent: 'center' },
  skipText: { fontSize: fontSizes.sm, fontFamily: fontFamilies.interMedium, color: colors.textSecondary },
  title: { fontSize: fontSizes.xl, lineHeight: 26, fontFamily: fontFamilies.frauncesRegular, color: colors.textPrimary, marginBottom: spacing.xs },
  titleLarge: { fontSize: 28, lineHeight: 34, marginBottom: spacing.sm },
  body: { fontSize: 15, lineHeight: 22, fontFamily: fontFamilies.inter, color: colors.textSecondary },
  primaryBtn: {
    marginTop: spacing.lg,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
  },
  primaryBtnText: {
    color: colors.textOnDark,
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  secondaryBtn: { marginTop: spacing.xs, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  secondaryBtnText: { color: colors.textSecondary, fontSize: fontSizes.sm, fontFamily: fontFamilies.interMedium },
})
