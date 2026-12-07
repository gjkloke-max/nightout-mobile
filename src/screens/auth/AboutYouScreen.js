import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  Platform,
  ScrollView,
  Keyboard,
  Alert,
} from 'react-native'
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
import { applyDerivedHomeFromAddress } from '../../services/addressNeighborhood'
import { updateOnboardingStep, ONBOARDING_STEP } from '../../services/profileOnboarding'
import {
  fetchAddressPredictions,
  fetchPlaceDetails,
  hasAddressAutocomplete,
} from '../../services/placesAutocomplete'
import AddressAutocompleteField from '../../components/AddressAutocompleteField'

const PRED_DEBOUNCE_MS = 400

const PRIVACY_NOTE = 'Private · Used only for location-based recommendations'

export default function AboutYouScreen({ navigation }) {
  const insets = useSafeAreaInsets()
  const { user, profile, refreshProfile, signOut } = useAuth()
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [username, setUsername] = useState('')
  const [address, setAddress] = useState('')
  const [pickedPlace, setPickedPlace] = useState(null)
  const [predictions, setPredictions] = useState([])
  const [predLoading, setPredLoading] = useState(false)
  const [addressInputFocused, setAddressInputFocused] = useState(false)
  const [usernameError, setUsernameError] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  const debounceRef = useRef(null)
  const addressBlurClearRef = useRef(null)
  // Which field has the cursor (for its outline only), and the fields "next" on the keyboard moves to.
  const [focusedField, setFocusedField] = useState(null)
  const lastNameRef = useRef(null)
  const usernameRef = useRef(null)
  const addressRef = useRef(null)

  useEffect(() => {
    if (!profile) return
    setFirstName(profile.first_name || '')
    setLastName(profile.last_name || '')
    setUsername(profile.username || '')
    const addr = profile.home_address || ''
    setAddress(addr)
    setPickedPlace(null)
    setPredictions([])
  }, [profile?.id, profile?.first_name, profile?.last_name, profile?.username, profile?.home_address])

  useEffect(() => {
    if (pickedPlace && address.trim() !== pickedPlace.description) {
      setPickedPlace(null)
    }
  }, [address, pickedPlace])

  useEffect(() => {
    if (!addressInputFocused) {
      if (debounceRef.current) clearTimeout(debounceRef.current)
      return
    }
    if (!hasAddressAutocomplete()) {
      setPredictions([])
      return
    }
    const q = address.trim()
    if (q.length < 1 || pickedPlace) {
      setPredictions([])
      return
    }
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      setPredLoading(true)
      try {
        const list = await fetchAddressPredictions(q)
        setPredictions(list)
      } finally {
        setPredLoading(false)
      }
    }, PRED_DEBOUNCE_MS)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [address, pickedPlace, addressInputFocused])

  const usernameCheck = useMemo(() => validateUsernameFormat(username), [username])

  const canContinue = useMemo(() => {
    if (loading) return false
    if (!firstName.trim() || !lastName.trim()) return false
    if (!usernameCheck.ok) return false
    if (!address.trim()) return false
    if (hasAddressAutocomplete() && !pickedPlace?.placeId) return false
    return true
  }, [loading, firstName, lastName, usernameCheck.ok, address, pickedPlace?.placeId])

  const dismissSuggestions = () => setPredictions([])

  const onBack = useCallback(() => {
    dismissSuggestions()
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

  const onAddressChange = (t) => {
    setAddress(t)
    setErr('')
  }

  const onPickPrediction = (p) => {
    setPickedPlace({ placeId: p.placeId, description: p.description })
    setAddress(p.description)
    setPredictions([])
    setErr('')
    Keyboard.dismiss()
  }

  const onAddressFocus = () => {
    if (addressBlurClearRef.current) {
      clearTimeout(addressBlurClearRef.current)
      addressBlurClearRef.current = null
    }
    setAddressInputFocused(true)
  }

  const onAddressBlur = () => {
    setAddressInputFocused(false)
    if (addressBlurClearRef.current) clearTimeout(addressBlurClearRef.current)
    addressBlurClearRef.current = setTimeout(() => {
      setPredictions([])
      addressBlurClearRef.current = null
    }, 200)
  }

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
    const trimmedAddr = address.trim()
    if (!trimmedAddr) {
      setErr('Please enter your home address.')
      return
    }

    let formattedAddr = trimmedAddr
    let precoded = null

    if (hasAddressAutocomplete()) {
      if (!pickedPlace?.placeId) {
        setErr('Choose an address from the suggestions.')
        return
      }
      setLoading(true)
      try {
        const details = await fetchPlaceDetails(pickedPlace.placeId)
        if (!details) {
          setErr('Could not load that address. Try another suggestion.')
          return
        }
        formattedAddr = details.formattedAddress || trimmedAddr
        precoded = { lat: details.lat, lng: details.lng }
      } finally {
        setLoading(false)
      }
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
      const derived = await applyDerivedHomeFromAddress(user.id, formattedAddr, precoded)
      if (!derived.success) throw new Error(derived.error || 'Could not save address')
      await updateOnboardingStep(user.id, ONBOARDING_STEP.PREFERENCES)
      await refreshProfile()
      navigation.navigate('PreferencesOnboarding')
    } catch (e) {
      setErr(e?.message || 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  // Modest extra space when the suggestion list is open (keyboard insets handled by the ScrollView).
  const scrollExtraBottom =
    addressInputFocused && (predictions.length > 0 || predLoading) ? 140 : 0

  const blur = (name) => setFocusedField((f) => (f === name ? null : f))

  return (
    <View style={styles.flex}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.contentGrow,
          onboardingScrollContentBase(insets, scrollExtraBottom),
        ]}
        keyboardShouldPersistTaps="always"
        keyboardDismissMode="none"
        automaticallyAdjustKeyboardInsets
        removeClippedSubviews={false}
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
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => addressRef.current?.focus()}
          onFocus={() => setFocusedField('username')}
          onBlur={() => blur('username')}
          accessibilityLabel="Username"
        />
        {usernameError ? (
          <Text style={authFormStyles.fieldError} accessibilityRole="alert">
            {usernameError}
          </Text>
        ) : null}

        <Text style={authFormStyles.label}>Home address</Text>
        <View style={styles.addressBlock} collapsable={false}>
          <AddressAutocompleteField
            inputRef={addressRef}
            value={address}
            onChangeText={onAddressChange}
            placeholder={hasAddressAutocomplete() ? 'Start typing your address' : 'Street, city, state'}
            predictions={addressInputFocused ? predictions : []}
            predictionsLoading={addressInputFocused && predLoading}
            onSelectPrediction={onPickPrediction}
            onInputFocus={onAddressFocus}
            onInputBlur={onAddressBlur}
            multiline={false}
            minHeight={52}
          />
        </View>
        <Text style={styles.privacyNote}>{PRIVACY_NOTE}</Text>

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
  scroll: { flex: 1, backgroundColor: authColors.canvas, overflow: 'visible' },
  contentGrow: { flexGrow: 1, overflow: 'visible' },
  addressBlock: {
    zIndex: 10,
    elevation: Platform.OS === 'android' ? 4 : 0,
    position: 'relative',
  },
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
  privacyNote: {
    fontFamily: authFonts.inter,
    fontSize: 12,
    lineHeight: 17,
    color: authColors.textSecondary,
    marginTop: authSpacing.sm,
    marginBottom: authSpacing.lg,
  },
})
