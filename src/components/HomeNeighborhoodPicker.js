/**
 * Choosing a home: a field that opens a sheet with two ways to do it.
 *
 *   Neighborhood  a search box and the list of neighborhoods by the names people use
 *   Address       type an address, pick a suggestion, and the neighborhood is found from it
 *
 * Used when setting up an account and in Edit Profile. `value` and `onChange` carry a home choice
 * (see services/userHomeLocation); the caller saves it. With `allowNone` the list starts with a
 * "none" row (`noneLabel`), which gives { kind: 'none' }. A value of null means nothing has been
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
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, ChevronDown, MapPin, Search } from 'lucide-react-native'
import { colors, fontFamilies, fontSizes, pressScale, spacing } from '../theme'
import { usePresence } from '../hooks/usePresence'
import { haptics } from '../utils/haptics'
import PressableScale from './ui/PressableScale'
import PoweredByGoogle from './PoweredByGoogle'
import { filterHomeNeighborhoods, listHomeNeighborhoods, resolveHomeFromPoint } from '../services/homeNeighborhoods'
import { fetchAddressPredictions, fetchPlaceDetails, hasAddressAutocomplete } from '../services/placesAutocomplete'
import { HOME_NONE, homeChoiceLabel, streetOfAddress } from '../services/userHomeLocation'

const MODE_NEIGHBORHOOD = 'neighborhood'
const MODE_ADDRESS = 'address'
/** Suggestions are asked for once typing pauses, and not for a word or two. */
const ADDRESS_MIN_CHARS = 3
const ADDRESS_PAUSE_MS = 350

export default function HomeNeighborhoodPicker({
  value,
  onChange,
  allowNone = false,
  noneLabel = 'None',
  placeholder = 'Choose a neighborhood or enter your address',
  fieldStyle,
  valueTextStyle,
  placeholderTextStyle,
}) {
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState(MODE_NEIGHBORHOOD)
  const [options, setOptions] = useState(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [addressText, setAddressText] = useState('')
  const [predictions, setPredictions] = useState([])
  const [predictionsLoading, setPredictionsLoading] = useState(false)
  const [addressBusy, setAddressBusy] = useState(false)
  const [addressError, setAddressError] = useState('')
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  const sheet = usePresence(open)
  const loadingRef = useRef(false)
  const addressInputRef = useRef(null)
  // Counts address lookups, so an answer that arrives after a newer one was asked for is dropped.
  const addressRequestRef = useRef(0)
  const addressOffered = hasAddressAutocomplete()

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

  // Address suggestions, once typing pauses.
  useEffect(() => {
    if (!open || mode !== MODE_ADDRESS) return undefined
    const typed = addressText.trim()
    const request = ++addressRequestRef.current
    if (typed.length < ADDRESS_MIN_CHARS) {
      setPredictions([])
      setPredictionsLoading(false)
      return undefined
    }
    setPredictionsLoading(true)
    const timer = setTimeout(async () => {
      const found = await fetchAddressPredictions(typed)
      if (addressRequestRef.current !== request) return
      setPredictions(found)
      setPredictionsLoading(false)
    }, ADDRESS_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [open, mode, addressText])

  const shown = useMemo(() => filterHomeNeighborhoods(options || [], query), [options, query])

  const close = () => {
    Keyboard.dismiss()
    addressRequestRef.current++
    setOpen(false)
    setQuery('')
    setAddressText('')
    setPredictions([])
    setPredictionsLoading(false)
    setAddressBusy(false)
    setAddressError('')
  }

  const choose = (home) => {
    haptics.selection()
    onChange?.(home)
    close()
  }

  const chooseNeighborhood = (item) =>
    choose({
      kind: 'neighborhood',
      microName: item.name,
      lat: item.lat,
      lng: item.lng,
      areaId: item.areaId,
      areaName: item.areaName,
    })

  /** A suggestion was picked: find where it is, then the neighborhood that point is in. */
  const chooseAddress = async (prediction) => {
    if (addressBusy) return
    Keyboard.dismiss()
    const request = ++addressRequestRef.current
    setAddressBusy(true)
    setAddressError('')
    try {
      const place = await fetchPlaceDetails(prediction.placeId)
      if (addressRequestRef.current !== request) return
      if (!place) {
        setAddressError('We couldn’t look up that address. Try again, or choose a neighborhood.')
        return
      }
      // null when the address is outside the city: the home is then the address's own point.
      const found = await resolveHomeFromPoint(place.lat, place.lng)
      if (addressRequestRef.current !== request) return
      choose({
        kind: 'address',
        address: place.formattedAddress || prediction.description,
        lat: place.lat,
        lng: place.lng,
        microName: found?.microName ?? null,
        areaId: found?.areaId ?? null,
        areaName: found?.areaName ?? null,
      })
    } catch (e) {
      console.warn('[home address] lookup failed', e?.message || e)
      if (addressRequestRef.current === request) {
        setAddressError('We couldn’t find the neighborhood for that address. Try again, or choose a neighborhood.')
      }
    } finally {
      if (addressRequestRef.current === request) setAddressBusy(false)
    }
  }

  const showMode = (next) => {
    if (next === mode) return
    haptics.selection()
    setMode(next)
    setAddressError('')
    if (next === MODE_ADDRESS) setTimeout(() => addressInputRef.current?.focus(), 60)
    else Keyboard.dismiss()
  }

  const noneChosen = allowNone && value?.kind === 'none'
  const fromAddress = value?.kind === 'address' && Boolean(value.address)
  const label = noneChosen ? noneLabel : homeChoiceLabel(value)
  const sheetMaxHeight = Math.max(280, windowHeight - insets.top - spacing['2xl'] - keyboardHeight)
  const addressTyped = addressText.trim().length >= ADDRESS_MIN_CHARS

  return (
    <>
      <PressableScale
        style={[styles.field, fieldStyle]}
        scaleTo={pressScale.card}
        haptic="tap"
        onPress={() => {
          if (!options && !loadingRef.current) load()
          setMode(fromAddress && addressOffered ? MODE_ADDRESS : MODE_NEIGHBORHOOD)
          setOpen(true)
        }}
        accessibilityRole="button"
        accessibilityLabel={`Home neighborhood, ${label || 'none chosen'}`}
      >
        <View style={styles.fieldBody}>
          <Text
            style={label ? [styles.fieldValue, valueTextStyle] : [styles.fieldPlaceholder, placeholderTextStyle]}
            numberOfLines={1}
          >
            {label || placeholder}
          </Text>
          {fromAddress ? (
            <Text style={styles.fieldFrom} numberOfLines={1}>
              From {streetOfAddress(value.address)}
            </Text>
          ) : null}
        </View>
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

            {addressOffered ? (
              <View style={styles.modes} accessibilityRole="tablist">
                {[
                  [MODE_NEIGHBORHOOD, 'Neighborhood'],
                  [MODE_ADDRESS, 'Address'],
                ].map(([key, text]) => {
                  const active = mode === key
                  return (
                    <Pressable
                      key={key}
                      style={[styles.mode, active && styles.modeActive]}
                      onPress={() => showMode(key)}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.modeText, active && styles.modeTextActive]}>{text}</Text>
                    </Pressable>
                  )
                })}
              </View>
            ) : null}

            {mode === MODE_ADDRESS ? (
              <>
                <View style={styles.searchRow}>
                  <MapPin size={18} color={colors.textSecondary} strokeWidth={1.75} />
                  <TextInput
                    ref={addressInputRef}
                    style={styles.searchInput}
                    value={addressText}
                    onChangeText={(text) => {
                      setAddressText(text)
                      setAddressError('')
                    }}
                    placeholder="Your street address"
                    placeholderTextColor={colors.textMuted}
                    autoCorrect={false}
                    autoCapitalize="words"
                    autoComplete="street-address"
                    textContentType="fullStreetAddress"
                    returnKeyType="search"
                    clearButtonMode="while-editing"
                    editable={!addressBusy}
                    accessibilityLabel="Your street address"
                  />
                </View>

                <ScrollView style={styles.list} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
                  {addressBusy ? (
                    <View style={styles.state}>
                      <ActivityIndicator color={colors.textSecondary} />
                      <Text style={styles.stateText}>Finding your neighborhood…</Text>
                    </View>
                  ) : addressError ? (
                    <View style={styles.state}>
                      <Text style={styles.stateText} accessibilityRole="alert">
                        {addressError}
                      </Text>
                    </View>
                  ) : predictions.length > 0 ? (
                    <>
                      {predictions.map((p) => (
                        <Pressable
                          key={p.placeId}
                          style={({ pressed }) => [styles.row, styles.addressRow, pressed && styles.rowPressed]}
                          onPress={() => chooseAddress(p)}
                          accessibilityRole="button"
                          accessibilityLabel={p.description}
                        >
                          <MapPin size={16} color={colors.textSecondary} strokeWidth={1.75} />
                          <Text style={[styles.rowText, styles.rowBody]} numberOfLines={2}>
                            {p.description}
                          </Text>
                        </Pressable>
                      ))}
                      {/* Address suggestions come from Google and are shown without a map, which is
                          the case its policies ask for this line. */}
                      <PoweredByGoogle style={styles.attribution} />
                    </>
                  ) : predictionsLoading ? (
                    <View style={styles.state}>
                      <ActivityIndicator color={colors.textSecondary} />
                    </View>
                  ) : addressTyped ? (
                    <View style={styles.state}>
                      <Text style={styles.stateText}>No address found for “{addressText.trim()}”.</Text>
                    </View>
                  ) : (
                    <View style={styles.state}>
                      <Text style={styles.stateText}>
                        Enter your address and we’ll find your neighborhood. Your address stays private.
                      </Text>
                      {fromAddress ? <Text style={styles.stateNow}>Now: {value.address}</Text> : null}
                    </View>
                  )}
                </ScrollView>
              </>
            ) : (
              <>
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
                          onPress={() => choose(HOME_NONE)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: noneChosen }}
                        >
                          <Text style={[styles.rowText, styles.rowBody]}>{noneLabel}</Text>
                          {noneChosen ? <Check size={18} color={colors.browseAccent} strokeWidth={2} /> : null}
                        </Pressable>
                      ) : null
                    }
                    ListEmptyComponent={
                      <View style={styles.state}>
                        <Text style={styles.stateText}>No neighborhood matches “{query.trim()}”.</Text>
                        {addressOffered ? (
                          <PressableScale
                            style={styles.retryBtn}
                            dimTo={0.6}
                            onPress={() => showMode(MODE_ADDRESS)}
                            accessibilityRole="button"
                          >
                            <Text style={styles.done}>Enter your address instead</Text>
                          </PressableScale>
                        ) : null}
                      </View>
                    }
                    renderItem={({ item }) => {
                      const selected = value?.kind !== 'none' && value?.microName === item.name
                      return (
                        <Pressable
                          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                          onPress={() => chooseNeighborhood(item)}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          accessibilityLabel={item.name}
                        >
                          <Text style={[styles.rowText, styles.rowBody]} numberOfLines={1}>
                            {item.name}
                          </Text>
                          {selected ? <Check size={18} color={colors.browseAccent} strokeWidth={2} /> : null}
                        </Pressable>
                      )
                    }}
                  />
                )}
              </>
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
  fieldBody: { flex: 1 },
  fieldValue: { fontSize: fontSizes.base, fontFamily: fontFamilies.inter, color: colors.textPrimary },
  fieldPlaceholder: { fontSize: fontSizes.base, fontFamily: fontFamilies.inter, color: colors.textMuted },
  fieldFrom: {
    marginTop: 2,
    fontSize: fontSizes.xs,
    lineHeight: 17,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
  },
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
  // The two ways to choose, drawn like the Browse tabs: square, the chosen one filled.
  modes: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.xl, marginBottom: spacing.md },
  mode: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.33,
    borderColor: colors.borderInput,
    backgroundColor: colors.backgroundElevated,
  },
  modeActive: { borderColor: colors.backgroundDark, backgroundColor: colors.backgroundDark },
  modeText: {
    fontSize: 11,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    fontFamily: fontFamilies.interBold,
    color: colors.textPrimary,
  },
  modeTextActive: { color: colors.textOnTabActive },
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
  addressRow: { justifyContent: 'flex-start' },
  rowPressed: { backgroundColor: 'rgba(24,24,27,0.04)' },
  rowBody: { flex: 1 },
  rowText: { fontSize: fontSizes.base, fontFamily: fontFamilies.inter, color: colors.textPrimary },
  attribution: { paddingHorizontal: spacing.xl },
  state: { minHeight: 140, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, gap: spacing.sm },
  stateText: { fontSize: fontSizes.sm, lineHeight: 20, fontFamily: fontFamilies.inter, color: colors.textSecondary, textAlign: 'center' },
  stateNow: { fontSize: fontSizes.xs, lineHeight: 17, fontFamily: fontFamilies.inter, color: colors.textMuted, textAlign: 'center' },
  retryBtn: { minHeight: 44, paddingHorizontal: spacing.base, alignItems: 'center', justifyContent: 'center' },
})
