import { useLayoutEffect, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Linking, Alert, Platform } from 'react-native'
import Constants from 'expo-constants'
import { useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Pencil, Bell, SlidersHorizontal, Lock, Shield, FileText, LogOut, Trash2, ChevronRight, Compass } from 'lucide-react-native'
import { useAuth } from '../contexts/AuthContext'
import { useTour } from '../tour/TourContext'
import { colors, fontFamilies, fontSizes, spacing, pressScale } from '../theme'
import { config } from '../lib/config'
import PressableScale from '../components/ui/PressableScale'

/** "1.0.1 (15)": the version and store build number baked into this build from app.config.js. */
function appVersionLabel() {
  const cfg = Constants.expoConfig || {}
  const version = cfg.version || ''
  const build = Platform.OS === 'ios' ? cfg.ios?.buildNumber : cfg.android?.versionCode
  if (!version) return ''
  return build != null && build !== '' ? `${version} (${build})` : version
}

/**
 * One line of the settings list: icon, label, and a chevron when it leads somewhere. Every row is
 * the same height and is one touch target. `tone` colours the two account actions at the end.
 */
function SettingsRow({ icon: Icon, label, onPress, tone, chevron = true, last, disabled, busy, role = 'button', haptic }) {
  const tint = tone === 'danger' ? colors.error : tone === 'accent' ? colors.browseAccent : colors.textPrimary
  return (
    <PressableScale
      style={[styles.row, !last && styles.rowBorder]}
      scaleTo={pressScale.card}
      dimTo={0.55}
      haptic={haptic}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
    >
      <View style={styles.rowLeft}>
        <Icon size={20} color={tint} strokeWidth={1.75} />
        <Text style={[styles.rowLabel, { color: tint }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
      {busy ? (
        <ActivityIndicator size="small" color={tint} />
      ) : chevron ? (
        <ChevronRight size={18} color={colors.textMuted} strokeWidth={1.75} />
      ) : null}
    </PressableScale>
  )
}

/** Figma NewCo — node 123:2399 Settings */
export default function SettingsScreen() {
  const navigation = useNavigation()
  const tour = useTour()
  const insets = useSafeAreaInsets()
  const { signOut, deleteAccount } = useAuth()
  const [deleting, setDeleting] = useState(false)

  useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Settings',
      headerTitleStyle: {
        fontFamily: fontFamilies.frauncesRegular,
        fontSize: 24,
        color: colors.textPrimary,
      },
      headerStyle: {
        backgroundColor: colors.backgroundElevated,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
      },
      headerShadowVisible: false,
      headerRight: () => null,
      headerBackTitleVisible: false,
    })
  }, [navigation])

  const handleLogout = async () => {
    await signOut()
  }

  // Two taps, with the destructive one second and the wording explicit about what goes. Apple wants
  // deletion startable in the app (Guideline 5.1.1(v)); it does not want it easy to do by accident.
  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete account?',
      'This permanently deletes your account, along with your profile, saved venues, lists, reviews and messages. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            Alert.alert('Are you sure?', 'Your account and all of its data will be deleted immediately.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete my account',
                style: 'destructive',
                onPress: async () => {
                  setDeleting(true)
                  const { error } = await deleteAccount()
                  setDeleting(false)
                  // On success the auth state change unmounts this screen, so only the failure
                  // path needs to say anything.
                  if (error) Alert.alert('Could not delete account', error.message)
                },
              },
            ])
          },
        },
      ],
    )
  }

  const openLegal = (path) => {
    const base = (config.webAppUrl || '').replace(/\/$/, '')
    if (!base) return
    Linking.openURL(`${base}${path}`)
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(spacing['2xl'], insets.bottom + spacing.xl) }]}
    >
      {/* Three groups, told apart by the space between them: you, the small print, leaving. */}
      <View style={[styles.group, styles.groupFirst]}>
        <SettingsRow icon={Pencil} label="Edit Profile" onPress={() => navigation.navigate('EditProfile')} />
        <SettingsRow icon={Bell} label="Notification Settings" onPress={() => navigation.navigate('NotificationSettings')} />
        <SettingsRow icon={SlidersHorizontal} label="Edit Preferences" onPress={() => navigation.navigate('EditPreferences')} />
        <SettingsRow icon={Lock} label="Account Privacy" onPress={() => navigation.navigate('AccountPrivacy')} />
        {/* The tour shown once after sign-up, for anyone who skipped it or wants it again. */}
        <SettingsRow
          icon={Compass}
          label="Take the Tour"
          chevron={false}
          onPress={() => {
            navigation.popToTop()
            tour.start()
          }}
          last
        />
      </View>

      <View style={styles.group}>
        <SettingsRow
          icon={Shield}
          label="Privacy Policy"
          onPress={() => openLegal('/privacy')}
          disabled={!config.webAppUrl}
          role="link"
        />
        <SettingsRow
          icon={FileText}
          label="Terms of Service"
          onPress={() => openLegal('/terms')}
          disabled={!config.webAppUrl}
          role="link"
          last
        />
      </View>

      <View style={styles.group}>
        <SettingsRow icon={LogOut} label="Logout" onPress={handleLogout} tone="accent" chevron={false} />
        <SettingsRow
          icon={Trash2}
          label={deleting ? 'Deleting account...' : 'Delete Account'}
          onPress={handleDeleteAccount}
          tone="danger"
          chevron={false}
          haptic="warning"
          disabled={deleting}
          busy={deleting}
          last
        />
      </View>

      <Text style={styles.version}>Version {appVersionLabel()}</Text>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: colors.backgroundCanvas,
  },
  scrollContent: {
    paddingTop: 0,
  },
  group: {
    marginTop: spacing.xl,
    backgroundColor: colors.backgroundElevated,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  // Sits directly under the header, which already draws the line above it.
  groupFirst: {
    marginTop: 0,
    borderTopWidth: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.base,
    gap: spacing.md,
  },
  rowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.base,
    flex: 1,
    minWidth: 0,
  },
  rowLabel: {
    flexShrink: 1,
    fontSize: fontSizes.sm,
    lineHeight: 20,
    fontFamily: fontFamilies.interMedium,
  },
  version: {
    marginTop: spacing.xl,
    textAlign: 'center',
    fontSize: fontSizes.xs,
    lineHeight: 16,
    fontFamily: fontFamilies.frauncesItalic,
    color: colors.textSecondary,
  },
})
