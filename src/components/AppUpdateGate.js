/**
 * Asks people to update when a newer build is recommended, and stops the app when this build is
 * older than the minimum we support.
 *
 * It wraps the whole app. Until a check says otherwise the app renders as usual, so a slow or failed
 * check costs nothing. The check runs at launch and each time the app returns to the foreground,
 * so raising the minimum reaches people who keep the app open.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { checkForUpdate, dismissUpdate, openStore } from '../lib/appUpdate'
import { colors, fontFamilies, fontSizes, spacing } from '../theme'
import { usePresence } from '../hooks/usePresence'
import PressableScale from './ui/PressableScale'

/** Returning to the foreground re-checks, but not more often than this. */
const RECHECK_MS = 60 * 1000

const REQUIRED_TEXT = 'This version of Brio is no longer supported. Update to keep using the app.'
const AVAILABLE_TEXT = 'A newer version of Brio is ready, with fixes and improvements.'

export default function AppUpdateGate({ children }) {
  const insets = useSafeAreaInsets()
  const [update, setUpdate] = useState({ status: 'none', message: null, storeUrl: null, recommendedBuild: null })
  const [storeFailed, setStoreFailed] = useState(false)
  const lastCheck = useRef(0)
  const checking = useRef(false)
  // The "update available" sheet: the backdrop fades while the sheet itself slides.
  const sheet = usePresence(update.status === 'available')

  const check = useCallback(async () => {
    if (checking.current || Date.now() - lastCheck.current < RECHECK_MS) return
    checking.current = true
    try {
      const next = await checkForUpdate()
      lastCheck.current = Date.now()
      setUpdate(next)
    } finally {
      checking.current = false
    }
  }, [])

  useEffect(() => {
    check()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check()
    })
    return () => sub.remove()
  }, [check])

  const goToStore = async () => {
    setStoreFailed(false)
    const opened = await openStore(update.storeUrl)
    if (!opened) setStoreFailed(true)
  }

  const notNow = () => {
    dismissUpdate(update.recommendedBuild)
    setUpdate((u) => ({ ...u, status: 'none' }))
  }

  if (update.status === 'required') {
    return (
      <View style={[styles.required, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
        <View style={styles.requiredBody}>
          <Text style={styles.requiredTitle} accessibilityRole="header">
            Update required
          </Text>
          <Text style={styles.body}>{update.message || REQUIRED_TEXT}</Text>
          {storeFailed ? (
            <Text style={styles.error} accessibilityRole="alert">
              Couldn’t open the store. Open it and search for Brio to update.
            </Text>
          ) : null}
        </View>
        <PressableScale style={styles.primaryBtn} haptic="tap" onPress={goToStore} accessibilityRole="button">
          <Text style={styles.primaryBtnText}>Update</Text>
        </PressableScale>
      </View>
    )
  }

  return (
    <View style={styles.fill}>
      {children}
      <Modal visible={sheet.mounted} transparent statusBarTranslucent animationType="none" onRequestClose={notNow}>
        <View style={styles.modalRoot}>
          <Animated.View style={[styles.backdrop, { opacity: sheet.progress }]}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={notNow}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
            />
          </Animated.View>
          <Animated.View
            style={[
              styles.sheet,
              { paddingBottom: insets.bottom + spacing.lg },
              sheet.reduced
                ? { opacity: sheet.progress }
                : {
                    transform: [
                      {
                        translateY: sheet.progress.interpolate({
                          inputRange: [0, 1],
                          outputRange: [SHEET_TRAVEL, 0],
                        }),
                      },
                    ],
                  },
            ]}
          >
            <Text style={styles.title} accessibilityRole="header">
              Update available
            </Text>
            <Text style={styles.body}>{update.message || AVAILABLE_TEXT}</Text>
            {storeFailed ? (
              <Text style={styles.error} accessibilityRole="alert">
                Couldn’t open the store. Open it and search for Brio to update.
              </Text>
            ) : null}
            <PressableScale style={styles.primaryBtn} haptic="tap" onPress={goToStore} accessibilityRole="button">
              <Text style={styles.primaryBtnText}>Update</Text>
            </PressableScale>
            <PressableScale style={styles.secondaryBtn} dimTo={0.6} onPress={notNow} accessibilityRole="button">
              <Text style={styles.secondaryBtnText}>Not now</Text>
            </PressableScale>
          </Animated.View>
        </View>
      </Modal>
    </View>
  )
}

/** Roughly the sheet's height: how far it travels up into place. */
const SHEET_TRAVEL = 360

const styles = StyleSheet.create({
  fill: { flex: 1 },
  required: {
    flex: 1,
    backgroundColor: colors.backgroundCanvas,
    paddingHorizontal: spacing.xl,
    justifyContent: 'space-between',
  },
  requiredBody: { flex: 1, justifyContent: 'center' },
  requiredTitle: { fontSize: 32, lineHeight: 38, fontFamily: fontFamilies.frauncesRegular, color: colors.textPrimary, marginBottom: spacing.md },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.4)' },
  // A sheet floats, so it keeps a shadow; like everything else in the app its corners are square.
  sheet: {
    backgroundColor: colors.backgroundElevated,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 12,
  },
  title: { fontSize: fontSizes.xl, lineHeight: 26, fontFamily: fontFamilies.frauncesRegular, color: colors.textPrimary, marginBottom: spacing.sm },
  body: { fontSize: 15, lineHeight: 22, fontFamily: fontFamilies.inter, color: colors.textSecondary },
  error: { color: colors.error, fontSize: 13, lineHeight: 18, fontFamily: fontFamilies.inter, marginTop: spacing.md },
  primaryBtn: {
    marginTop: spacing.xl,
    minHeight: 52,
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
