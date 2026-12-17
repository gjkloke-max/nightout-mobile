import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { View, Text, StyleSheet, TextInput, ActivityIndicator, ScrollView, Keyboard, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronRight } from 'lucide-react-native'
import { authColors, authFonts, authSpacing } from '../../theme/authTheme'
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
import { checkUsernameAvailable } from '../../services/profileUsername'
import { validateUsernameFormat } from '../../utils/mentions'
import { homeChoiceFromProfile, saveUserHome } from '../../services/userHomeLocation'
import { updateOnboardingStep, ONBOARDING_STEP } from '../../services/profileOnboarding'
import HomeNeighborhoodPicker from '../../components/HomeNeighborhoodPicker'

const HOME_NOTE = 'Private · Used for recommendations near you'

export default function AboutYouScreen({ navigation }) {
  const insets = useSafeAreaInsets()
  const { user, profile, refreshProfile, signOut } = useAuth()
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [username, setUsername] = useState('')
  // The chosen home (a neighborhood, an address, or "outside Chicago"); null until something is chosen.
  const [home, setHome] = useState(null)
  const homeChangedRef = useRef(false)
  const [usernameError, setUsernameError] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  // Which field has the cursor (for its outline only), and the fields "next" on the keyboard moves to.
  const [focusedField, setFocusedField] = useState(null)
  const lastNameRef = useRef(null)
  const usernameRef = useRef(null)

  useEffect(() => {
    if (!profile) return
    setFirstName(profile.first_name || '')
    setLastName(profile.last_name || '')
    setUsername(profile.username || '')
  }, [profile?.id, profile?.first_name, profile?.last_name, profile?.username])

  // A home saved on an earlier visit to this step is shown again, unless one was just chosen here.
  useEffect(() => {
    if (!profile || (profile.home_lat == null && !profile.home_neighborhood_name)) return undefined
    let current = true
    homeChoiceFromProfile(profile).then((saved) => {
      if (current && !homeChangedRef.current && saved.kind !== 'none') setHome(saved)
    })
    return () => {
      current = false
    }
  }, [profile?.id, profile?.home_lat, profile?.home_lng, profile?.home_neighborhood_name])

  const usernameCheck = useMemo(() => validateUsernameFormat(username), [username])

  const canContinue = useMemo(() => {
    if (loading) return false
    if (!firstName.trim() || !lastName.trim()) return false
    if (!usernameCheck.ok) return false
    if (home == null) return false
    return true
  }, [loading, firstName, lastName, usernameCheck.ok, home])

  const onBack = useCallback(() => {
    Keyboard.dismiss()
    if (navigation.canGoBack()) {
      navigation.goBack()
      return
    }
    // AboutYou is the root of a freshly-mounted OnboardingStackNavigator right after every sign-up
    // (email or OAuth) - AppNavigator swaps in a brand-new stack when `user` goes truthy, so there's
    // never real back-history here. The account already exists at this point (auth + profile rows
    // both created), so confirm before signing out rather than doing it silently - otherwise it
    // looks like nothing happened, and re-signing up with the same email hits "already registered".
    Alert.alert(
      'Exit sign-up?',
      'Your account was created - you can finish setting up your profile now, or sign in again later.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign Out', style: 'destructive', onPress: () => signOut() },
      ]
    )
  }, [navigation, signOut])

  useOnboardingHeader(navigation, onBack)

  const onContinue = async () => {
    if (!user?.id || !canContinue) return
    setErr('')
    setUsernameError('')
    const v = validateUsernameFormat(username)
    if (!v.ok) {
      setUsernameError(v.error || 'Invalid username')
      return
    }
    if (v.normalized && v.normalized !== (profile?.username || '').toLowerCase()) {
      const avail = await checkUsernameAvailable(v.normalized, user.id)
      if (!avail.available) {
        setUsernameError(avail.error || 'Username unavailable')
        return
      }
    }
    if (!firstName.trim() || !lastName.trim()) {
      setErr('Please enter your first and last name.')
      return
    }

    setLoading(true)
    try {
      const { error: upErr } = await supabase.from('profiles').upsert(
        {
          id: user.id,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          username: v.normalized || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
      if (upErr) {
        if (upErr.code === '23505') setUsernameError('That username is already taken.')
        throw new Error(upErr.message)
      }
      // "Outside Chicago" saves no home: near-me requests then use the phone's location when allowed.
      const hadHome = profile?.home_lat != null || Boolean(profile?.home_neighborhood_name)
      if (homeChangedRef.current && (home.kind !== 'none' || hadHome)) {
        const saved = await saveUserHome(user.id, home)
        if (!saved.success) throw new Error(saved.error || 'Could not save your neighborhood')
      }
      await updateOnboardingStep(user.id, ONBOARDING_STEP.PREFERENCES)
      await refreshProfile()
      navigation.navigate('PreferencesOnboarding')
    } catch (e) {
      setErr(e?.message || 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  const blur = (name) => setFocusedField((f) => (f === name ? null : f))

  return (
    <View style={styles.flex}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.contentGrow, onboardingScrollContentBase(insets)]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator
      >
        <Text style={onboardingHeaderStyles.title} accessibilityRole="header">
          About You
        </Text>
        <Text style={onboardingHeaderStyles.sub}>Tell us a bit about yourself</Text>

        <ErrorNotice message={err} style={authFormStyles.notice} />

        <View style={styles.nameLabelsRow}>
          <Text style={[authFormStyles.label, styles.nameCol]}>First name</Text>
          <Text style={[authFormStyles.label, styles.nameCol]}>Last name</Text>
        </View>
        <View style={styles.nameInputsRow}>
          <TextInput
            style={[authFormStyles.input, styles.nameInput, focusedField === 'first' && authFormStyles.inputFocused]}
            value={firstName}
            onChangeText={setFirstName}
            placeholder="First name"
            placeholderTextColor={authColors.textMuted}
            autoCapitalize="words"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => lastNameRef.current?.focus()}
            onFocus={() => setFocusedField('first')}
            onBlur={() => blur('first')}
            accessibilityLabel="First name"
          />
          <TextInput
            ref={lastNameRef}
            style={[authFormStyles.input, styles.nameInput, focusedField === 'last' && authFormStyles.inputFocused]}
            value={lastName}
            onChangeText={setLastName}
            placeholder="Last name"
            placeholderTextColor={authColors.textMuted}
            autoCapitalize="words"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => usernameRef.current?.focus()}
            onFocus={() => setFocusedField('last')}
            onBlur={() => blur('last')}
            accessibilityLabel="Last name"
          />
        </View>

        <Text style={authFormStyles.label}>Username</Text>
        <TextInput
          ref={usernameRef}
          style={[
            authFormStyles.input,
            focusedField === 'username' && authFormStyles.inputFocused,
            usernameError ? authFormStyles.inputError : null,
          ]}
          value={username}
          onChangeText={(t) => {
            setUsername(t.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase())
            setUsernameError('')
          }}
          placeholder="your_handle"
          placeholderTextColor={authColors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          onFocus={() => setFocusedField('username')}
          onBlur={() => blur('username')}
          accessibilityLabel="Username"
        />
        {usernameError ? (
          <Text style={authFormStyles.fieldError} accessibilityRole="alert">
            {usernameError}
          </Text>
        ) : null}

        <Text style={authFormStyles.label}>Home neighborhood</Text>
        <HomeNeighborhoodPicker
          value={home}
          onChange={(choice) => {
            homeChangedRef.current = true
            setHome(choice)
            setErr('')
          }}
          allowNone
          noneLabel="I live outside Chicago"
          fieldStyle={styles.homeField}
          valueTextStyle={styles.homeValue}
          placeholderTextStyle={styles.homePlaceholder}
        />
        <Text style={styles.homeNote}>{HOME_NOTE}</Text>

        {/* The dimming sits on a wrapper: PressableScale drives the button's own opacity. */}
        <View style={!canContinue && !loading ? authFormStyles.primaryBtnOff : null}>
          <PressableScale
            style={authFormStyles.primaryBtn}
            onPress={onContinue}
            disabled={!canContinue || loading}
            accessibilityRole="button"
            accessibilityLabel="Continue"
            accessibilityState={{ disabled: !canContinue || loading, busy: loading }}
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
        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: authColors.canvas },
  scroll: { flex: 1, backgroundColor: authColors.canvas },
  contentGrow: { flexGrow: 1 },
  nameLabelsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  nameCol: { flex: 1 },
  nameInputsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: authSpacing.md,
  },
  nameInput: { flex: 1, marginBottom: 0 },
  // The picker's field, drawn as one of this form's inputs.
  homeField: {
    minHeight: 52,
    borderColor: authColors.border,
    paddingHorizontal: authSpacing.md,
    backgroundColor: authColors.surface,
  },
  homeValue: { fontSize: 16, fontFamily: authFonts.inter, color: authColors.inputText },
  homePlaceholder: { fontSize: 16, fontFamily: authFonts.inter, color: authColors.textMuted },
  homeNote: {
    fontFamily: authFonts.inter,
    fontSize: 12,
    lineHeight: 17,
    color: authColors.textSecondary,
    marginTop: authSpacing.sm,
    marginBottom: authSpacing.lg,
  },
})
