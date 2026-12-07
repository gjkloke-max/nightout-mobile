import { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react'
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  ScrollView,
  Modal,
  FlatList,
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, ChevronDown } from 'lucide-react-native'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { fetchMyProfile, saveMyProfile } from '../services/myProfile'
import { setUserHomeNeighborhood } from '../services/userHomeLocation'
import { applyDerivedHomeFromAddress } from '../services/addressNeighborhood'
import { pickAndUploadProfileAvatar, removeAvatar } from '../services/profileAvatar'
import { checkUsernameAvailable } from '../services/profileUsername'
import { validateUsernameFormat } from '../utils/mentions'
import { colors, fontSizes, fontFamilies, spacing, pressScale } from '../theme'
import { authColors } from '../theme/authTheme'
import AddressAutocompleteField from '../components/AddressAutocompleteField'
import PressableScale from '../components/ui/PressableScale'
import FadeInView from '../components/ui/FadeInView'
import { LoadingState } from '../components/ui/StateViews'
import { usePresence } from '../hooks/usePresence'
import { haptics } from '../utils/haptics'
import {
  fetchAddressPredictions,
  fetchPlaceDetails,
  hasAddressAutocomplete,
} from '../services/placesAutocomplete'

export default function EditProfileScreen({ navigation }) {
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [username, setUsername] = useState('')
  const [usernameError, setUsernameError] = useState('')
  const [homeNeighborhood, setHomeNeighborhood] = useState('')
  const [homeAddress, setHomeAddress] = useState('')
  const [addressFieldFocused, setAddressFieldFocused] = useState(false)
  const [addressPredictions, setAddressPredictions] = useState([])
  const [addressPredLoading, setAddressPredLoading] = useState(false)
  const [pickedAddressPlace, setPickedAddressPlace] = useState(null)
  const addressDebounceRef = useRef(null)
  const addressBlurClearRef = useRef(null)
  const [neighborhoods, setNeighborhoods] = useState([])
  const [hoodModalOpen, setHoodModalOpen] = useState(false)
  const [profileSnapshot, setProfileSnapshot] = useState(null)
  const [avatarUrl, setAvatarUrl] = useState(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  // Presentation only: which field has the cursor, where "next" on the keyboard goes, and the
  // neighbourhood sheet's way in and out.
  const [focusedField, setFocusedField] = useState(null)
  const lastNameRef = useRef(null)
  const usernameRef = useRef(null)
  const { height: windowHeight } = useWindowDimensions()
  const hoodSheet = usePresence(hoodModalOpen)

  const load = useCallback(async () => {
    if (!user?.id) return
    setLoading(true)
    try {
      const [{ data: profile }, { data: hoods }] = await Promise.all([
        fetchMyProfile(supabase),
        supabase.from('neighborhoods').select('neighborhood_id, name').order('name', { ascending: true }),
      ])
      if (profile) {
        setFirstName(profile.first_name || '')
        setLastName(profile.last_name || '')
        setUsername(profile.username || '')
        setHomeNeighborhood(profile.home_neighborhood_name || '')
        setHomeAddress(profile.home_address || '')
        setPickedAddressPlace(null)
        setAddressPredictions([])
        setAvatarUrl(profile.avatar_url || null)
        setProfileSnapshot(profile)
      } else {
        const metaName = user.user_metadata?.full_name || user.user_metadata?.name || ''
        if (metaName) {
          const parts = metaName.trim().split(/\s+/)
          setFirstName(parts[0] || '')
          setLastName(parts.slice(1).join(' ') || '')
        }
      }
      setNeighborhoods(hoods || [])
    } catch (e) {
      console.error(e)
      Alert.alert('Error', 'Could not load profile.')
    } finally {
      setLoading(false)
    }
  }, [user?.id, user?.user_metadata])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (pickedAddressPlace && homeAddress.trim() !== pickedAddressPlace.description) {
      setPickedAddressPlace(null)
    }
  }, [homeAddress, pickedAddressPlace])

  useEffect(() => {
    if (!addressFieldFocused) {
      if (addressDebounceRef.current) clearTimeout(addressDebounceRef.current)
      return
    }
    if (!hasAddressAutocomplete()) {
      setAddressPredictions([])
      return
    }
    const q = homeAddress.trim()
    if (q.length < 1 || pickedAddressPlace) {
      setAddressPredictions([])
      return
    }
    if (addressDebounceRef.current) clearTimeout(addressDebounceRef.current)
    addressDebounceRef.current = setTimeout(async () => {
      setAddressPredLoading(true)
      try {
        const list = await fetchAddressPredictions(q)
        setAddressPredictions(list)
      } finally {
        setAddressPredLoading(false)
      }
    }, 400)
    return () => {
      if (addressDebounceRef.current) clearTimeout(addressDebounceRef.current)
    }
  }, [homeAddress, pickedAddressPlace, addressFieldFocused])

  const onAddressFocus = useCallback(() => {
    if (addressBlurClearRef.current) {
      clearTimeout(addressBlurClearRef.current)
      addressBlurClearRef.current = null
    }
    setAddressFieldFocused(true)
  }, [])

  const onAddressBlur = useCallback(() => {
    setAddressFieldFocused(false)
    if (addressBlurClearRef.current) clearTimeout(addressBlurClearRef.current)
    addressBlurClearRef.current = setTimeout(() => {
      setAddressPredictions([])
      addressBlurClearRef.current = null
    }, 200)
  }, [])

  useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Edit Profile',
      headerTitleStyle: {
        fontFamily: fontFamilies.frauncesRegular,
        fontSize: 20,
        color: colors.textPrimary,
      },
      headerStyle: {
        backgroundColor: colors.backgroundElevated,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
      },
      headerShadowVisible: false,
      headerRight: () => null,
    })
  }, [navigation])

  const displayInitial = () => {
    const n = `${firstName || ''} ${lastName || ''}`.trim()
    if (n) return n.charAt(0).toUpperCase()
    const meta = user?.user_metadata?.full_name || user?.user_metadata?.name || ''
    if (meta.trim()) return meta.trim().charAt(0).toUpperCase()
    return '?'
  }

  const pickProfilePhoto = async () => {
    if (!user?.id || avatarBusy) return
    setAvatarBusy(true)
    try {
      const res = await pickAndUploadProfileAvatar(user.id)
      if (res.error === 'PERMISSION_DENIED') {
        Alert.alert('Permission needed', 'Allow photo library access to set your profile picture.')
        return
      }
      if (res.error === 'CANCELLED') return
      if (res.success && res.avatarUrl) {
        haptics.success()
        setAvatarUrl(res.avatarUrl)
      } else Alert.alert('Upload failed', res.error || 'Please try again.')
    } finally {
      setAvatarBusy(false)
    }
  }

  const confirmRemovePhoto = () => {
    if (!user?.id || !avatarUrl || avatarBusy) return
    Alert.alert('Remove profile photo', 'Your profile will show your initial instead.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setAvatarBusy(true)
          try {
            const res = await removeAvatar(user.id)
            if (res.success) setAvatarUrl(null)
            else Alert.alert('Could not remove', res.error || 'Please try again.')
          } finally {
            setAvatarBusy(false)
          }
        },
      },
    ])
  }

  const handleSave = async () => {
    if (!user?.id) return
    setSaving(true)
    try {
      const v = validateUsernameFormat(username)
      if (!v.ok) {
        setUsernameError(v.error || 'Invalid username')
        return
      }
      if (v.normalized && v.normalized !== (profileSnapshot?.username || '').toLowerCase()) {
        const avail = await checkUsernameAvailable(v.normalized, user.id)
        if (!avail.available) {
          setUsernameError(avail.error || 'Username unavailable')
          return
        }
      }
      setUsernameError('')
      const { error } = await saveMyProfile(supabase, user.id, {
        first_name: firstName.trim() || null,
        last_name: lastName.trim() || null,
        username: v.normalized || null,
        home_address: homeAddress.trim() || null,
        phone_number: null,
        updated_at: new Date().toISOString(),
      })
      if (error) {
        if (error.code === '23505') setUsernameError('That username is already taken.')
        throw error
      }

      const prevAddr = (profileSnapshot?.home_address || '').trim()
      const nextAddr = (homeAddress || '').trim()
      const addrChanged = nextAddr !== prevAddr

      if (addrChanged && nextAddr) {
        let formatted = nextAddr
        let precoded = null
        if (pickedAddressPlace?.placeId && hasAddressAutocomplete()) {
          const det = await fetchPlaceDetails(pickedAddressPlace.placeId)
          if (det) {
            formatted = det.formattedAddress || nextAddr
            precoded = { lat: det.lat, lng: det.lng }
            setHomeAddress(formatted)
          }
        }
        const derived = await applyDerivedHomeFromAddress(user.id, formatted, precoded)
        if (!derived.success) throw new Error(derived.error || 'Could not update address')
      } else if (addrChanged && !nextAddr) {
        const { error: clearA } = await supabase
          .from('profiles')
          .update({
            home_address: null,
            home_neighborhood_name: null,
            home_neighborhood_id: null,
            home_lat: null,
            home_lng: null,
            location_source: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', user.id)
        if (clearA) throw clearA
      } else {
        const trimmedHood = (homeNeighborhood || '').trim()
        const prevHood = (profileSnapshot?.home_neighborhood_name || '').trim()
        const hoodChanged = trimmedHood !== prevHood
        if (hoodChanged) {
          if (trimmedHood) {
            const result = await setUserHomeNeighborhood(user.id, trimmedHood)
            if (!result.success) throw new Error(result.error || 'Could not save home neighborhood')
          } else if (profileSnapshot?.home_neighborhood_name || profileSnapshot?.home_neighborhood_id) {
            const { error: clearErr } = await supabase
              .from('profiles')
              .update({
                home_neighborhood_name: null,
                home_neighborhood_id: null,
                home_lat: null,
                home_lng: null,
                location_source: null,
                updated_at: new Date().toISOString(),
              })
              .eq('id', user.id)
            if (clearErr) throw clearErr
          }
        }
      }

      haptics.success()
      navigation.goBack()
    } catch (err) {
      console.error(err)
      Alert.alert('Save failed', err.message || 'Please try again.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <View style={styles.flex}>
        <LoadingState />
      </View>
    )
  }

  const blur = (name) => setFocusedField((f) => (f === name ? null : f))
  const closeHoodSheet = () => setHoodModalOpen(false)
  const saveBlocked = saving || !!usernameError

  return (
    <View style={styles.flex}>
      {/* The scroll view makes room for the keyboard itself and keeps the field being typed in
          above it (iOS); Android resizes the window. */}
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(spacing.xl, insets.bottom) + spacing.lg },
        ]}
        keyboardShouldPersistTaps="always"
        automaticallyAdjustKeyboardInsets
      >
        <FadeInView>
          <Text style={styles.label}>Profile photo</Text>
          <View style={styles.avatarBlock}>
            <View style={styles.avatarCircle}>
              {avatarUrl ? (
                <Image source={{ uri: avatarUrl }} style={styles.avatarImg} resizeMode="cover" />
              ) : (
                <Text style={styles.avatarInitial}>{displayInitial()}</Text>
              )}
              {avatarBusy ? (
                <View style={styles.avatarBusyOverlay}>
                  <ActivityIndicator size="small" color={colors.textOnDark} />
                </View>
              ) : null}
            </View>
            <View style={styles.avatarActions}>
              <PressableScale
                style={styles.avatarAction}
                dimTo={0.6}
                haptic="tap"
                onPress={pickProfilePhoto}
                disabled={avatarBusy}
                accessibilityRole="button"
              >
                <Text style={styles.avatarLink}>{avatarUrl ? 'Change photo' : 'Add photo'}</Text>
              </PressableScale>
              {avatarUrl ? (
                <PressableScale
                  style={styles.avatarAction}
                  dimTo={0.6}
                  onPress={confirmRemovePhoto}
                  disabled={avatarBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Remove profile photo"
                >
                  <Text style={styles.avatarRemove}>Remove</Text>
                </PressableScale>
              ) : null}
            </View>
          </View>

          <Text style={styles.label}>First name</Text>
          <TextInput
            style={[styles.input, focusedField === 'first' && styles.inputFocused]}
            value={firstName}
            onChangeText={setFirstName}
            placeholder="First name"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="words"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => lastNameRef.current?.focus()}
            onFocus={() => setFocusedField('first')}
            onBlur={() => blur('first')}
            accessibilityLabel="First name"
          />

          <Text style={styles.label}>Last name</Text>
          <TextInput
            ref={lastNameRef}
            style={[styles.input, focusedField === 'last' && styles.inputFocused]}
            value={lastName}
            onChangeText={setLastName}
            placeholder="Last name"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="words"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => usernameRef.current?.focus()}
            onFocus={() => setFocusedField('last')}
            onBlur={() => blur('last')}
            accessibilityLabel="Last name"
          />

          <Text style={styles.label}>Username</Text>
          <TextInput
            ref={usernameRef}
            style={[
              styles.input,
              focusedField === 'username' && styles.inputFocused,
              usernameError ? styles.inputError : null,
            ]}
            value={username}
            onChangeText={(t) => {
              setUsername(t.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase())
              setUsernameError('')
            }}
            placeholder="your_handle"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            onFocus={() => setFocusedField('username')}
            onBlur={() => blur('username')}
            accessibilityLabel="Username"
          />
          {usernameError ? (
            <Text style={styles.errorText} accessibilityRole="alert">
              {usernameError}
            </Text>
          ) : null}
          <Text style={styles.hint}>3–30 characters, letters, numbers, underscores.</Text>

          <Text style={styles.label}>Home address</Text>
          <View style={styles.addressWrap}>
            <AddressAutocompleteField
              value={homeAddress}
              onChangeText={setHomeAddress}
              placeholder={hasAddressAutocomplete() ? 'Start typing your address' : 'Street, city, state'}
              placeholderTextColor={colors.textMuted}
              predictions={addressFieldFocused ? addressPredictions : []}
              predictionsLoading={addressFieldFocused && addressPredLoading}
              onSelectPrediction={(p) => {
                setPickedAddressPlace({ placeId: p.placeId, description: p.description })
                setHomeAddress(p.description)
                setAddressPredictions([])
              }}
              onInputFocus={onAddressFocus}
              onInputBlur={onAddressBlur}
              multiline
              minHeight={72}
              chromeStyle={styles.addressChrome}
            />
          </View>
          <Text style={styles.hint}>We use this to suggest neighborhoods and nearby spots.</Text>

          <Text style={styles.label}>Home neighborhood</Text>
          <PressableScale
            style={styles.selectBtn}
            scaleTo={pressScale.card}
            haptic="tap"
            onPress={() => setHoodModalOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Home neighborhood, ${homeNeighborhood || 'None'}`}
          >
            <Text style={homeNeighborhood ? styles.selectValue : styles.selectPlaceholder} numberOfLines={1}>
              {homeNeighborhood || 'None'}
            </Text>
            <ChevronDown size={18} color={colors.textSecondary} strokeWidth={1.75} />
          </PressableScale>
          <Text style={styles.hint}>Used for default recommendations in Chicago.</Text>

          {/* The dimming sits on a wrapper: PressableScale drives the button's own opacity. */}
          <View style={[styles.saveWrap, saveBlocked && !saving ? styles.saveBtnOff : null]}>
            <PressableScale
              style={styles.saveBtn}
              onPress={handleSave}
              disabled={saveBlocked}
              accessibilityRole="button"
              accessibilityLabel="Save"
              accessibilityState={{ disabled: saveBlocked, busy: saving }}
            >
              {saving ? (
                <ActivityIndicator size="small" color={colors.textOnDark} />
              ) : (
                <Text style={styles.saveText}>Save</Text>
              )}
            </PressableScale>
          </View>
        </FadeInView>
      </ScrollView>

      <Modal
        visible={hoodSheet.mounted}
        transparent
        statusBarTranslucent
        animationType="none"
        onRequestClose={closeHoodSheet}
      >
        <View style={styles.modalRoot}>
          <Animated.View style={[styles.modalBackdrop, { opacity: hoodSheet.progress }]}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={closeHoodSheet}
              accessibilityRole="button"
              accessibilityLabel="Close"
            />
          </Animated.View>
          <Animated.View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, spacing.lg) },
              hoodSheet.reduced
                ? { opacity: hoodSheet.progress }
                : {
                    transform: [
                      {
                        translateY: hoodSheet.progress.interpolate({
                          inputRange: [0, 1],
                          outputRange: [windowHeight * 0.72, 0],
                        }),
                      },
                    ],
                  },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} accessibilityRole="header">
                Home neighborhood
              </Text>
              <PressableScale style={styles.modalDoneBtn} dimTo={0.6} onPress={closeHoodSheet} accessibilityRole="button">
                <Text style={styles.modalDone}>Done</Text>
              </PressableScale>
            </View>
            <Pressable
              style={({ pressed }) => [styles.modalRow, pressed && styles.modalRowPressed]}
              onPress={() => {
                haptics.selection()
                setHomeNeighborhood('')
                setHoodModalOpen(false)
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: !homeNeighborhood }}
            >
              <Text style={styles.modalRowText}>None</Text>
              {!homeNeighborhood ? <Check size={18} color={colors.browseAccent} strokeWidth={2} /> : null}
            </Pressable>
            <FlatList
              data={neighborhoods}
              keyExtractor={(item) => String(item.neighborhood_id)}
              style={styles.modalList}
              renderItem={({ item }) => (
                <Pressable
                  style={({ pressed }) => [styles.modalRow, pressed && styles.modalRowPressed]}
                  onPress={() => {
                    haptics.selection()
                    setHomeNeighborhood(item.name)
                    setHoodModalOpen(false)
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: item.name === homeNeighborhood }}
                >
                  <Text style={styles.modalRowText} numberOfLines={1}>
                    {item.name}
                  </Text>
                  {item.name === homeNeighborhood ? (
                    <Check size={18} color={colors.browseAccent} strokeWidth={2} />
                  ) : null}
                </Pressable>
              )}
            />
          </Animated.View>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.backgroundCanvas },
  container: { flex: 1 },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
  avatarBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.lg,
    gap: spacing.base,
  },
  avatarCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.backgroundMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarInitial: {
    fontSize: fontSizes['3xl'],
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textSecondary,
  },
  avatarBusyOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Two text actions, each a full 44 pt target; together they are as tall as the photo.
  avatarActions: { flex: 1 },
  avatarAction: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  avatarLink: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interSemiBold,
    color: colors.browseAccent,
  },
  avatarRemove: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    color: colors.textSecondary,
  },
  label: {
    fontSize: fontSizes.meta,
    lineHeight: 14,
    fontFamily: fontFamilies.interSemiBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.borderInput,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
    marginBottom: spacing.lg,
    backgroundColor: colors.backgroundElevated,
  },
  inputFocused: { borderColor: colors.textPrimary },
  inputError: { borderColor: authColors.error },
  // Notes under a field sit close to it (the field's own bottom margin is pulled back).
  errorText: {
    marginTop: -spacing.md,
    marginBottom: spacing.base,
    fontSize: fontSizes.xs,
    lineHeight: 18,
    fontFamily: fontFamilies.inter,
    color: authColors.error,
  },
  hint: {
    marginTop: -spacing.md,
    marginBottom: spacing.lg,
    fontSize: fontSizes.xs,
    lineHeight: 18,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
  },
  addressWrap: { marginBottom: spacing.lg },
  addressChrome: { borderColor: colors.borderInput },
  selectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.borderInput,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    backgroundColor: colors.backgroundElevated,
    marginBottom: spacing.lg,
  },
  selectValue: { flex: 1, fontSize: fontSizes.base, fontFamily: fontFamilies.inter, color: colors.textPrimary },
  selectPlaceholder: { flex: 1, fontSize: fontSizes.base, fontFamily: fontFamilies.inter, color: colors.textMuted },
  saveWrap: { marginTop: spacing.sm },
  saveBtn: {
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
  },
  saveBtnOff: { opacity: 0.45 },
  saveText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  // A sheet floats, so it keeps a shadow; like everything else in the app its corners are square.
  modalSheet: {
    backgroundColor: colors.backgroundElevated,
    maxHeight: '72%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingLeft: spacing.xl,
    paddingRight: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  modalTitle: { fontSize: fontSizes.xl, lineHeight: 26, fontFamily: fontFamilies.frauncesRegular, color: colors.textPrimary },
  modalDoneBtn: { minWidth: 44, minHeight: 44, paddingHorizontal: spacing.base, alignItems: 'center', justifyContent: 'center' },
  modalDone: { fontSize: fontSizes.sm, color: colors.browseAccent, fontFamily: fontFamilies.interSemiBold },
  // Gives way first when the sheet is short of room, so the list scrolls inside the sheet.
  modalList: { maxHeight: 400, flexShrink: 1 },
  modalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 48,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  modalRowPressed: { backgroundColor: 'rgba(24,24,27,0.04)' },
  modalRowText: { flex: 1, fontSize: fontSizes.base, fontFamily: fontFamilies.inter, color: colors.textPrimary },
})
