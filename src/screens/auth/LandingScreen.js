import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Linking,
  Image,
  Platform,
  Alert,
  Animated,
  AccessibilityInfo,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useEffect, useRef, useState } from 'react'
import Svg, { Path } from 'react-native-svg'
import {
  AppleAuthenticationButton,
  AppleAuthenticationButtonType,
  AppleAuthenticationButtonStyle,
} from 'expo-apple-authentication'
import { authColors, authFonts, authSpacing } from '../../theme/authTheme'
import { AUTH_BUTTON_HEIGHT } from '../../theme/onboardingLayout'
import { durations, easings } from '../../theme/motion'
import PressableScale from '../../components/ui/PressableScale'
import { useAuth } from '../../contexts/AuthContext'
import { config } from '../../lib/config'
import { onPendingLink, parseIncomingLink, peekPendingLink } from '../../services/incomingLinks'

const BUTTON_HEIGHT = AUTH_BUTTON_HEIGHT

/** Google's own four-colour "G", as its sign-in guidelines ask for (not a one-colour glyph). */
function GoogleMark({ size = 20 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessibilityElementsHidden importantForAccessibility="no">
      <Path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <Path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <Path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <Path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </Svg>
  )
}

/**
 * The screen arrives in two steps, the name first and then the ways in. Each part fades in while
 * rising a little. With "Reduce Motion" on, everything is simply there.
 */
function useEntrance() {
  const hero = useRef(new Animated.Value(0)).current
  const actions = useRef(new Animated.Value(0)).current
  useEffect(() => {
    let cancelled = false
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled) return
        if (reduce) {
          hero.setValue(1)
          actions.setValue(1)
          return
        }
        // The app's own timings (theme/motion): the longest of them, landing softly.
        Animated.stagger(durations.fast, [
          Animated.timing(hero, { toValue: 1, duration: durations.sheetIn, easing: easings.out, useNativeDriver: true }),
          Animated.timing(actions, { toValue: 1, duration: durations.sheetIn, easing: easings.out, useNativeDriver: true }),
        ]).start()
      })
    return () => {
      cancelled = true
    }
  }, [hero, actions])
  const rising = (value) => ({
    opacity: value,
    transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  })
  return { heroStyle: rising(hero), actionsStyle: rising(actions) }
}

export default function LandingScreen({ navigation }) {
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const { googleSignIn, appleSignIn } = useAuth()
  const [busy, setBusy] = useState(null)
  const { heroStyle, actionsStyle } = useEntrance()
  // Short screens (iPhone SE) get a smaller mark and name so the buttons are never crowded.
  const compact = height < 700

  // Someone who tapped a shared list and is not signed in lands here. Say why, so signing up has
  // an obvious point; the list opens by itself once they are in (hooks/useIncomingLinks.js).
  const [sharedWaiting, setSharedWaiting] = useState(null)
  useEffect(() => {
    let alive = true
    const check = (url) => {
      const route = parseIncomingLink(url)?.route
      if (!alive) return
      if (route === 'FriendProfile') setSharedWaiting('A friend invited you to Brio. Sign in or create an account to find them.')
      else if (route) setSharedWaiting(`A friend shared ${route === 'VenueProfile' ? 'a place' : 'a list'} with you. Sign in or create an account to open it.`)
      else setSharedWaiting(null)
    }
    peekPendingLink().then(check)
    const stop = onPendingLink(check)
    return () => {
      alive = false
      stop()
    }
  }, [])

  const openLegal = (path) => {
    const base = (config.webAppUrl || '').replace(/\/$/, '')
    if (!base) return
    Linking.openURL(`${base}${path}`)
  }

  // A failed sign-in used to return to this screen with no message at all.
  const reportSignInError = (provider, error) => {
    if (!error?.message || error.message === 'cancelled') return
    console.warn(`[auth] ${provider} sign-in failed:`, error.message)
    Alert.alert(
      `${provider} sign-in didn't work`,
      `${error.message}\n\nPlease try again, or use another way to sign in.`,
    )
  }

  const onGoogle = async () => {
    setBusy('google')
    const { error } = await googleSignIn()
    setBusy(null)
    reportSignInError('Google', error)
  }

  const onApple = async () => {
    setBusy('apple')
    const { error } = await appleSignIn()
    setBusy(null)
    reportSignInError('Apple', error)
  }

  const idle = busy === null

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom + authSpacing.md }]}>
      <Animated.View style={[styles.hero, heroStyle]}>
        <Image
          source={require('../../../assets/brio-mark.png')}
          style={compact ? styles.markCompact : styles.mark}
          accessibilityIgnoresInvertColors
          accessible={false}
        />
        <Text style={[styles.wordmark, compact && styles.wordmarkCompact]} accessibilityRole="header">
          Brio
        </Text>
        <View style={styles.rule} />
        <Text style={styles.tagline}>the future of city discovery</Text>
        {sharedWaiting ? (
          <Text style={styles.sharedNote} accessibilityRole="text">
            {sharedWaiting}
          </Text>
        ) : null}
      </Animated.View>

      <Animated.View style={[styles.actions, actionsStyle]}>
        {Platform.OS === 'ios' && (
          <View style={busy === 'apple' ? styles.dimmed : null}>
            <AppleAuthenticationButton
              buttonType={AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={0}
              style={styles.btnApple}
              onPress={idle ? onApple : () => {}}
            />
          </View>
        )}

        {/* The dimming sits on a wrapper: PressableScale drives the button's own opacity. */}
        <View style={!idle && busy !== 'google' ? styles.dimmed : null}>
          <PressableScale
            style={[styles.btn, styles.btnGoogle]}
            onPress={onGoogle}
            disabled={!idle}
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            accessibilityState={{ disabled: !idle, busy: busy === 'google' }}
          >
            {busy === 'google' ? (
              <ActivityIndicator color={authColors.textPrimary} />
            ) : (
              <View style={styles.btnRow}>
                <GoogleMark size={19} />
                <Text style={styles.btnGoogleText}>Continue with Google</Text>
              </View>
            )}
          </PressableScale>
        </View>

        <View style={styles.orRow}>
          <View style={styles.orLine} />
          <Text style={styles.orText}>OR</Text>
          <View style={styles.orLine} />
        </View>

        <View style={!idle ? styles.dimmed : null}>
          <PressableScale
            style={[styles.btn, styles.btnEmail]}
            onPress={() => navigation.navigate('GetStarted')}
            disabled={!idle}
            accessibilityRole="button"
            accessibilityState={{ disabled: !idle }}
          >
            <Text style={styles.btnEmailText}>Sign up with email</Text>
          </PressableScale>
        </View>

        <PressableScale
          style={styles.linkWrap}
          dimTo={0.6}
          onPress={() => navigation.navigate('SignIn')}
          disabled={!idle}
          accessibilityRole="button"
          accessibilityLabel="Already have an account? Sign in"
        >
          <Text style={styles.linkText}>
            Already have an account? <Text style={styles.linkAccent}>Sign in</Text>
          </Text>
        </PressableScale>

        <Text style={styles.legal}>
          By continuing, you agree to our{' '}
          <Text style={styles.legalLink} onPress={() => openLegal('/terms')} accessibilityRole="link">
            Terms of Service
          </Text>{' '}
          and{' '}
          <Text style={styles.legalLink} onPress={() => openLegal('/privacy')} accessibilityRole="link">
            Privacy Policy
          </Text>
          .
        </Text>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: authColors.canvas,
    paddingHorizontal: authSpacing.lg,
  },
  hero: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: authSpacing.md,
  },
  // The image has a transparent margin around the mark, so it is drawn larger than it reads.
  mark: { width: 132, height: 132, resizeMode: 'contain' },
  markCompact: { width: 104, height: 104, resizeMode: 'contain' },
  wordmark: {
    fontFamily: authFonts.frauncesSemiBold,
    fontSize: 60,
    lineHeight: 66,
    letterSpacing: -1.2,
    color: authColors.textPrimary,
    textAlign: 'center',
    marginTop: -authSpacing.xs,
  },
  wordmarkCompact: { fontSize: 50, lineHeight: 56 },
  rule: {
    width: 28,
    height: 2,
    backgroundColor: authColors.accent,
    marginTop: authSpacing.sm,
    marginBottom: authSpacing.md,
  },
  tagline: {
    fontFamily: authFonts.frauncesItalic,
    fontSize: 18,
    lineHeight: 24,
    color: authColors.textSecondary,
    textAlign: 'center',
  },
  sharedNote: {
    marginTop: 20,
    paddingHorizontal: 12,
    fontFamily: authFonts.interMedium,
    fontSize: 15,
    lineHeight: 21,
    color: authColors.textPrimary,
    textAlign: 'center',
  },
  actions: {
    gap: 12,
    width: '100%',
    maxWidth: 448,
    alignSelf: 'center',
  },
  btn: {
    height: BUTTON_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  btnApple: {
    height: BUTTON_HEIGHT,
    width: '100%',
  },
  btnGoogle: {
    backgroundColor: authColors.surface,
    borderWidth: 1,
    borderColor: authColors.borderStrong,
  },
  btnGoogleText: {
    fontFamily: authFonts.interSemi,
    fontSize: 16,
    color: authColors.textPrimary,
  },
  btnEmail: {
    backgroundColor: authColors.accent,
  },
  btnEmailText: {
    fontFamily: authFonts.interSemi,
    fontSize: 16,
    color: authColors.onAccent,
  },
  dimmed: { opacity: 0.5 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: authSpacing.md, marginVertical: 2 },
  orLine: { flex: 1, height: 1, backgroundColor: authColors.hairline },
  orText: {
    fontFamily: authFonts.interMedium,
    fontSize: 11,
    letterSpacing: 1.6,
    color: authColors.textMuted,
  },
  // A full 44 pt target for the one text link on the screen.
  linkWrap: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontFamily: authFonts.inter, fontSize: 15, lineHeight: 20, color: authColors.textSecondary },
  linkAccent: { fontFamily: authFonts.interSemi, color: authColors.accent },
  legal: {
    fontFamily: authFonts.inter,
    fontSize: 12,
    lineHeight: 18,
    color: authColors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: authSpacing.md,
    marginTop: authSpacing.xs,
  },
  legalLink: {
    fontFamily: authFonts.interMedium,
    color: authColors.textPrimary,
    textDecorationLine: 'underline',
  },
})
