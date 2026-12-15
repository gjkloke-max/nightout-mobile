/**
 * Choosing a home neighborhood: a field that opens a sheet with a search box and the list.
 *
 * Used when setting up an account and in Edit Profile. `value` and `onChange` carry the stored
 * neighborhood name; the caller saves it (services/userHomeLocation). With `allowNone` the list
 * starts with a "none" row (`noneLabel`), which gives ''. A value of null means nothing has been
 * chosen yet, so the field shows its placeholder.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, ChevronDown, Search } from 'lucide-react-native'
import { colors, fontFamilies, fontSizes, pressScale, spacing } from '../theme'
import { usePresence } from '../hooks/usePresence'
import { haptics } from '../utils/haptics'
import PressableScale from './ui/PressableScale'
import {
  displayNeighborhoodName,
  filterHomeNeighborhoods,
  listHomeNeighborhoods,
} from '../services/homeNeighborhoods'

export default function HomeNeighborhoodPicker({
  value,
  onChange,
  allowNone = false,
  noneLabel = 'None',
  placeholder = 'Choose your neighborhood',
  fieldStyle,
  valueTextStyle,
  placeholderTextStyle,
}) {
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  const sheet = usePresence(open)
  const loadingRef = useRef(false)

  const load = async () => {
    if (loadingRef.current) return
    loadingRef.current = true
    setLoadFailed(false)
    try {
      setOptions(await listHomeNeighborhoods())
    } catch (e) {
      console.warn('[home neighborhood] list failed', e?.message || e)
      setLoadFailed(true)
    } finally {
      loadingRef.current = false
    }
  }

  // Loaded when the field first appears, so the sheet opens with its list already there.
  useEffect(() => {
    load()
  }, [])

  // The sheet sits at the bottom of the screen, where the keyboard opens: lift it clear.
  useEffect(() => {
    if (!open) return undefined
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const show = Keyboard.addListener(showEvent, (e) => setKeyboardHeight(e?.endCoordinates?.height || 0))
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0))
    return () => {
      show.remove()
      hide.remove()
      setKeyboardHeight(0)
    }
  }, [open])

  const shown = useMemo(() => filterHomeNeighborhoods(options || [], query), [options, query])

  const close = () => {
    Keyboard.dismiss()
    setOpen(false)
    setQuery('')
  }

  const choose = (name) => {
    haptics.selection()
    onChange?.(name)
    close()
  }

  const noneChosen = allowNone && value === ''
  const label = value ? displayNeighborhoodName(value) : noneChosen ? noneLabel : ''
  const sheetMaxHeight = Math.max(280, windowHeight - insets.top - spacing['2xl'] - keyboardHeight)

  return (
    <>
      <PressableScale
        style={[styles.field, fieldStyle]}
        scaleTo={pressScale.card}
        haptic="tap"
        onPress={() => {
          if (!options && !loadingRef.current) load()
          setOpen(true)
        }}
        accessibilityRole="button"
        accessibilityLabel={`Home neighborhood, ${label || 'none chosen'}`}
      >
        <Text
          style={label ? [styles.fieldValue, valueTextStyle] : [styles.fieldPlaceholder, placeholderTextStyle]}
          numberOfLines={1}
        >
          {label || placeholder}
        </Text>
        <ChevronDown size={18} color={colors.textSecondary} strokeWidth={1.75} />
      </PressableScale>

      <Modal visible={sheet.mounted} transparent statusBarTranslucent animationType="none" onRequestClose={close}>
        <View style={[styles.root, { paddingBottom: keyboardHeight }]}>
          <Animated.View style={[styles.backdrop, { opacity: sheet.progress }]}>
            <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel="Close" />
          </Animated.View>
          <Animated.View
            style={[
              styles.sheet,
              { maxHeight: sheetMaxHeight, paddingBottom: keyboardHeight ? 0 : Math.max(insets.bottom, spacing.lg) },
              sheet.reduced
                ? { opacity: sheet.progress }
                : {
                    transform: [
                      {
                        translateY: sheet.progress.interpolate({
                          inputRange: [0, 1],
                          outputRange: [windowHeight * 0.72, 0],
                        }),
                      },
                    ],
                  },
            ]}
          >
            <View style={styles.header}>
              <Text style={styles.title} accessibilityRole="header">
                Home neighborhood
              </Text>
              <PressableScale style={styles.doneBtn} dimTo={0.6} onPress={close} accessibilityRole="button">
                <Text style={styles.done}>Done</Text>
              </PressableScale>
            </View>

            <View style={styles.searchRow}>
              <Search size={18} color={colors.textSecondary} strokeWidth={1.75} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder="Search, e.g. Wicker Park"
                placeholderTextColor={colors.textMuted}
                autoCorrect={false}
                autoCapitalize="words"
                returnKeyType="search"
                clearButtonMode="while-editing"
                accessibilityLabel="Search neighborhoods"
              />
            </View>

            {options == null ? (
              <View style={styles.state}>
                {loadFailed ? (
                  <>
                    <Text style={styles.stateText}>Couldn’t load neighborhoods.</Text>
                    <PressableScale style={styles.retryBtn} dimTo={0.6} onPress={load} accessibilityRole="button">
                      <Text style={styles.done}>Try again</Text>
                    </PressableScale>
                  </>
                ) : (
                  <ActivityIndicator color={colors.textSecondary} />
                )}
              </View>
            ) : (
              <FlatList
                data={shown}
                keyExtractor={(item) => String(item.id)}
                style={styles.list}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                initialNumToRender={14}
                ListHeaderComponent={
                  allowNone && !query.trim() ? (
                    <Pressable
                      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                      onPress={() => choose('')}
                      accessibilityRole="button"
                      accessibilityState={{ selected: noneChosen }}
                    >
                      <View style={styles.rowBody}>
                        <Text style={styles.rowText}>{noneLabel}</Text>
                      </View>
                      {noneChosen ? <Check size={18} color={colors.browseAccent} strokeWidth={2} /> : null}
                    </Pressable>
                  ) : null
                }
                ListEmptyComponent={
                  <View style={styles.state}>
                    <Text style={styles.stateText}>No neighborhood matches “{query.trim()}”.</Text>
                  </View>
                }
                renderItem={({ item }) => {
                  const selected = item.name === value
                  return (
                    <Pressable
                      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                      onPress={() => choose(item.name)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={
                        item.includes.length ? `${item.label}, includes ${item.includes.join(', ')}` : item.label
                      }
                    >
                      <View style={styles.rowBody}>
                        <Text style={styles.rowText} numberOfLines={1}>
                          {item.label}
                        </Text>
                        {item.includes.length ? (
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {item.includes.join(' · ')}
                          </Text>
                        ) : null}
                      </View>
                      {selected ? <Check size={18} color={colors.browseAccent} strokeWidth={2} /> : null}
                    </Pressable>
                  )
                }}
              />
            )}
          </Animated.View>
        </View>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.borderInput,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    backgroundColor: colors.backgroundElevated,
  },
  fieldValue: { flex: 1, fontSize: fontSizes.base, fontFamily: fontFamilies.inter, color: colors.textPrimary },
  fieldPlaceholder: { flex: 1, fontSize: fontSizes.base, fontFamily: fontFamilies.inter, color: colors.textMuted },
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  // A sheet floats, so it keeps a shadow; like everything else in the app its corners are square.
  sheet: {
    backgroundColor: colors.backgroundElevated,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingLeft: spacing.xl,
    paddingRight: spacing.sm,
  },
  title: { fontSize: fontSizes.xl, lineHeight: 26, fontFamily: fontFamilies.frauncesRegular, color: colors.textPrimary },
  doneBtn: { minWidth: 44, minHeight: 44, paddingHorizontal: spacing.base, alignItems: 'center', justifyContent: 'center' },
  done: { fontSize: fontSizes.sm, color: colors.browseAccent, fontFamily: fontFamilies.interSemiBold },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
    marginHorizontal: spacing.xl,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderInput,
    backgroundColor: colors.backgroundCanvas,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 0,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
  },
  // Gives way first when the sheet is short of room, so the list scrolls inside the sheet.
  list: { flexShrink: 1, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderInput },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minHeight: 52,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowPressed: { backgroundColor: 'rgba(24,24,27,0.04)' },
  rowBody: { flex: 1 },
  rowText: { fontSize: fontSizes.base, fontFamily: fontFamilies.inter, color: colors.textPrimary },
  rowSub: {
    marginTop: 2,
    fontSize: fontSizes.xs,
    lineHeight: 17,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
  },
  state: { minHeight: 120, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, gap: spacing.sm },
  stateText: { fontSize: fontSizes.sm, fontFamily: fontFamilies.inter, color: colors.textSecondary, textAlign: 'center' },
  retryBtn: { minHeight: 44, paddingHorizontal: spacing.base, alignItems: 'center', justifyContent: 'center' },
})
