import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AccessibilityInfo,
  Animated,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BookOpen, X } from 'lucide-react-native'
import { colors, fontSizes, fontFamilies, spacing } from '../../theme'
import { durations, easings, pressScale } from '../../theme/motion'
import PressableScale from '../ui/PressableScale'
import { LoadingState } from '../ui/StateViews'
import { fetchVenueMenuItems, fetchVenueMenuOutline } from '../../services/venueMenu'
import { cleanUrl } from '../../utils/venueProfileUtils'
import {
  formatMenuReadDate,
  groupMenuItems,
  menuItemOptions,
  menuItemPrice,
  menuSectionBatches,
  menuSectionsTeaser,
  menuSummaryText,
  orderMenuSections,
} from '../../utils/venueMenuUtils'

/**
 * The outline of a venue's menu (sections and where it was read from). `sections` is empty while
 * loading, when the venue has no menu, and when the request fails: the screen then shows no menu row.
 */
export function useVenueMenuOutline(venueId) {
  const [outline, setOutline] = useState({ venueId: null, sections: [], source: null })
  useEffect(() => {
    let current = true
    if (venueId == null) return undefined
    fetchVenueMenuOutline(venueId)
      .then((res) => {
        if (current) setOutline({ venueId, sections: orderMenuSections(res.sections), source: res.source })
      })
      .catch(() => {
        if (current) setOutline({ venueId, sections: [], source: null })
      })
    return () => {
      current = false
    }
  }, [venueId])
  // Never show one venue's menu on another venue's screen while the new one loads.
  return outline.venueId === venueId ? outline : { venueId, sections: [], source: null }
}

/** Every item of the menu, by section id. Large menus are fetched in a few requests side by side. */
async function fetchWholeMenu(sections) {
  const batches = menuSectionBatches(sections)
  const rows = await Promise.all(batches.map((ids) => fetchVenueMenuItems(ids)))
  return groupMenuItems(rows.flat())
}

function MenuItem({ item, last }) {
  const price = menuItemPrice(item)
  const options = menuItemOptions(item)
  return (
    <View style={[styles.item, last && styles.itemLast]}>
      <View style={styles.itemLine}>
        <Text style={styles.itemName}>{item.item_name}</Text>
        {price ? <Text style={styles.itemPrice}>{price}</Text> : null}
      </View>
      {options.length ? (
        <View style={styles.optionRow}>
          {options.map((o, index) => (
            <View key={`${o.name}-${index}`} style={styles.option}>
              {o.name ? <Text style={styles.optionName}>{o.name}</Text> : null}
              <Text style={styles.optionPrice}>{o.price}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {item.description ? <Text style={styles.itemDesc}>{item.description}</Text> : null}
    </View>
  )
}

/**
 * The menu itself, on a sheet that slides up over the venue screen: the venue's name, a strip of
 * section tabs that follows the reading position, and every section with its items.
 */
function MenuSheet({ sections, source, venueName, onClose }) {
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const [state, setState] = useState('loading')
  const [itemsBySection, setItemsBySection] = useState(() => new Map())
  const [activeId, setActiveId] = useState(sections[0]?.venue_menu_category_id ?? null)
  const slide = useRef(new Animated.Value(0)).current
  const reduceMotion = useRef(false)
  const closing = useRef(false)
  const bodyRef = useRef(null)
  const tabsRef = useRef(null)
  const sectionTops = useRef({})
  const tabLefts = useRef({})
  // While a tapped tab's section scrolls into place, the tabs passed on the way are not lit.
  const tabLock = useRef(0)

  const load = useCallback(() => {
    let current = true
    setState('loading')
    fetchWholeMenu(sections)
      .then((bySection) => {
        if (!current) return
        setItemsBySection(bySection)
        setState('ready')
      })
      .catch(() => {
        if (current) setState('error')
      })
    return () => {
      current = false
    }
  }, [sections])

  useEffect(() => load(), [load])

  useEffect(() => {
    let current = true
    const open = () => {
      if (!current) return
      Animated.timing(slide, {
        toValue: 1,
        duration: reduceMotion.current ? 0 : durations.sheetIn,
        easing: easings.sheet,
        useNativeDriver: true,
      }).start()
    }
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        reduceMotion.current = !!on
      })
      .catch(() => {})
      .finally(open)
    return () => {
      current = false
    }
  }, [slide])

  const close = useCallback(() => {
    if (closing.current) return
    closing.current = true
    Animated.timing(slide, {
      toValue: 0,
      duration: reduceMotion.current ? 0 : durations.sheetOut,
      easing: easings.in,
      useNativeDriver: true,
    }).start(() => onClose())
  }, [slide, onClose])

  const showTab = (id) => {
    const left = tabLefts.current[id]
    if (left != null) tabsRef.current?.scrollTo({ x: Math.max(0, left - spacing.xl), animated: true })
  }

  const goToSection = (id) => {
    const top = sectionTops.current[id]
    if (top == null) return
    tabLock.current = Date.now() + 600
    setActiveId(id)
    showTab(id)
    bodyRef.current?.scrollTo({ y: Math.max(0, top - spacing.sm), animated: !reduceMotion.current })
  }

  const onBodyScroll = (event) => {
    if (Date.now() < tabLock.current) return
    const y = event.nativeEvent.contentOffset.y + spacing.lg
    let current = sections[0]?.venue_menu_category_id ?? null
    for (const section of sections) {
      const top = sectionTops.current[section.venue_menu_category_id]
      if (top != null && top <= y) current = section.venue_menu_category_id
    }
    if (current !== activeId) {
      setActiveId(current)
      showTab(current)
    }
  }

  const sourceUrl = source?.source_url ? cleanUrl(source.source_url) : null
  const readOn = formatMenuReadDate(source?.read_at)
  const sheetHeight = Math.round(windowHeight * 0.92)
  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [sheetHeight, 0] })

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <View style={styles.overlay}>
        <Animated.View style={[styles.backdrop, { opacity: slide }]}>
          <Pressable
            style={styles.backdropPress}
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel="Close the menu"
          />
        </Animated.View>
        <Animated.View
          style={[styles.sheet, { height: sheetHeight, transform: [{ translateY }] }]}
          accessibilityViewIsModal
        >
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.eyebrow}>Menu</Text>
              {venueName ? (
                <Text style={styles.title} numberOfLines={2} accessibilityRole="header">
                  {venueName}
                </Text>
              ) : null}
              <Text style={styles.subtitle}>{menuSummaryText(sections)}</Text>
            </View>
            <PressableScale
              onPress={close}
              style={styles.closeBtn}
              scaleTo={pressScale.icon}
              dimTo={0.6}
              accessibilityRole="button"
              accessibilityLabel="Close the menu"
            >
              <X size={20} color={colors.textPrimary} strokeWidth={1.75} />
            </PressableScale>
          </View>

          {sections.length > 1 ? (
            <View style={styles.tabsWrap}>
              <ScrollView
                ref={tabsRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.tabs}
                keyboardShouldPersistTaps="handled"
              >
                {sections.map((section) => {
                  const id = section.venue_menu_category_id
                  const active = id === activeId
                  return (
                    <PressableScale
                      key={String(id)}
                      style={[styles.tab, active ? styles.tabActive : styles.tabIdle]}
                      dimTo={active ? 1 : 0.7}
                      haptic="selection"
                      hitSlop={TAB_HIT_SLOP}
                      onPress={() => goToSection(id)}
                      onLayout={(e) => {
                        tabLefts.current[id] = e.nativeEvent.layout.x
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      accessibilityLabel={`${section.category_name}, ${section.itemCount} ${section.itemCount === 1 ? 'item' : 'items'}`}
                    >
                      <Text style={[styles.tabText, active ? styles.tabTextActive : styles.tabTextIdle]} numberOfLines={1}>
                        {section.category_name}
                      </Text>
                    </PressableScale>
                  )
                })}
              </ScrollView>
            </View>
          ) : null}

          {state === 'loading' ? <LoadingState /> : null}
          {state === 'error' ? (
            <View style={styles.center}>
              <Text style={styles.note}>The menu could not be loaded.</Text>
              <PressableScale style={styles.retryBtn} haptic="tap" onPress={load} accessibilityRole="button">
                <Text style={styles.retryText}>Try again</Text>
              </PressableScale>
            </View>
          ) : null}
          {state === 'ready' ? (
            <ScrollView
              ref={bodyRef}
              style={styles.body}
              contentContainerStyle={{ paddingBottom: insets.bottom + spacing['2xl'] }}
              onScroll={onBodyScroll}
              scrollEventThrottle={32}
              showsVerticalScrollIndicator={false}
            >
              {sections.map((section) => {
                const id = section.venue_menu_category_id
                const items = itemsBySection.get(String(id)) || []
                const specials = section.kind === 'specials'
                return (
                  <View
                    key={String(id)}
                    style={[styles.section, specials && styles.sectionSpecials]}
                    onLayout={(e) => {
                      sectionTops.current[id] = e.nativeEvent.layout.y
                    }}
                  >
                    <View style={styles.sectionHead}>
                      <Text style={styles.sectionName} accessibilityRole="header">
                        {section.category_name}
                      </Text>
                      <Text style={styles.sectionCount}>{items.length}</Text>
                    </View>
                    <View style={styles.sectionRule} />
                    {items.map((item, index) => (
                      <MenuItem key={String(item.venue_menu_item_id)} item={item} last={index === items.length - 1} />
                    ))}
                  </View>
                )
              })}
              {source ? (
                <Text style={styles.credit}>
                  From the venue&apos;s website{readOn ? `, read ${readOn}` : ''}. Items and prices may have changed.
                  {sourceUrl ? (
                    <Text style={styles.creditLink} onPress={() => Linking.openURL(sourceUrl)} accessibilityRole="link">
                      {' '}
                      See it on their site
                    </Text>
                  ) : null}
                </Text>
              ) : null}
            </ScrollView>
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  )
}

/**
 * The menu row of the venue screen: how much is on the menu, a line of its sections, and the
 * button that opens the menu sheet. The items are fetched when the sheet opens.
 */
export default function VenueMenu({ sections, source, venueName }) {
  const [open, setOpen] = useState(false)
  if (!sections?.length) return null
  const teaser = menuSectionsTeaser(sections)

  return (
    <>
      <Text style={styles.summary}>{menuSummaryText(sections)}</Text>
      {teaser ? (
        <Text style={styles.teaser} numberOfLines={1}>
          {teaser}
        </Text>
      ) : null}
      <PressableScale
        style={styles.viewBtn}
        dimTo={1}
        haptic="tap"
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="View the menu"
      >
        <BookOpen size={16} color={colors.textOnDark} strokeWidth={2} />
        <Text style={styles.viewBtnText}>VIEW MENU</Text>
      </PressableScale>
      {open ? <MenuSheet sections={sections} source={source} venueName={venueName} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

/** A section tab is 36 points tall; this brings its touch area up to 44. */
const TAB_HIT_SLOP = { top: 4, bottom: 4 }

const styles = StyleSheet.create({
  // The row on the venue screen
  summary: {
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
    lineHeight: 24,
  },
  teaser: {
    marginTop: 2,
    fontSize: 13,
    fontFamily: fontFamilies.frauncesItalic,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  viewBtn: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 46,
    backgroundColor: colors.browseAccent,
  },
  viewBtnText: {
    fontSize: 12,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    color: colors.textOnDark,
  },

  // The sheet
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
  backdropPress: { flex: 1 },
  sheet: { width: '100%', backgroundColor: colors.backgroundCanvas },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.base,
    borderTopWidth: 3,
    borderTopColor: colors.browseAccent,
  },
  headerText: { flex: 1, paddingRight: spacing.md },
  eyebrow: {
    fontSize: 10,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
    color: colors.browseAccent,
    marginBottom: 6,
  },
  title: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes['2xl'],
    lineHeight: 30,
    color: colors.textPrimary,
  },
  subtitle: {
    marginTop: 4,
    fontFamily: fontFamilies.frauncesItalic,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  // A 44 pt target; pulled up and out so the cross itself stays where the header's edge is.
  closeBtn: { width: 44, height: 44, marginTop: -spacing.sm, marginRight: -spacing.md, alignItems: 'center', justifyContent: 'center' },

  tabsWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
    backgroundColor: colors.backgroundElevated,
  },
  tabs: { paddingHorizontal: spacing.xl, paddingVertical: spacing.md, gap: spacing.sm },
  tab: { height: 36, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, maxWidth: 220 },
  tabActive: { backgroundColor: colors.backgroundDark, borderColor: colors.backgroundDark },
  tabIdle: { backgroundColor: colors.backgroundElevated, borderColor: colors.borderInput },
  tabText: { fontSize: fontSizes.meta, fontFamily: fontFamilies.interBold, letterSpacing: 1.1, textTransform: 'uppercase' },
  tabTextActive: { color: colors.textOnTabActive },
  tabTextIdle: { color: colors.textSecondary },

  body: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  note: { fontSize: fontSizes.sm, fontFamily: fontFamilies.inter, color: colors.textSecondary, lineHeight: 20, textAlign: 'center' },
  retryBtn: { minHeight: 44, paddingHorizontal: spacing.lg, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.backgroundDark },
  retryText: { fontSize: 12, fontFamily: fontFamilies.interBold, letterSpacing: 1.2, textTransform: 'uppercase', color: colors.textPrimary },

  section: { paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.sm },
  // Deals and happy hours stand apart from the standing menu.
  sectionSpecials: { backgroundColor: 'rgba(157, 23, 77, 0.05)' },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
  sectionName: { flex: 1, fontFamily: fontFamilies.frauncesSemiBold, fontSize: fontSizes.xl, lineHeight: 26, color: colors.textPrimary },
  sectionCount: { fontSize: fontSizes.xs, fontFamily: fontFamilies.inter, color: colors.textTag, fontVariant: ['tabular-nums'] },
  sectionRule: { width: 28, height: 2, backgroundColor: colors.browseAccent, marginTop: spacing.sm, marginBottom: spacing.xs },

  item: { paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderInput },
  itemLast: { borderBottomWidth: 0 },
  itemLine: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.base },
  itemName: { flex: 1, fontSize: 15, fontFamily: fontFamilies.interSemiBold, color: colors.textPrimary, lineHeight: 21 },
  itemPrice: { fontSize: 15, fontFamily: fontFamilies.interSemiBold, color: colors.browseAccent, lineHeight: 21, fontVariant: ['tabular-nums'] },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    backgroundColor: colors.backgroundElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
  },
  optionName: { fontSize: fontSizes.xs, fontFamily: fontFamilies.inter, color: colors.textSecondary, lineHeight: 17 },
  optionPrice: { fontSize: fontSizes.xs, fontFamily: fontFamilies.interSemiBold, color: colors.textPrimary, lineHeight: 17, fontVariant: ['tabular-nums'] },
  itemDesc: { marginTop: 4, fontSize: 13, fontFamily: fontFamilies.inter, color: colors.textSecondary, lineHeight: 19 },

  credit: {
    marginTop: spacing.xl,
    marginHorizontal: spacing.xl,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderInput,
    fontSize: 12,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  creditLink: { color: colors.browseAccent, textDecorationLine: 'underline' },
})
