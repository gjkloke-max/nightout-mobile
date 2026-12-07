import { useState, useEffect } from 'react'
import {
  View,
  Text,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Animated,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X, ChevronRight } from 'lucide-react-native'
import { getListsForAddModal, createList, addVenuesToListBulk } from '../utils/venueLists'
import { colors, fontSizes, fontFamilies, spacing } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from './ui/PressableScale'
import { LoadingState, EmptyState, ErrorNotice } from './ui/StateViews'
import { usePresence } from '../hooks/usePresence'
import { useSheetMotion } from '../hooks/useSheetMotion'
import { haptics } from '../utils/haptics'

export default function SavePlacesToListModal({ visible, onClose, venueIds = [], sourceTitle, onSaved }) {
  const insets = useSafeAreaInsets()
  const presence = usePresence(Boolean(visible))
  const sheet = useSheetMotion(presence, onClose)
  const [lists, setLists] = useState([])
  const [loading, setLoading] = useState(false)
  const [addingToListId, setAddingToListId] = useState(null)
  const [error, setError] = useState(null)
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)
  const [nameFocused, setNameFocused] = useState(false)

  const ids = (venueIds || []).map((id) => Number(id)).filter((n) => !Number.isNaN(n))
  const count = ids.length

  useEffect(() => {
    if (!visible) return
    const load = async () => {
      setLoading(true)
      setError(null)
      const { data, error: err } = await getListsForAddModal()
      setLists(data || [])
      setError(err?.message || null)
      setLoading(false)
    }
    load()
  }, [visible])

  const handlePickList = async (listId) => {
    setAddingToListId(listId)
    setError(null)
    const { error: err } = await addVenuesToListBulk(listId, ids)
    setAddingToListId(null)
    if (err) {
      setError(err.message || 'Could not save')
      return
    }
    haptics.success()
    onSaved?.()
    onClose()
  }

  const handleCreate = async () => {
    const name = newName.trim()
    if (!name) {
      Alert.alert('Name required', 'Enter a name for the new list.')
      return
    }
    setCreating(true)
    setError(null)
    const { data: newList, error: createErr } = await createList(name, { list_visibility: 'public' })
    if (createErr || !newList?.list_id) {
      setCreating(false)
      setError(createErr?.message || 'Could not create list')
      return
    }
    setNewName('')
    const { error: bulkErr } = await addVenuesToListBulk(newList.list_id, ids)
    setCreating(false)
    if (bulkErr) {
      setError(bulkErr.message || 'Could not add places')
      return
    }
    haptics.success()
    onSaved?.()
    onClose()
  }

  const busy = addingToListId != null || creating

  return (
    <Modal visible={presence.mounted} transparent statusBarTranslucent animationType="none" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.root, { paddingTop: Math.max(spacing.lg, insets.top) + spacing.xl }]}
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
              <Text style={styles.headerTitle} accessibilityRole="header">
                Save to my lists
              </Text>
              {sourceTitle ? (
                <Text style={styles.context} numberOfLines={2}>
                  From <Text style={styles.bold}>{sourceTitle}</Text>
                  {count > 0 ? ` · ${count} ${count === 1 ? 'place' : 'places'}` : ''}
                </Text>
              ) : null}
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

          {loading ? (
            <LoadingState style={styles.state} />
          ) : (lists || []).length === 0 ? (
            <EmptyState title="You don't have any lists yet." style={styles.state} />
          ) : (
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {(lists || []).map((l) => (
                <PressableScale
                  key={l.list_id}
                  style={styles.row}
                  scaleTo={pressScale.card}
                  dimTo={0.9}
                  onPress={() => handlePickList(l.list_id)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Save to ${l.list_name}`}
                  accessibilityState={{ disabled: busy, busy: addingToListId === l.list_id }}
                >
                  <Text style={styles.rowTitle} numberOfLines={2}>
                    {l.list_name}
                  </Text>
                  {addingToListId === l.list_id ? (
                    <ActivityIndicator size="small" color={colors.browseAccent} />
                  ) : (
                    <ChevronRight size={18} color={colors.textSecondary} strokeWidth={1.75} />
                  )}
                </PressableScale>
              ))}
            </ScrollView>
          )}

          <ErrorNotice message={error} style={styles.errorNotice} />

          {/* The new-list field and its button stay at the foot of the sheet, above the keyboard
              and clear of the home indicator. */}
          <View style={[styles.newBlock, { paddingBottom: Math.max(spacing.base, insets.bottom + spacing.sm) }]}>
            <Text style={styles.newLabel}>New list</Text>
            <TextInput
              style={[styles.input, nameFocused && styles.inputFocused]}
              placeholder="List name"
              placeholderTextColor={colors.textMuted}
              value={newName}
              onChangeText={setNewName}
              onFocus={() => setNameFocused(true)}
              onBlur={() => setNameFocused(false)}
              accessibilityLabel="New list name"
            />
            <PressableScale
              style={styles.createBtn}
              dimTo={1}
              onPress={handleCreate}
              disabled={busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy, busy: creating }}
            >
              {creating ? (
                <ActivityIndicator size="small" color={colors.textOnDark} />
              ) : (
                <Text style={styles.createBtnText}>Create & save</Text>
              )}
            </PressableScale>
          </View>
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
  // The sheet floats over the page, so it keeps a shadow; square like everything else. It gives
  // up height when the keyboard takes it, and the list of lists is what shrinks.
  sheet: {
    flexShrink: 1,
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
  headerTitle: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: 22,
    lineHeight: 28,
    color: colors.textPrimary,
  },
  context: {
    marginTop: spacing.xs,
    fontSize: fontSizes.sm,
    lineHeight: 20,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
  },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  bold: { fontFamily: fontFamilies.interSemiBold, color: colors.textPrimary },
  state: { flex: 0, paddingVertical: spacing.xl },
  list: { flexGrow: 0, flexShrink: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 56,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  rowTitle: {
    flex: 1,
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes.lg,
    lineHeight: 23,
    color: colors.textPrimary,
  },
  errorNotice: { marginHorizontal: spacing.xl, marginTop: spacing.md },
  newBlock: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.base,
  },
  newLabel: {
    marginBottom: spacing.sm,
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderInput,
    backgroundColor: colors.backgroundElevated,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
  },
  inputFocused: { borderColor: colors.textPrimary },
  createBtn: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.browseAccent,
  },
  createBtnText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.xs,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
})
