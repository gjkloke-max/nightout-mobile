import { useState, useEffect, useCallback, useLayoutEffect } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Switch,
  AppState,
  Platform,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../contexts/AuthContext'
import { getNotificationPreferences, upsertNotificationPreferences } from '../services/notifications'
import { mergeNotificationSettings } from '../services/notificationPreferences'
import {
  getPushPermissionState,
  requestPushPermission,
  openPhoneNotificationSettings,
  registerPushToken,
  getLastPushError,
} from '../services/pushNotifications'
import { colors, fontSizes, fontFamilies, spacing } from '../theme'
import PressableScale from '../components/ui/PressableScale'
import FadeInView from '../components/ui/FadeInView'
import { ErrorNotice, LoadingState } from '../components/ui/StateViews'
import { haptics } from '../utils/haptics'

const CATEGORIES = [
  { key: 'follows', label: 'Follows' },
  { key: 'follow_requests', label: 'Follow requests' },
  { key: 'replies', label: 'Replies' },
  { key: 'mentions', label: 'Mentions' },
  { key: 'likes', label: 'Likes' },
  { key: 'lists', label: 'Lists' },
  { key: 'collaboration', label: 'Collaboration' },
  { key: 'social_activity', label: 'Social activity' },
]

const CHANNELS = [
  { key: 'in_app_enabled', label: 'In-app' },
  { key: 'mobile_push_enabled', label: 'Mobile push' },
  { key: 'web_push_enabled', label: 'Browser / web push' },
]

export default function NotificationSettingsScreen() {
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()

  useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Notification Settings',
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
  const [settings, setSettings] = useState(() => mergeNotificationSettings(null))
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  // Whether this phone allows notifications at all; the Mobile push toggles do nothing without it.
  const [pushState, setPushState] = useState(null)
  // Permission granted but the token could not be fetched or saved: shown so it can be reported.
  const [pushError, setPushError] = useState(null)

  useEffect(() => {
    let active = true
    const check = async () => {
      const s = await getPushPermissionState()
      if (!active) return
      setPushState(s)
      if (s === 'granted') {
        await registerPushToken()
        if (active) setPushError(getLastPushError())
      }
    }
    check()
    // Re-check when coming back from the phone's Settings app.
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') check()
    })
    return () => {
      active = false
      sub.remove()
    }
  }, [])

  const turnOnPush = async () => {
    if (pushState === 'denied') {
      openPhoneNotificationSettings()
      return
    }
    setPushState(await requestPushPermission())
    setPushError(getLastPushError())
  }

  const load = useCallback(async () => {
    if (!user?.id) return
    setLoading(true)
    setError(null)
    try {
      const s = await getNotificationPreferences(user.id)
      setSettings(s)
    } catch (e) {
      setError(e?.message || 'Failed to load')
    } finally {
      setLoading(false)
    }
  }, [user?.id])

  useEffect(() => {
    load()
  }, [load])

  const persist = async (next) => {
    if (!user?.id) return
    setSaving(true)
    setError(null)
    try {
      const r = await upsertNotificationPreferences(user.id, next)
      if (!r.success) setError(r.error || 'Could not save')
    } catch (e) {
      setError(e?.message || 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  const updateChannel = (catKey, channelKey, value) => {
    setSettings((prev) => {
      const next = {
        ...prev,
        [catKey]: { ...prev[catKey], [channelKey]: value },
      }
      persist(next)
      return next
    })
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <LoadingState />
      </View>
    )
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing['2xl'] }]}
    >
      <FadeInView>
        <Text style={styles.intro}>
          Choose how you get notified for each category. In-app notifications appear in your feed; Mobile push
          sends them to this phone.
        </Text>
        {pushState === 'undetermined' || pushState === 'denied' ? (
          <View style={styles.pushBanner}>
            <Text style={styles.pushBannerText}>
              {pushState === 'denied'
                ? "Notifications for Brio are turned off in your phone's settings, so Mobile push can't reach you."
                : 'Push notifications are off on this phone.'}
            </Text>
            <PressableScale
              onPress={turnOnPush}
              haptic="tap"
              style={styles.pushBannerButton}
              accessibilityRole="button"
            >
              <Text style={styles.pushBannerButtonText}>
                {pushState === 'denied' ? 'Open Settings' : 'Turn on'}
              </Text>
            </PressableScale>
          </View>
        ) : null}
        {pushState === 'granted' && pushError ? (
          <Text style={styles.pushError}>
            Push notifications couldn't be set up on this phone ({pushError}).
          </Text>
        ) : null}
        <ErrorNotice message={error} style={styles.error} />

        {/* A line of fixed height, so the switches below do not jump each time one is saved. */}
        <View style={styles.status} accessibilityLiveRegion="polite">
          {saving ? <Text style={styles.saving}>Saving…</Text> : null}
        </View>

        {CATEGORIES.map(({ key, label }) => (
          <View key={key} style={styles.section}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {label}
            </Text>
            {CHANNELS.map(({ key: chKey, label: chLabel }, i) => (
              <View key={`${key}-${chKey}`} style={[styles.row, i === 0 && styles.rowFirst]}>
                <Text style={styles.rowLabel}>{chLabel}</Text>
                <Switch
                  value={!!settings[key]?.[chKey]}
                  onValueChange={(v) => {
                    haptics.selection()
                    updateChannel(key, chKey, v)
                  }}
                  trackColor={SWITCH_TRACK}
                  thumbColor={
                    Platform.OS === 'android'
                      ? settings[key]?.[chKey]
                        ? colors.browseAccent
                        : colors.backgroundElevated
                      : undefined
                  }
                  ios_backgroundColor={colors.border}
                  accessibilityLabel={`${label}, ${chLabel}`}
                />
              </View>
            ))}
          </View>
        ))}
      </FadeInView>
    </ScrollView>
  )
}

// iOS draws a white thumb on a filled track; Android (Material) a coloured thumb on a paler track.
const SWITCH_TRACK = {
  false: colors.border,
  true: Platform.OS === 'android' ? 'rgba(157, 23, 77, 0.45)' : colors.browseAccent,
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.backgroundCanvas },
  content: { paddingTop: spacing.lg },
  center: { flex: 1, backgroundColor: colors.backgroundCanvas },
  intro: {
    paddingHorizontal: spacing.xl,
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  error: { marginHorizontal: spacing.xl, marginTop: spacing.base },
  pushBanner: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.base,
    backgroundColor: colors.backgroundElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.browseAccent,
    padding: spacing.base,
  },
  pushBannerText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
    lineHeight: 20,
    marginBottom: spacing.md,
  },
  pushBannerButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
  },
  pushError: {
    paddingHorizontal: spacing.xl,
    marginTop: spacing.base,
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  pushBannerButtonText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
  status: {
    height: spacing.xl,
    paddingHorizontal: spacing.xl,
    justifyContent: 'center',
  },
  saving: {
    fontSize: fontSizes.xs,
    lineHeight: 16,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
  },
  // One category: its name as a label, then a white band of switches, as in Settings.
  section: {
    marginBottom: spacing.xl,
  },
  sectionTitle: {
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.sm,
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    backgroundColor: colors.backgroundElevated,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowFirst: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  rowLabel: {
    flex: 1,
    fontSize: fontSizes.sm,
    lineHeight: 20,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
    marginRight: spacing.md,
  },
})
