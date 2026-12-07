import { useState, useEffect, useRef, useCallback } from 'react'
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  Platform,
  ScrollView,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronRight } from 'lucide-react-native'
import { authColors, authSpacing } from '../../theme/authTheme'
import {
  authFormStyles,
  onboardingScrollContentBase,
  onboardingHeaderStyles,
} from '../../theme/onboardingLayout'
import { useOnboardingHeader } from '../../components/onboarding/useOnboardingHeader'
import PressableScale from '../../components/ui/PressableScale'
import { ErrorNotice } from '../../components/ui/StateViews'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../lib/supabase'
import { ONBOARDING_STEP } from '../../services/profileOnboarding'
import { saveMyProfile } from '../../services/myProfile'

function validEmail(s) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((s || '').trim())
}

export default function GetStartedScreen({ navigation }) {
  const insets = useSafeAreaInsets()
  const { signUp, refreshProfile, profile, signOut, user } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  const hydratedRef = useRef(false)
  // Which field has the cursor, for its outline only.
  const [focusedField, setFocusedField] = useState(null)
  const passwordRef = useRef(null)
  const confirmRef = useRef(null)

  useEffect(() => {
    if (!profile?.id || hydratedRef.current) return
    if (profile.email) setEmail(profile.email)
    hydratedRef.current = true
  }, [profile?.id, profile?.email])

  const onContinue = async () => {
    setErr('')
    if (!validEmail(email)) {
      setErr('Enter a valid email address.')
      return
    }
    if (password.length < 8) {
      setErr('Password must be at least 8 characters.')
      return
    }
    if (password !== confirm) {
      setErr('Passwords do not match.')
      return
    }

    if (user?.id) {
      setLoading(true)
      try {
        if (!supabase) return
        const { error: pe } = await saveMyProfile(supabase, user.id, {
          email: email.trim(),
          auth_provider: profile?.auth_provider || 'email',
          onboarding_completed: false,
          onboarding_step: ONBOARDING_STEP.ABOUT_YOU,
          updated_at: new Date().toISOString(),
        })
        if (pe) {
          setErr(pe.message)
          return
        }
        await refreshProfile()
        navigation.navigate('AboutYou')
      } finally {
        setLoading(false)
      }
      return
    }

    setLoading(true)
    try {
      const { data, error } = await signUp(email.trim(), password)
      if (error) {
        if (/already registered|already been registered/i.test(error.message)) {
          setErr('An account with this email already exists. Sign in instead.')
        } else {
          setErr(error.message || 'Sign up failed')
        }
        return
      }
      const u = data?.user
      if (!u?.id) {
        setErr('Could not create your account. Try again.')
        return
      }
      if (!data?.session) {
        setErr('Check your email to verify your account, then sign in.')
        return
      }
      if (!supabase) return
      const { error: pe } = await saveMyProfile(supabase, u.id, {
        email: email.trim(),
        auth_provider: 'email',
        onboarding_completed: false,
        onboarding_step: ONBOARDING_STEP.ABOUT_YOU,
        updated_at: new Date().toISOString(),
      })
      if (pe) {
        setErr(pe.message)
        return
      }
      await refreshProfile()
    } finally {
      setLoading(false)
    }
  }

  const onBack = useCallback(async () => {
    if (navigation.canGoBack()) {
      navigation.goBack()
      return
    }
    await signOut()
  }, [navigation, signOut])

  useOnboardingHeader(navigation, onBack)

  const blur = (name) => setFocusedField((f) => (f === name ? null : f))

  return (
    <View style={styles.flex}>
      {/* As on About You: the scroll view makes room for the keyboard itself and keeps the field
          being typed in above it (iOS); Android resizes the window. */}
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.contentGrow, onboardingScrollContentBase(insets, 0)]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        automaticallyAdjustKeyboardInsets
      >
        <Text style={onboardingHeaderStyles.title} accessibilityRole="header">
          Get Started
        </Text>
        <Text style={onboardingHeaderStyles.sub}>We'll need a few details to set up your account</Text>

        <ErrorNotice message={err} style={authFormStyles.notice} />

        <Text style={authFormStyles.label}>Email</Text>
        <TextInput
          style={[authFormStyles.input, focusedField === 'email' && authFormStyles.inputFocused]}
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor={authColors.textMuted}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
          onFocus={() => setFocusedField('email')}
          onBlur={() => blur('email')}
          accessibilityLabel="Email"
        />

        <Text style={authFormStyles.label}>Password</Text>
        <TextInput
          ref={passwordRef}
          style={[authFormStyles.input, focusedField === 'password' && authFormStyles.inputFocused]}
          value={password}
          onChangeText={setPassword}
          placeholder="Create a password"
          placeholderTextColor={authColors.textMuted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => confirmRef.current?.focus()}
          onFocus={() => setFocusedField('password')}
          onBlur={() => blur('password')}
          accessibilityLabel="Password"
        />

        <Text style={authFormStyles.label}>Confirm password</Text>
        <TextInput
          ref={confirmRef}
          style={[authFormStyles.input, focusedField === 'confirm' && authFormStyles.inputFocused]}
          value={confirm}
          onChangeText={setConfirm}
          placeholder="Confirm your password"
          placeholderTextColor={authColors.textMuted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={() => {
            if (!loading) onContinue()
          }}
          onFocus={() => setFocusedField('confirm')}
          onBlur={() => blur('confirm')}
          accessibilityLabel="Confirm password"
        />

        <PressableScale
          style={[authFormStyles.primaryBtn, styles.continue]}
          onPress={onContinue}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel="Continue"
          accessibilityState={{ disabled: loading, busy: loading }}
        >
          {loading ? (
            <ActivityIndicator color={authColors.onAccent} />
          ) : (
            <View style={authFormStyles.primaryBtnInner}>
              <Text style={authFormStyles.primaryBtnText}>Continue</Text>
              <ChevronRight size={20} color={authColors.onAccent} strokeWidth={2} style={authFormStyles.primaryBtnChevron} />
            </View>
          )}
        </PressableScale>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: authColors.canvas },
  contentGrow: { flexGrow: 1 },
  continue: { marginTop: authSpacing.sm },
})
