import { useState, useEffect, useCallback } from 'react'
import {
  View,
  Text,
  TextInput,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { useNavigation, useRoute } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, Search, Trash2, X } from 'lucide-react-native'
import { searchVenuesByName, fetchVenuesByIds } from '../lib/venueService'
import { createList, addVenueToList } from '../utils/venueLists'
import { venueNeighborhoodLabel } from '../utils/venueNeighborhood'
import { LIST_BUILDER_ORIGIN_PROFILE, isVenueProfileListBuilderOrigin } from '../constants/listBuilderOrigin'
import { colors, fontSizes, fontFamilies, spacing } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from '../components/ui/PressableScale'
import VenueRow from '../components/ui/VenueRow'
import { VenueListSkeleton } from '../components/ui/Skeleton'
import { EmptyState, ErrorNotice } from '../components/ui/StateViews'
import { haptics } from '../utils/haptics'

const nid = (id) => {
  if (id == null) return null
  const n = parseInt(String(id), 10)
  return Number.isNaN(n) ? null : n
}

function neighborhoodLabel(v) {
  const n = venueNeighborhoodLabel(v)
  if (n) return n.toUpperCase()
  const city = (v?.city || '').trim()
  const s = Array.isArray(v?.state) ? v.state[0] : v?.state
  const code = s?.state_code || ''
  if (city && code) return `${city}, ${code}`.toUpperCase()
  return (city || '').toUpperCase()
}

export default function CreateListScreen() {
  const navigation = useNavigation()
  const route = useRoute()
  const insets = useSafeAreaInsets()
  const listBuilderOrigin = route.params?.listBuilderOrigin ?? LIST_BUILDER_ORIGIN_PROFILE
  const isFromVenueProfile = isVenueProfileListBuilderOrigin(listBuilderOrigin)
  const [listName, setListName] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [selectedVenues, setSelectedVenues] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  // Which field has the cursor, for the underline only.
  const [focusedField, setFocusedField] = useState(null)

  const selectedIds = new Set(selectedVenues.map((v) => nid(v.venue_id)).filter(Boolean))

  const runSearch = useCallback(async () => {
    setSearching(true)
    const { data: raw } = await searchVenuesByName(searchQuery, 25)
    const rows = raw || []
    const ids = rows.map((r) => nid(r.venue_id)).filter(Boolean)
    if (ids.length) {
      const { data: enriched } = await fetchVenuesByIds(ids)
      const map = new Map((enriched || []).map((v) => [v.venue_id, v]))
      setSearchResults(ids.map((id) => map.get(id) || rows.find((r) => nid(r.venue_id) === id)).filter(Boolean))
    } else {
      setSearchResults([])
    }
    setSearching(false)
  }, [searchQuery])

  useEffect(() => {
    const t = setTimeout(runSearch, 280)
    return () => clearTimeout(t)
  }, [searchQuery, runSearch])

  useEffect(() => {
    const vid = nid(route.params?.venueId)
    if (!vid) return
    let cancelled = false
    ;(async () => {
      const { data } = await fetchVenuesByIds([vid])
      if (cancelled || !data?.[0]) return
      setSelectedVenues([data[0]])
    })()
    return () => {
      cancelled = true
    }
  }, [route.params?.venueId])

  const handleAdd = (venue) => {
    const vid = nid(venue.venue_id)
    if (!vid || selectedIds.has(vid)) return
    setSelectedVenues((prev) => [...prev, venue])
  }

  const handleRemove = (venueId) => {
    setSelectedVenues((prev) => prev.filter((v) => nid(v.venue_id) !== nid(venueId)))
  }

  const handleSave = async () => {
    const name = listName.trim()
    if (!name) {
      setError('Enter a list name')
      return
    }
    setError(null)
    setSaving(true)
    const { data, error: ce } = await createList(name, { list_visibility: 'public' })
    if (ce || !data?.list_id) {
      setError(ce?.message || 'Could not create list')
      setSaving(false)
      return
    }
    const listId = data.list_id
    for (const v of selectedVenues) {
      const vid = nid(v.venue_id)
      if (vid) await addVenueToList(listId, vid)
    }
    setSaving(false)
    haptics.success()
    if (isFromVenueProfile) {
      navigation.goBack()
    } else {
      navigation.replace('ListDetail', { listId })
    }
  }

  /** Close (×) / back: pops to whichever screen pushed CreateList (Profile vs Venue Profile). */
  const handleClose = () => {
    navigation.goBack()
  }

  const saveDisabled = saving || !listName.trim()
  const noResults = !searching && Boolean(searchQuery.trim()) && searchResults.length === 0

  return (
    <KeyboardAvoidingView
      style={[styles.root, { paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Close and Save stay in the bar at the top, so the keyboard can never cover them. */}
      <View style={styles.topBar}>
        <PressableScale
          onPress={handleClose}
          style={styles.topBtn}
          scaleTo={pressScale.icon}
          dimTo={0.6}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <X size={22} color={colors.textPrimary} strokeWidth={1.75} />
        </PressableScale>
        <PressableScale
          onPress={handleSave}
          disabled={saveDisabled}
          dimTo={1}
          style={[styles.saveBtn, saveDisabled && !saving && styles.saveBtnDisabled]}
          accessibilityRole="button"
          accessibilityLabel="Save list"
          accessibilityState={{ disabled: saveDisabled, busy: saving }}
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.textOnDark} />
          ) : (
            <Text style={[styles.saveBtnText, saveDisabled && styles.saveBtnTextDisabled]}>SAVE</Text>
          )}
        </PressableScale>
      </View>

      <ErrorNotice message={error} style={styles.errorNotice} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + spacing['3xl'] }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.pageTitle} accessibilityRole="header">
          New List
        </Text>
        <Text style={styles.pageSubtitle}>Create your curated collection</Text>

        <Text style={styles.label}>LIST NAME</Text>
        <TextInput
          style={[styles.nameInput, focusedField === 'name' && styles.fieldFocused]}
          value={listName}
          onChangeText={(t) => {
            setListName(t)
            setError(null)
          }}
          placeholder="e.g. Best Date Spots"
          placeholderTextColor={colors.textMuted}
          maxLength={100}
          onFocus={() => setFocusedField('name')}
          onBlur={() => setFocusedField((f) => (f === 'name' ? null : f))}
          accessibilityLabel="List name"
        />

        {selectedVenues.length > 0 && (
          <View style={styles.block}>
            <Text style={styles.label}>YOUR LIST ({selectedVenues.length})</Text>
            <View style={styles.rows}>
              {selectedVenues.map((v) => (
                <View key={v.venue_id} style={styles.venueLine}>
                  <VenueRow
                    style={styles.venueLineRow}
                    divider={false}
                    size="compact"
                    name={v.name}
                    photoUrl={v.primary_photo_url}
                    neighborhood={neighborhoodLabel(v)}
                  />
                  <PressableScale
                    onPress={() => handleRemove(v.venue_id)}
                    style={styles.removeBtn}
                    scaleTo={pressScale.icon}
                    dimTo={0.6}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${v.name || 'venue'}`}
                  >
                    <Trash2 size={18} color={colors.textSecondary} strokeWidth={1.75} />
                  </PressableScale>
                </View>
              ))}
            </View>
          </View>
        )}

        <Text style={styles.label}>ADD PLACES</Text>
        <View style={[styles.searchWrap, focusedField === 'search' && styles.fieldFocused]}>
          <Search size={18} color={colors.borderInput} strokeWidth={2} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search venues..."
            placeholderTextColor={colors.textTag}
            autoCorrect={false}
            returnKeyType="search"
            onFocus={() => setFocusedField('search')}
            onBlur={() => setFocusedField((f) => (f === 'search' ? null : f))}
            accessibilityLabel="Search venues"
          />
        </View>

        {selectedVenues.length === 0 && !searchQuery.trim() ? (
          <Text style={styles.hint}>Search to add venues to your list</Text>
        ) : null}

        {searching ? (
          <VenueListSkeleton count={4} imageWidth={68} imageHeight={76} />
        ) : noResults ? (
          <EmptyState icon={Search} title="No venues found" style={styles.noResults} />
        ) : (
          searchResults.map((v) => {
            const vid = nid(v.venue_id)
            const added = selectedIds.has(vid)
            return (
              <View key={v.venue_id} style={styles.venueLine}>
                <VenueRow
                  style={styles.venueLineRow}
                  divider={false}
                  size="compact"
                  name={v.name || 'Venue'}
                  photoUrl={v.primary_photo_url}
                  neighborhood={neighborhoodLabel(v)}
                />
                <PressableScale
                  onPress={() => handleAdd(v)}
                  disabled={added}
                  haptic="selection"
                  hitSlop={6}
                  style={[styles.addBtn, added && styles.addBtnAdded]}
                  accessibilityRole="button"
                  accessibilityLabel={added ? `${v.name || 'Venue'} added` : `Add ${v.name || 'Venue'}`}
                  accessibilityState={{ disabled: added }}
                >
                  {added ? <Check size={12} color={colors.textMuted} strokeWidth={2.5} /> : null}
                  <Text style={[styles.addBtnText, added && styles.addBtnTextAdded]}>
                    {added ? 'Added' : '+ Add'}
                  </Text>
                </PressableScale>
              </View>
            )
          })
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.backgroundCanvas },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 56,
    // The 22 pt cross sits in a 44 pt target; this lines its edge up with the page margin.
    paddingLeft: spacing.xl - 11,
    paddingRight: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  topBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  saveBtn: {
    minWidth: 88,
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
  },
  // Nothing to save yet: the same block, drained of colour.
  saveBtnDisabled: { backgroundColor: colors.border },
  saveBtnText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.xs,
    letterSpacing: 1.2,
    color: colors.textOnDark,
  },
  saveBtnTextDisabled: { color: colors.textMuted },
  errorNotice: { marginHorizontal: spacing.xl, marginTop: spacing.md },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.xl, paddingTop: spacing.xl },
  pageTitle: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.4,
    color: colors.textPrimary,
  },
  pageSubtitle: {
    marginTop: spacing.xs,
    marginBottom: spacing['2xl'],
    fontFamily: fontFamilies.frauncesItalic,
    fontSize: 15,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  label: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.2,
    color: colors.textSecondary,
  },
  // The name is written straight onto the page, on a rule that darkens while it is being typed.
  nameInput: {
    minHeight: 52,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm + 2,
    paddingHorizontal: 0,
    marginBottom: spacing['2xl'],
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes['2xl'],
    color: colors.textPrimary,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderInput,
  },
  fieldFocused: { borderBottomColor: colors.textPrimary },
  block: { marginBottom: spacing['2xl'] },
  rows: { marginTop: spacing.xs },
  // A venue line: the shared row, with its one action beside it (a sibling, so that a screen reader
  // reaches the action as well as the row).
  venueLine: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  venueLineRow: { flex: 1, minWidth: 0 },
  removeBtn: {
    width: 44,
    height: 44,
    marginLeft: spacing.xs,
    marginRight: -spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Same search line as Browse: an icon, the words, a rule underneath.
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    marginBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderInput,
  },
  searchIcon: { marginRight: spacing.md },
  searchInput: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 0,
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.base,
    color: colors.textPrimary,
  },
  hint: {
    marginTop: spacing.xl,
    textAlign: 'center',
    fontFamily: fontFamilies.frauncesItalic,
    fontSize: 15,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  noResults: { flex: 0, paddingVertical: spacing['2xl'] },
  addBtn: {
    flexDirection: 'row',
    gap: 5,
    minWidth: 76,
    height: 36,
    marginLeft: spacing.md,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.browseAccent,
  },
  addBtnAdded: { borderColor: colors.border },
  addBtnText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.browseAccent,
  },
  addBtnTextAdded: { color: colors.textMuted },
})
