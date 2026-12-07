import { useState, useEffect, useCallback, useRef } from 'react'
import {
  View,
  Text,
  Modal,
  Pressable,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Animated,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X, Plus, Check } from 'lucide-react-native'
import { getListsForAddModal, addVenueToList } from '../utils/venueLists'
import { colors, fontSizes, spacing, fontFamilies } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from './ui/PressableScale'
import { LoadingState, EmptyState, ErrorNotice } from './ui/StateViews'
import { usePresence } from '../hooks/usePresence'
import { useSheetMotion } from '../hooks/useSheetMotion'
import { haptics } from '../utils/haptics'

function formatListMeta(list) {
  const n = list.item_count ?? 0
  const places = n === 1 ? 'PLACE' : 'PLACES'
  const vis = (list.list_visibility || 'public').toLowerCase()
  if (vis === 'public') {
    return `${n} ${places}`
  }
  const visLabel = vis === 'private' ? 'PRIVATE' : 'FOLLOWERS'
  return `${n} ${places} • ${visLabel}`
}

/**
 * @param {(ctx: { venueId: number, venueName?: string }) => void} [onNavigateToFullCreateList]
 *        When set, "Create new list" opens the shared Profile CreateList screen (not an inline mini-flow).
 */
export default function AddToListModal({
  isOpen,
  onClose,
  venueId,
  venueName,
  onAdded,
  onNavigateToFullCreateList,
}) {
  const insets = useSafeAreaInsets()
  const [lists, setLists] = useState([])
  const [loading, setLoading] = useState(false)
  const [selectedListIds, setSelectedListIds] = useState(() => new Set())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const presence = usePresence(Boolean(isOpen))
  // The screen behind clears the venue as it closes the sheet; the name stays while it slides away.
  const shownVenueName = useRef(venueName)
  if (isOpen) shownVenueName.current = venueName

  const loadLists = useCallback(async () => {
    setLoading(true)
    const { data, error: err } = await getListsForAddModal()
    setLists(data || [])
    setError(err?.message || null)
    setLoading(false)
  }, [])

  useEffect(() => {
    if (isOpen && venueId) {
      loadLists()
      setError(null)
      setSelectedListIds(new Set())
    }
  }, [isOpen, venueId, loadLists])

  const toggleList = (listId) => {
    haptics.selection()
    setSelectedListIds((prev) => {
      const next = new Set(prev)
      if (next.has(listId)) next.delete(listId)
      else next.add(listId)
      return next
    })
  }

  const handleDone = async () => {
    if (!venueId) return
    if (selectedListIds.size === 0) {
      onClose()
      return
    }
    setSaving(true)
    setError(null)
    for (const listId of selectedListIds) {
      const { error: err } = await addVenueToList(listId, venueId)
      if (err) {
        const msg = (err.message || '').toLowerCase()
        const dup = msg.includes('duplicate') || msg.includes('unique') || msg.includes('already')
        if (!dup) {
          setError(err.message || 'Failed to add')
          setSaving(false)
          return
        }
      }
    }
    setSaving(false)
    haptics.success()
    onAdded?.()
    onClose()
  }

  const handleCancel = () => {
    onClose()
  }
  const sheet = useSheetMotion(presence, handleCancel)

  const handleCreateNewListPress = () => {
    if (!venueId || !onNavigateToFullCreateList) return
    onNavigateToFullCreateList({ venueId, venueName })
    onClose()
  }

  if (!presence.mounted) return null

  const useFullCreateFlow = typeof onNavigateToFullCreateList === 'function'
  const subtitle = shownVenueName.current

  return (
    <Modal visible transparent statusBarTranslucent animationType="none" onRequestClose={handleCancel}>
      <View style={styles.root} pointerEvents={isOpen ? 'auto' : 'none'}>
        <Animated.View style={[styles.backdrop, { opacity: presence.progress }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleCancel}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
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
              <Text style={styles.title} accessibilityRole="header">
                Add to List
              </Text>
              {subtitle ? (
                <Text style={styles.venueName} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <PressableScale
              onPress={handleCancel}
              style={styles.closeBtn}
              scaleTo={pressScale.icon}
              dimTo={0.6}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <X size={20} color={colors.textPrimary} strokeWidth={1.75} />
            </PressableScale>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <PressableScale
              style={styles.createTile}
              scaleTo={pressScale.card}
              haptic={useFullCreateFlow ? 'tap' : undefined}
              onPress={useFullCreateFlow ? handleCreateNewListPress : undefined}
              disabled={!useFullCreateFlow}
              accessibilityRole="button"
              accessibilityState={{ disabled: !useFullCreateFlow }}
            >
              <View style={[styles.createIconWrap, !useFullCreateFlow && styles.createIconWrapDisabled]}>
                <Plus size={18} color={colors.textOnDark} strokeWidth={2} />
              </View>
              <Text style={[styles.createLabel, !useFullCreateFlow && styles.createLabelDisabled]}>CREATE NEW LIST</Text>
            </PressableScale>

            <Text style={styles.sectionLabel}>YOUR LISTS</Text>
            {loading ? (
              <LoadingState style={styles.state} />
            ) : lists.length === 0 ? (
              <EmptyState title="You don't have any lists yet." style={styles.state} />
            ) : (
              lists.map((list) => {
                const checked = selectedListIds.has(list.list_id)
                return (
                  <PressableScale
                    key={list.list_id}
                    style={[styles.listRow, checked && styles.listRowSelected]}
                    scaleTo={pressScale.card}
                    dimTo={0.9}
                    onPress={() => toggleList(list.list_id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    accessibilityLabel={`${list.list_name}, ${formatListMeta(list)}`}
                  >
                    <View style={styles.listRowText}>
                      <Text style={styles.listTitle} numberOfLines={1}>
                        {list.list_name}
                      </Text>
                      <Text style={styles.listMeta}>{formatListMeta(list)}</Text>
                    </View>
                    <View style={[styles.check, checked && styles.checkOn]}>
                      {checked ? <Check size={14} color={colors.textOnDark} strokeWidth={3} /> : null}
                    </View>
                  </PressableScale>
                )
              })
            )}
          </ScrollView>

          <ErrorNotice message={error} style={styles.errorNotice} />

          <View style={[styles.footer, { paddingBottom: Math.max(spacing.base, insets.bottom + spacing.sm) }]}>
            <PressableScale style={styles.btnCancel} onPress={handleCancel} accessibilityRole="button">
              <Text style={styles.btnCancelText}>CANCEL</Text>
            </PressableScale>
            <PressableScale
              style={styles.btnDone}
              dimTo={1}
              onPress={handleDone}
              disabled={saving}
              accessibilityRole="button"
              accessibilityState={{ disabled: saving, busy: saving }}
            >
              {saving ? (
                <ActivityIndicator color={colors.textOnDark} size="small" />
              ) : (
                <Text style={styles.btnDoneText}>DONE</Text>
              )}
            </PressableScale>
          </View>
        </Animated.View>
      </View>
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
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(24,24,27,0.4)',
  },
  // The sheet floats over the page, so it keeps a shadow; square like everything else.
  sheet: {
    width: '100%',
    maxWidth: 448,
    maxHeight: '88%',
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
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    paddingTop: spacing.sm,
    paddingRight: spacing.sm,
  },
  title: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: 22,
    lineHeight: 28,
    color: colors.textPrimary,
  },
  venueName: {
    marginTop: 2,
    fontFamily: fontFamilies.frauncesItalic,
    fontSize: 15,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { flexGrow: 0 },
  scrollContent: {
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  createTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 60,
    marginHorizontal: spacing.xl,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderInput,
  },
  createIconWrap: {
    width: 36,
    height: 36,
    backgroundColor: colors.backgroundDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createIconWrapDisabled: { backgroundColor: colors.borderInput },
  createLabel: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.xs,
    letterSpacing: 1.2,
    color: colors.textPrimary,
  },
  createLabelDisabled: { color: colors.textMuted },
  sectionLabel: {
    marginTop: spacing.xl,
    marginHorizontal: spacing.xl,
    paddingBottom: spacing.sm,
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.2,
    color: colors.textSecondary,
  },
  state: { flex: 0, paddingVertical: spacing.xl },
  // A list to tick: a flat row on a hairline, tinted when it is chosen.
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 64,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderInput,
  },
  listRowSelected: {
    backgroundColor: 'rgba(157, 23, 77, 0.06)',
  },
  listRowText: { flex: 1, minWidth: 0, gap: 3 },
  listTitle: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes.lg,
    lineHeight: 23,
    color: colors.textPrimary,
  },
  listMeta: {
    fontFamily: fontFamilies.interMedium,
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 1.1,
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },
  check: {
    width: 22,
    height: 22,
    borderWidth: 1.5,
    borderColor: colors.borderInput,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundElevated,
  },
  checkOn: {
    borderColor: colors.browseAccent,
    backgroundColor: colors.browseAccent,
  },
  errorNotice: { marginHorizontal: spacing.xl, marginBottom: spacing.md },
  // The actions stay put at the foot of the sheet, clear of the home indicator.
  footer: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderInput,
  },
  btnCancel: {
    flex: 1,
    height: 48,
    borderWidth: 1,
    borderColor: colors.borderInput,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundElevated,
  },
  btnCancelText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.xs,
    letterSpacing: 1.2,
    color: colors.textPrimary,
  },
  btnDone: {
    flex: 1,
    height: 48,
    backgroundColor: colors.browseAccent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDoneText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.xs,
    letterSpacing: 1.2,
    color: colors.textOnDark,
  },
})
