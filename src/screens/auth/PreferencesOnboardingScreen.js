import { useState, useCallback, useRef } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../../contexts/AuthContext'
import { getGroupedPreferences, getUserPreferenceIds, saveUserPreferences } from '../../utils/preferences'
import { completeOnboarding } from '../../services/profileOnboarding'
import { useFocusEffect } from '@react-navigation/native'
import { authColors, authSpacing } from '../../theme/authTheme'
import { colors, fontSizes, fontFamilies, spacing } from '../../theme'
import {
  authFormStyles,
  onboardingScrollContentBase,
  onboardingHeaderStyles,
  ONBOARDING_MAX_WIDTH,
} from '../../theme/onboardingLayout'
import { useOnboardingHeader } from '../../components/onboarding/useOnboardingHeader'
import PressableScale from '../../components/ui/PressableScale'
import FadeInView from '../../components/ui/FadeInView'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/StateViews'
import { haptics } from '../../utils/haptics'
import { markTourPending } from '../../tour/tourStorage'
import ForYouMeter from '../../components/preferences/ForYouMeter'
import { FOR_YOU_MIN_PREFERENCES, forYouUnlock } from '../../utils/forYouUnlock'

/**
 * Same per-category caps and UI language as `EditPreferencesScreen` (all categories, same chips/fonts).
 */
const CATEGORY_LIMITS = {
  food: 8,
  drink: 5,
  dietary: null,
  vibe: 5,
  occasion: 4,
}

export default function PreferencesOnboardingScreen({ navigation }) {
  const insets = useSafeAreaInsets()
  const { user, refreshProfile, signOut } = useAuth()
  const [categories, setCategories] = useState([])
  const [preferences, setPreferences] = useState([])
  const [selectedIds, setSelectedIds] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const hasLoadedOnce = useRef(false)

  const load = useCallback(async () => {
    if (!user?.id) return
    if (!hasLoadedOnce.current) setLoading(true)
    setErr('')
    try {
      const { categories: cats, preferences: prefs } = await getGroupedPreferences()
      setCategories(cats || [])
      setPreferences(prefs || [])
      const ids = await getUserPreferenceIds(user.id)
      setSelectedIds(ids)
    } catch (e) {
      setErr(e?.message || 'Failed to load')
    } finally {
      setLoading(false)
      hasLoadedOnce.current = true
    }
  }, [user?.id])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const prefsByCategory = (catId) => preferences.filter((p) => p.preference_category_id === catId)

  const selectedInCategory = (catId) =>
    selectedIds.filter((id) => {
      const pref = preferences.find((p) => p.preference_master_id === id)
      return pref?.preference_category_id === catId
    })

  const canSelectMore = (category) => {
    const limit = category?.slug ? CATEGORY_LIMITS[category.slug] : null
    if (limit == null) return true
    return selectedInCategory(category.preference_category_id).length < limit
  }

  const handleToggle = (pref) => {
    const cat = categories.find((c) => c.preference_category_id === pref.preference_category_id)
    const isSelected = selectedIds.includes(pref.preference_master_id)
    if (isSelected || canSelectMore(cat)) {
      haptics.selection()
      setSelectedIds((prev) =>
        prev.includes(pref.preference_master_id)
          ? prev.filter((x) => x !== pref.preference_master_id)
          : [...prev, pref.preference_master_id]
      )
    }
  }

  const finish = async (skipPreferences) => {
    if (!user?.id) return
    setSaving(true)
    setErr('')
    try {
      if (!skipPreferences) {
        const res = await saveUserPreferences(user.id, selectedIds)
        if (!res.success) throw new Error(res.error || 'Save failed')
      }
      // The tour of the app opens once the main screens appear (src/tour).
      await markTourPending(user.id)
      const done = await completeOnboarding(user.id)
      if (!done.success) throw new Error(done.error || 'Could not finish onboarding')
      haptics.success()
      await refreshProfile()
    } catch (e) {
      setErr(e?.message || 'Something went wrong')
    } finally {
      setSaving(false)
    }
  }

  const onBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack()
      return
    }
    // Preferences can be the stack root (e.g. relaunching the app mid-onboarding at this step) -
    // navigate('AboutYou') here used to push AboutYou on top, which then had back-history to
    // Preferences, creating a back-and-forth loop with no way to exit. Confirm before signing out,
    // matching AboutYou's fallback - the account already exists at this point.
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

  if (loading && !hasLoadedOnce.current) {
    return (
      <View style={styles.flex}>
        <LoadingState />
      </View>
    )
  }

  const nothingToChoose = categories.length === 0
  const { chosen, unlocked } = forYouUnlock(selectedIds.length)
  // With nothing picked the way forward is to skip; once something is picked it is saved.
  const skipping = chosen === 0
  const forwardLabel = skipping ? 'Skip for now' : unlocked ? 'Get Started' : 'Continue'

  return (
    <View style={styles.flex}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.contentGrow, onboardingScrollContentBase(insets, 0), styles.contentBottom]}
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews={false}
        showsVerticalScrollIndicator
      >
        <Text style={onboardingHeaderStyles.title} accessibilityRole="header">
          Your Taste
        </Text>
        <Text style={[onboardingHeaderStyles.sub, styles.sub]}>
          Pick {FOR_YOU_MIN_PREFERENCES} or more things you love and Brio builds For You: places chosen around
          your taste, near you. In a hurry? Skip this and finish any time in Settings.
        </Text>

        {categories.length === 0 || preferences.length === 0 ? (
          <EmptyState message="No preferences available." />
        ) : (
          <FadeInView>
            {categories.map((category) => {
              const prefs = prefsByCategory(category.preference_category_id)
              if (prefs.length === 0) return null

              const selectedCount = selectedInCategory(category.preference_category_id).length
              const limit = category?.slug ? CATEGORY_LIMITS[category.slug] : null
              const limitLabel = limit != null ? ` (${selectedCount}/${limit})` : ''

              return (
                <View key={category.preference_category_id} style={styles.section}>
                  <Text style={styles.sectionTitle} accessibilityRole="header">
                    {category.name}
                    {limit != null ? <Text style={styles.limitText}>{limitLabel}</Text> : null}
                  </Text>
                  <View style={styles.chipWrap}>
                    {prefs.map((pref) => {
                      const isSelected = selectedIds.includes(pref.preference_master_id)
                      const cat = category
                      const disabled = !isSelected && !canSelectMore(cat)
                      return (
                        <PressableScale
                          key={pref.preference_master_id}
                          style={[styles.chip, isSelected && styles.chipSelected, disabled && styles.chipOff]}
                          dimTo={isSelected ? 1 : 0.7}
                          hitSlop={CHIP_HIT_SLOP}
                          onPress={() => handleToggle(pref)}
                          disabled={disabled}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: isSelected, disabled }}
                          accessibilityLabel={pref.preference_name}
                        >
                          <Text
                            style={[
                              styles.chipLabel,
                              isSelected && styles.chipLabelSelected,
                              disabled && styles.chipLabelOff,
                            ]}
                            numberOfLines={2}
                          >
                            {pref.preference_name}
                          </Text>
                        </PressableScale>
                      )
                    })}
                  </View>
                </View>
              )
            })}
          </FadeInView>
        )}
      </ScrollView>

      {/* The way forward, and anything that went wrong on the way, stay in view however long the
          lists above are. */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + authSpacing.md }]}>
        <View style={styles.footerInner}>
          <ErrorNotice message={err} style={styles.footerNotice} />
          {nothingToChoose ? null : <ForYouMeter count={chosen} style={styles.meter} />}
        </View>
        {/* Never blocked: with nothing picked this skips, otherwise it saves what is picked. */}
        <View style={styles.footerInner}>
          <PressableScale
            style={[authFormStyles.primaryBtn, skipping && styles.skipBtn]}
            onPress={() => finish(skipping)}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel={forwardLabel}
            accessibilityState={{ disabled: saving, busy: saving }}
          >
            {saving ? (
              <ActivityIndicator color={skipping ? authColors.textPrimary : authColors.onAccent} />
            ) : (
              <Text style={[authFormStyles.primaryBtnText, skipping && styles.skipBtnText]}>{forwardLabel}</Text>
            )}
          </PressableScale>
        </View>
      </View>
    </View>
  )
}

// A chip is 40 pt tall with 8 pt between rows; this makes each one a 44 pt target without the
// targets of neighbouring rows overlapping.
const CHIP_HIT_SLOP = { top: 2, bottom: 2 }

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: authColors.canvas },
  scroll: { flex: 1 },
  contentGrow: { flexGrow: 1 },
  // The button below has its own safe-area padding; the list only needs air above it.
  contentBottom: { paddingBottom: authSpacing.lg },
  sub: { marginBottom: authSpacing.lg },
  meter: { marginBottom: authSpacing.md },
  // Skipping is a real choice, drawn as an outlined button so picking something reads as the main one.
  skipBtn: { backgroundColor: 'transparent', borderWidth: 1, borderColor: authColors.textPrimary },
  skipBtnText: { color: authColors.textPrimary },
  // One category: a rule, its name, its choices. No box around it.
  section: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: authColors.borderStrong,
  },
  sectionTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontFamily: fontFamilies.frauncesRegular,
    color: authColors.textPrimary,
    marginBottom: spacing.md,
  },
  limitText: {
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.sm,
    color: authColors.textSecondary,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  chip: {
    minHeight: 40,
    minWidth: 44,
    paddingVertical: 9,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: authColors.borderStrong,
    backgroundColor: colors.backgroundElevated,
    maxWidth: '100%',
  },
  chipSelected: {
    backgroundColor: colors.browseAccent,
    borderColor: colors.browseAccent,
  },
  // The category is full: what is left cannot be picked until something is taken off.
  chipOff: {
    backgroundColor: 'transparent',
    borderColor: authColors.hairline,
  },
  chipLabel: {
    fontSize: fontSizes.sm,
    lineHeight: 20,
    fontFamily: fontFamilies.interMedium,
    color: authColors.textPrimary,
  },
  chipLabelSelected: {
    color: colors.textOnDark,
  },
  chipLabelOff: {
    color: authColors.textMuted,
  },
  footer: {
    paddingTop: authSpacing.md,
    paddingHorizontal: authSpacing.lg,
    backgroundColor: authColors.canvas,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: authColors.borderStrong,
  },
  footerNotice: { marginBottom: authSpacing.md },
  footerInner: {
    width: '100%',
    maxWidth: ONBOARDING_MAX_WIDTH - authSpacing.lg * 2,
    alignSelf: 'center',
  },
})
