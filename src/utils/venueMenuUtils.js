/**
 * A venue's menu on its page: ordering the sections, and how prices and the read date are written.
 * No fetching here; see services/venueMenu.js.
 */

const MENU_TIME_ZONE = 'America/Chicago'

/** "$8" for a whole amount, "$12.50" otherwise; '' when there is no usable amount. */
export function formatMenuPrice(value) {
  if (value == null || value === '') return ''
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return ''
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`
}

/**
 * An item's prices by size or version, as [{ name, price }] with the price already written.
 * Empty when the item has none.
 */
export function menuItemOptions(item) {
  const options = Array.isArray(item?.price_options) ? item.price_options : []
  return options
    .map((o) => ({ name: String(o?.name || '').trim(), price: formatMenuPrice(o?.price) }))
    .filter((o) => o.price)
}

/** The one price shown beside an item's name; '' when it has prices by size (shown beneath) or none. */
export function menuItemPrice(item) {
  return formatMenuPrice(item?.price)
}

/**
 * Sections in the order shown: specials and happy hours first, then the menu's own order.
 * Sections with nothing in them are left out.
 */
export function orderMenuSections(sections) {
  const list = (sections || []).filter((s) => (s.itemCount ?? (s.items || []).length) > 0)
  const byOrder = (a, b) => (a.display_order ?? 0) - (b.display_order ?? 0) || String(a.category_name || '').localeCompare(String(b.category_name || ''))
  return [...list.filter((s) => s.kind === 'specials').sort(byOrder), ...list.filter((s) => s.kind !== 'specials').sort(byOrder)]
}

/** "76 items in 9 sections", "1 item", "12 items". */
export function menuSummaryText(sections) {
  const list = sections || []
  const items = list.reduce((t, s) => t + (s.itemCount ?? (s.items || []).length), 0)
  const itemText = `${items} ${items === 1 ? 'item' : 'items'}`
  return list.length > 1 ? `${itemText} in ${list.length} sections` : itemText
}

/** "Dec 6, 2026" in Chicago time; '' when the date cannot be read. */
export function formatMenuReadDate(iso) {
  const date = new Date(iso)
  if (!iso || Number.isNaN(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: MENU_TIME_ZONE }).format(date)
  } catch {
    return date.toDateString()
  }
}

/** Items of each section from one flat list of item rows, in their own order, unavailable ones left out. */
export function groupMenuItems(items) {
  const bySection = new Map()
  for (const item of items || []) {
    if (item.is_available === false) continue
    const key = String(item.venue_menu_category_id)
    if (!bySection.has(key)) bySection.set(key, [])
    bySection.get(key).push(item)
  }
  for (const list of bySection.values()) {
    list.sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0) || String(a.item_name || '').localeCompare(String(b.item_name || '')))
  }
  return bySection
}

/** The first few section names on one line, "Appetizers · Wings · Pizzas"; '' for a menu of one section. */
export function menuSectionsTeaser(sections, max = 6) {
  const names = (sections || []).map((s) => String(s.category_name || '').trim()).filter(Boolean)
  return names.length > 1 ? names.slice(0, max).join(' · ') : ''
}

/**
 * Section ids in groups to fetch side by side, each group holding at most `max` items, so that a
 * very large menu does not run into the limit on rows per request. A section is never split.
 */
export function menuSectionBatches(sections, max = 800) {
  const batches = []
  let ids = []
  let count = 0
  for (const section of sections || []) {
    const n = section.itemCount ?? 0
    if (ids.length && count + n > max) {
      batches.push(ids)
      ids = []
      count = 0
    }
    ids.push(section.venue_menu_category_id)
    count += n
  }
  if (ids.length) batches.push(ids)
  return batches
}
