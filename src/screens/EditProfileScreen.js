import { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react'
import { View, Text, StyleSheet, TextInput, ScrollView, ActivityIndicator, Alert, Image } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { fetchMyProfile, saveMyProfile } from '../services/myProfile'
import { setUserHomeNeighborhood } from '../services/userHomeLocation'
import { pickAndUploadProfileAvatar, removeAvatar } from '../services/profileAvatar'
import { checkUsernameAvailable } from '../services/profileUsername'
import { validateUsernameFormat } from '../utils/mentions'
import { colors, fontSizes, fontFamilies, spacing } from '../theme'
import { authColors } from '../theme/authTheme'
import HomeNeighborhoodPicker from '../components/HomeNeighborhoodPicker'
import PressableScale from '../components/ui/PressableScale'
import FadeInView from '../components/ui/FadeInView'
import { LoadingState } from '../components/ui/StateViews'
import { haptics } from '../utils/haptics'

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
  const [profileSnapshot, setProfileSnapshot] = useState(null)
  const [avatarUrl, setAvatarUrl] = useState(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  // Presentation only: which field has the cursor, and where "next" on the keyboard goes.
  const [focusedField, setFocusedField] = useState(null)
  const lastNameRef = useRef(null)
  const usernameRef = useRef(null)

  const load = useCallback(async () => {
    if (!user?.id) return
    setLoading(true)
    try {
      const { data: profile } = await fetchMyProfile(supabase)
      if (profile) {
        setFirstName(profile.first_name || '')
        setLastName(profile.last_name || '')
        setUsername(profile.username || '')
        setHomeNeighborhood(profile.home_neighborhood_name || '')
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
        phone_number: null,
        updated_at: new Date().toISOString(),
      })
      if (error) {
        if (error.code === '23505') setUsernameError('That username is already taken.')
        throw error
      }

      // Home is the chosen neighborhood. It is saved only when it changed, so a home that came from
      // an address in an earlier version keeps its exact point until the person picks again. A street
      // address is no longer asked for, so any stored one is dropped when the home changes.
      const trimmedHood = (homeNeighborhood || '').trim()
      const prevHood = (profileSnapshot?.home_neighborhood_name || '').trim()
      if (trimmedHood !== prevHood) {
        if (trimmedHood) {
          const result = await setUserHomeNeighborhood(user.id, trimmedHood)
          if (!result.success) throw new Error(result.error || 'Could not save home neighborhood')
        }
        const cleared = trimmedHood
          ? { home_address: null, derived_neighborhood_id: null, derived_neighborhood_name: null }
          : {
              home_address: null,
              derived_neighborhood_id: null,
              derived_neighborhood_name: null,
              home_neighborhood_name: null,
              home_neighborhood_id: null,
              home_lat: null,
              home_lng: null,
              location_source: null,
            }
        const { error: clearErr } = await supabase
          .from('profiles')
          .update({ ...cleared, updated_at: new Date().toISOString() })
          .eq('id', user.id)
        if (clearErr) throw clearErr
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

          <Text style={styles.label}>Home neighborhood</Text>
          <HomeNeighborhoodPicker
            value={homeNeighborhood}
            onChange={setHomeNeighborhood}
            allowNone
            fieldStyle={styles.homeField}
          />
          <Text style={styles.hint}>Private. Used for recommendations near you when your location isn’t available.</Text>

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
  homeField: { marginBottom: spacing.lg },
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
})
