import { useState, useEffect, useCallback, useLayoutEffect } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Switch,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { colors, fontSizes, fontFamilies, spacing } from '../theme'
import FadeInView from '../components/ui/FadeInView'
import { LoadingState } from '../components/ui/StateViews'
import { haptics } from '../utils/haptics'

/** Account privacy — matches Settings row; Figma 123:2399 flow */
export default function AccountPrivacyScreen() {
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [isPrivate, setIsPrivate] = useState(false)

  useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Account Privacy',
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

  const load = useCallback(async () => {
    if (!user?.id) return
    setLoading(true)
    try {
      const { data } = await supabase.from('profiles').select('is_private').eq('id', user.id).single()
      setIsPrivate(!!data?.is_private)
    } catch (e) {
      console.error(e)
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
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ is_private: next, updated_at: new Date().toISOString() })
        .eq('id', user.id)
      if (error) throw error
      setIsPrivate(next)
    } catch (e) {
      Alert.alert('Could not save', e?.message || 'Try again.')
    } finally {
      setSaving(false)
    }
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
      style={styles.scroll}
      contentContainerStyle={{ paddingBottom: Math.max(spacing.xl, insets.bottom + spacing.lg) }}
    >
      <FadeInView>
        <View style={styles.row}>
          <Text style={styles.label}>Private account</Text>
          {/* The switch and the spinner that stands in for it while saving share one box, so the
              row does not shift when one replaces the other. */}
          <View style={styles.control}>
            {saving ? (
              <ActivityIndicator size="small" color={colors.browseAccent} />
            ) : (
              <Switch
                value={isPrivate}
                onValueChange={(v) => {
                  haptics.selection()
                  persist(v)
                }}
                trackColor={SWITCH_TRACK}
                thumbColor={Platform.OS === 'android' ? (isPrivate ? colors.browseAccent : colors.backgroundElevated) : undefined}
                ios_backgroundColor={colors.border}
                accessibilityLabel="Private account"
              />
            )}
          </View>
        </View>
        <Text style={styles.hint}>
          Private accounts require approval for new followers. Your profile and activity are only visible to approved
          followers.
        </Text>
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
  scroll: { flex: 1, backgroundColor: colors.backgroundCanvas },
  center: { flex: 1, backgroundColor: colors.backgroundCanvas },
  // The same white band as a Settings row, directly under the header.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    backgroundColor: colors.backgroundElevated,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  control: {
    minWidth: 52,
    minHeight: 32,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  label: {
    flex: 1,
    fontSize: fontSizes.sm,
    lineHeight: 20,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
  },
  hint: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.xl,
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    lineHeight: 20,
  },
})
