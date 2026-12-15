import { useState, useCallback, useLayoutEffect, useRef } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Check } from 'lucide-react-native'
import { useAuth } from '../contexts/AuthContext'
import { getGroupedPreferences, getUserPreferenceIds, saveUserPreferences } from '../utils/preferences'
import { colors, fontSizes, fontFamilies, spacing } from '../theme'
import PressableScale from '../components/ui/PressableScale'
import FadeInView from '../components/ui/FadeInView'
import { EmptyState, ErrorNotice, LoadingState } from '../components/ui/StateViews'
import { haptics } from '../utils/haptics'
import ForYouMeter from '../components/preferences/ForYouMeter'
import { FOR_YOU_MIN_PREFERENCES } from '../utils/forYouUnlock'

/**
 * Same per-category caps as web `GroupedPreferences.jsx` (slug → max selections).
 * Dietary has no cap in that map (null → unlimited).
 */
const CATEGORY_LIMITS = {
  food: 8,
  drink: 5,
  dietary: null,
  vibe: 5,
  occasion: 4,
}

export default function EditPreferencesScreen() {
  const navigation = useNavigation()
  const { user } = useAuth()

  const [categories, setCategories] = useState([])
  const [preferences, setPreferences] = useState([])
  const [selectedIds, setSelectedIds] = useState([])
  const [loading, setLoading] = useState(true)
  const hasLoadedOnce = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(null)

  useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Edit Preferences',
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
    if (!user?.id) {
      setLoading(false)
      return
    }
    if (!hasLoadedOnce.current) setLoading(true)
    setError(null)
    try {
      const { categories: cats, preferences: prefs } = await getGroupedPreferences()
      setCategories(cats || [])
      setPreferences(prefs || [])
      const ids = await getUserPreferenceIds(user.id)
      setSelectedIds(ids)
    } catch (e) {
      setError(e?.message || 'Failed to load preferences')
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
    const count = selectedInCategory(category.preference_category_id).length
    return count < limit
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
      setSuccess(null)
    }
  }

  const handleSave = async () => {
    if (!user?.id) return
    setSaving(true)
    setError(null)
    setSuccess(null)
    const result = await saveUserPreferences(user.id, selectedIds)
    setSaving(false)
    if (!result.success) {
      setError(result.error || 'Failed to save preferences')
      return
    }
    const refreshed = await getUserPreferenceIds(user.id)
    setSelectedIds(refreshed)
    setSuccess('Preferences saved successfully!')
    haptics.success()
    setTimeout(() => setSuccess(null), 3000)
  }

  if (loading && !hasLoadedOnce.current) {
    return (
      <View style={styles.root}>
        <LoadingState />
      </View>
    )
  }

  const nothingToChoose = categories.length === 0

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.intro}>
          Select what you love, then tap Save preferences. {FOR_YOU_MIN_PREFERENCES} or more unlocks For You in
          Browse.
        </Text>
        {categories.length === 0 || preferences.length === 0 ? null : (
          <ForYouMeter count={selectedIds.length} style={styles.meter} />
        )}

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

      {/* Saving, and what came of it, stay in view however far the lists above are scrolled. */}
      <View style={styles.footer}>
        <ErrorNotice message={error} style={styles.footerNotice} />
        {success ? (
          <View style={styles.saved} accessibilityRole="alert">
            <Check size={16} color={colors.success} strokeWidth={2.5} />
            <Text style={styles.savedText}>{success}</Text>
          </View>
        ) : null}
        <View style={nothingToChoose && !saving ? styles.saveBtnOff : null}>
          <PressableScale
            style={styles.saveBtn}
            onPress={handleSave}
            disabled={saving || nothingToChoose}
            accessibilityRole="button"
            accessibilityLabel="Save preferences"
            accessibilityState={{ disabled: saving || nothingToChoose, busy: saving }}
          >
            {saving ? (
              <ActivityIndicator size="small" color={colors.textOnDark} />
            ) : (
              <Text style={styles.saveBtnText}>Save preferences</Text>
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
  root: { flex: 1, backgroundColor: colors.backgroundCanvas },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.base,
  },
  intro: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    lineHeight: 20,
    marginBottom: spacing.lg,
  },
  meter: { marginBottom: spacing.xl },
  // One category: a rule, its name, its choices. No box around it.
  section: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderInput,
  },
  sectionTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
    marginBottom: spacing.md,
  },
  limitText: {
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.sm,
    color: colors.textSecondary,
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
    borderColor: colors.borderInput,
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
    borderColor: colors.border,
  },
  chipLabel: {
    fontSize: fontSizes.sm,
    lineHeight: 20,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
  },
  chipLabelSelected: {
    color: colors.textOnDark,
  },
  chipLabelOff: {
    color: colors.textMuted,
  },
  footer: {
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.backgroundCanvas,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderInput,
  },
  footerNotice: { marginBottom: spacing.md },
  saved: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  savedText: {
    flex: 1,
    fontSize: fontSizes.sm,
    lineHeight: 20,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
  },
  saveBtn: {
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
  },
  // Wraps the button when there is nothing to save (PressableScale owns the button's own opacity).
  saveBtnOff: { opacity: 0.45 },
  saveBtnText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
})
