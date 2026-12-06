import { useEffect, useState } from 'react'
import { View, Text, Pressable, StyleSheet, Linking } from 'react-native'
import { ChevronDown, ChevronUp } from 'lucide-react-native'
import { colors, fontSizes, fontFamilies, spacing } from '../../theme'
import { fetchVenueMenuItems, fetchVenueMenuOutline } from '../../services/venueMenu'
import { cleanUrl } from '../../utils/venueProfileUtils'
import {
  formatMenuReadDate,
  groupMenuItems,
  menuItemOptions,
  menuItemPrice,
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

function MenuSection({ section, items, state, open, onToggle, first }) {
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <View style={[styles.section, first && styles.sectionFirst]}>
      <Pressable
        style={styles.sectionHead}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${section.category_name}, ${section.itemCount} ${section.itemCount === 1 ? 'item' : 'items'}`}
      >
        <Text style={styles.sectionName}>{section.category_name}</Text>
        <Text style={styles.sectionCount}>{section.itemCount}</Text>
        <Chevron size={16} color={colors.textTag} strokeWidth={2} />
      </Pressable>
      {open ? (
        <View style={styles.items}>
          {state === 'loading' ? <Text style={styles.note}>Loading…</Text> : null}
          {state === 'error' ? (
            <Text style={styles.note}>This section could not be loaded. Close and open it to try again.</Text>
          ) : null}
          {(items || []).map((item) => {
            const price = menuItemPrice(item)
            const options = menuItemOptions(item)
            return (
              <View key={String(item.venue_menu_item_id)}>
                <View style={styles.itemLine}>
                  <Text style={styles.itemName}>{item.item_name}</Text>
                  {price ? <Text style={styles.itemPrice}>{price}</Text> : null}
                </View>
                {options.length ? (
                  <Text style={styles.itemOptions}>
                    {options.map((o) => (o.name ? `${o.name} ${o.price}` : o.price)).join(' · ')}
                  </Text>
                ) : null}
                {item.description ? <Text style={styles.itemDesc}>{item.description}</Text> : null}
              </View>
            )
          })}
        </View>
      ) : null}
    </View>
  )
}

/**
 * The menu row of the venue screen: a one-line summary, and behind the round button the sections,
 * each opening to its items. A section's items are fetched the first time it is opened.
 */
export default function VenueMenu({ sections, source }) {
  const [open, setOpen] = useState(false)
  const [openIds, setOpenIds] = useState(() => new Set())
  const [itemsBySection, setItemsBySection] = useState({})
  const [stateBySection, setStateBySection] = useState({})

  const loadSection = (id) => {
    if (itemsBySection[id] || stateBySection[id] === 'loading') return
    setStateBySection((prev) => ({ ...prev, [id]: 'loading' }))
    fetchVenueMenuItems([id])
      .then((rows) => {
        setItemsBySection((prev) => ({ ...prev, [id]: groupMenuItems(rows).get(String(id)) || [] }))
        setStateBySection((prev) => ({ ...prev, [id]: 'ready' }))
      })
      .catch(() => setStateBySection((prev) => ({ ...prev, [id]: 'error' })))
  }

  const toggleSection = (id) => {
    const opening = !openIds.has(id)
    setOpenIds((prev) => {
      const next = new Set(prev)
      if (opening) next.add(id)
      else next.delete(id)
      return next
    })
    if (opening) loadSection(id)
  }

  const toggleMenu = () => {
    const opening = !open
    setOpen(opening)
    // Open the first section along with the menu, so that one tap shows something to read.
    const first = sections[0]?.venue_menu_category_id
    if (opening && openIds.size === 0 && first != null) toggleSection(first)
  }

  if (!sections?.length) return null
  const sourceUrl = source?.source_url ? cleanUrl(source.source_url) : null
  const readOn = formatMenuReadDate(source?.read_at)
  const Chevron = open ? ChevronUp : ChevronDown

  return (
    <>
      <Pressable
        style={styles.row}
        onPress={toggleMenu}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={open ? 'Hide the menu' : 'Show the menu'}
      >
        <Text style={styles.summary}>{menuSummaryText(sections)}</Text>
        <View style={styles.roundBtn}>
          <Chevron size={18} color={colors.textSecondary} strokeWidth={2} />
        </View>
      </Pressable>
      {open ? (
        <View style={styles.menu}>
          {sections.map((section, index) => {
            const id = section.venue_menu_category_id
            return (
              <MenuSection
                key={String(id)}
                section={section}
                items={itemsBySection[id]}
                state={stateBySection[id]}
                open={openIds.has(id)}
                onToggle={() => toggleSection(id)}
                first={index === 0}
              />
            )
          })}
          {source ? (
            <View style={styles.creditWrap}>
              <Text style={styles.credit}>
                From the venue&apos;s website{readOn ? `, read ${readOn}` : ''}. Items and prices may have changed.
                {sourceUrl ? (
                  <Text style={styles.creditLink} onPress={() => Linking.openURL(sourceUrl)} accessibilityRole="link">
                    {' '}
                    See it on their site
                  </Text>
                ) : null}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
  summary: {
    flex: 1,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
    lineHeight: 24,
  },
  roundBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.backgroundElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menu: { marginTop: spacing.md },
  section: { borderTopWidth: 1, borderTopColor: colors.borderLight },
  sectionFirst: { borderTopWidth: 0 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingVertical: 10 },
  sectionName: {
    flex: 1,
    fontSize: 15,
    fontFamily: fontFamilies.interSemiBold,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  sectionCount: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  items: { gap: 12, paddingTop: 2, paddingBottom: 14 },
  itemLine: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.base },
  itemName: {
    flex: 1,
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  itemPrice: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  itemOptions: {
    marginTop: 2,
    fontSize: 13,
    fontFamily: fontFamilies.inter,
    color: colors.textPrimary,
    lineHeight: 19,
    fontVariant: ['tabular-nums'],
  },
  itemDesc: { marginTop: 2, fontSize: 13, fontFamily: fontFamilies.inter, color: colors.textSecondary, lineHeight: 19 },
  note: { fontSize: 13, fontFamily: fontFamilies.inter, color: colors.textSecondary, lineHeight: 19 },
  creditWrap: { marginTop: 4, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.borderLight },
  credit: {
    fontSize: 12,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  creditLink: { color: colors.browseAccent, textDecorationLine: 'underline' },
})
