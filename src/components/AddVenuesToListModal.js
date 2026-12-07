import { useState, useEffect, useCallback } from 'react'
import {
  View,
  Text,
  Modal,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Animated,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X, Search, Check } from 'lucide-react-native'
import { searchVenuesByName, fetchVenuesByIds } from '../lib/venueService'
import { addVenueToList } from '../utils/venueLists'
import { venueNeighborhoodLabel } from '../utils/venueNeighborhood'
import { colors, fontSizes, fontFamilies, spacing } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from './ui/PressableScale'
import VenueRow from './ui/VenueRow'
import { LoadingState, EmptyState, ErrorNotice } from './ui/StateViews'
import { usePresence } from '../hooks/usePresence'
import { useSheetMotion } from '../hooks/useSheetMotion'
import { haptics } from '../utils/haptics'

const nid = (id) => {
  if (id == null) return null
  const n = parseInt(String(id), 10)
  return Number.isNaN(n) ? null : n
}

export default function AddVenuesToListModal({ visible, onClose, listId, listName, existingVenueIds = [], onAdded }) {
  const insets = useSafeAreaInsets()
  const presence = usePresence(Boolean(visible))
  const sheet = useSheetMotion(presence, onClose)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [addingId, setAddingId] = useState(null)
  const [error, setError] = useState(null)
  const [justAdded, setJustAdded] = useState(() => new Set())
  const [searchFocused, setSearchFocused] = useState(false)

  const existingSet = new Set([...(existingVenueIds || []).map(nid).filter(Boolean), ...justAdded])

  const runSearch = useCallback(async () => {
    setSearching(true)
    setError(null)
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
    if (!visible) return
    setSearchQuery('')
    setSearchResults([])
    setError(null)
    setJustAdded(new Set())
  }, [visible])

  useEffect(() => {
    if (!visible) return
    const t = setTimeout(() => runSearch(), searchQuery === '' ? 0 : 280)
    return () => clearTimeout(t)
  }, [searchQuery, visible, runSearch])

  const handleAdd = async (venue) => {
    const vid = nid(venue.venue_id)
    if (!vid || existingSet.has(vid)) return
    setAddingId(vid)
    setError(null)
    const { error: err } = await addVenueToList(listId, vid)
    setAddingId(null)
    if (err) {
      setError(err.message || 'Failed to add')
      return
    }
    setJustAdded((prev) => new Set([...prev, vid]))
    haptics.success()
    onAdded?.()
  }

  const noResults = !searching && Boolean(searchQuery.trim()) && searchResults.length === 0

  return (
    <Modal visible={presence.mounted} transparent statusBarTranslucent animationType="none" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.root}
        behavior="padding"
        pointerEvents={visible ? 'auto' : 'none'}
      >
        <Animated.View style={[styles.backdrop, { opacity: presence.progress }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
        </Animated.View>

        {/* A tall sheet: searching needs the room, and the results stay above the keyboard. */}
        <Animated.View
          style={[
            styles.sheet,
            { marginTop: Math.max(spacing.lg, insets.top) + spacing.xl },
            sheet.style,
          ]}
          onLayout={sheet.onLayout}
        >
          {/* Pull the header down to close, as with a system sheet. */}
          <View style={styles.header} {...sheet.dragHandlers}>
            <View style={sheetGrabberRow} pointerEvents="none">
              <View style={sheetGrabber} />
            </View>
            <View style={styles.headerText}>
              <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
                Add to {listName || 'list'}
              </Text>
            </View>
            <PressableScale
              onPress={onClose}
              style={styles.closeBtn}
              scaleTo={pressScale.icon}
              dimTo={0.6}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <X size={20} color={colors.textPrimary} strokeWidth={1.75} />
            </PressableScale>
          </View>

          <View style={[styles.searchWrap, searchFocused && styles.searchWrapFocused]}>
            <Search size={18} color={colors.borderInput} strokeWidth={2} style={styles.searchIcon} />
            <TextInput
              style={styles.input}
              placeholder="Search venues by name..."
              placeholderTextColor={colors.textTag}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              accessibilityLabel="Search venues by name"
            />
          </View>

          <ErrorNotice message={error} style={styles.errorNotice} />

          {searching ? (
            <LoadingState style={styles.state} />
          ) : noResults ? (
            <EmptyState icon={Search} title="No venues found" style={styles.state} />
          ) : (
            <ScrollView
              style={styles.list}
              contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + spacing.xl }]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
            >
              {searchResults.map((v) => {
                const id = nid(v.venue_id)
                const already = id != null && existingSet.has(id)
                const adding = addingId === id
                return (
                  <View key={v.venue_id} style={styles.venueLine}>
                    <VenueRow
                      style={styles.venueLineRow}
                      divider={false}
                      size="compact"
                      name={v.name || 'Venue'}
                      photoUrl={v.primary_photo_url}
                      neighborhood={venueNeighborhoodLabel(v)}
                    />
                    <PressableScale
                      style={[styles.addBtn, already && styles.addBtnAdded]}
                      hitSlop={6}
                      onPress={() => handleAdd(v)}
                      disabled={already || adding}
                      accessibilityRole="button"
                      accessibilityLabel={already ? `${v.name || 'Venue'} added` : `Add ${v.name || 'Venue'}`}
                      accessibilityState={{ disabled: already || adding, busy: adding }}
                    >
                      {adding ? (
                        <ActivityIndicator size="small" color={colors.browseAccent} />
                      ) : (
                        <>
                          {already ? <Check size={12} color={colors.textMuted} strokeWidth={2.5} /> : null}
                          <Text style={[styles.addBtnText, already && styles.addBtnTextAdded]}>
                            {already ? 'Added' : 'Add'}
                          </Text>
                        </>
                      )}
                    </PressableScale>
                  </View>
                )
              })}
            </ScrollView>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const sheetGrabberRow = { position: 'absolute', top: 6, left: 0, right: 0, alignItems: 'center' }
const sheetGrabber = {
  width: 36,
  height: 4,
  borderRadius: 2,
  backgroundColor: colors.borderInput,
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(24,24,27,0.4)',
  },
  // The sheet floats over the page, so it keeps a shadow; square like everything else.
  sheet: {
    flex: 1,
    backgroundColor: colors.backgroundCanvas,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderInput,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: spacing.xl,
    // The 20 pt cross sits in a 44 pt target; this lines its edge up with the sheet margin.
    paddingRight: spacing.xl - 12,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    paddingTop: spacing.sm,
    paddingRight: spacing.sm,
  },
  headerTitle: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: 22,
    lineHeight: 28,
    color: colors.textPrimary,
  },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  // Same search line as Browse: an icon, the words, a rule underneath.
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    marginHorizontal: spacing.xl,
    marginBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderInput,
  },
  searchWrapFocused: { borderBottomColor: colors.textPrimary },
  searchIcon: { marginRight: spacing.md },
  input: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 0,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
  },
  errorNotice: { marginHorizontal: spacing.xl, marginBottom: spacing.sm },
  state: { justifyContent: 'flex-start', paddingTop: spacing['3xl'] },
  list: { flex: 1 },
  listContent: { paddingHorizontal: spacing.xl },
  // A venue line: the shared row, with its one action beside it (a sibling, so that a screen reader
  // reaches the action as well as the row).
  venueLine: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  venueLineRow: { flex: 1, minWidth: 0 },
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
