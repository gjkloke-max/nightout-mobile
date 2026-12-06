import { supabase } from '../lib/supabase'

/**
 * A venue's menu, in two steps so that a venue page costs one small request and the items are
 * fetched only when someone opens the menu.
 */

/**
 * The menu's outline: its sections with how many items each has, and where the menu was read
 * from (null for a menu entered by hand). Sections are empty when the venue has no menu.
 *
 * @returns {Promise<{ sections: Array<{ venue_menu_category_id: number, category_name: string, kind: string|null, display_order: number, itemCount: number }>, source: { source_url: string, read_at: string }|null }>}
 */
export async function fetchVenueMenuOutline(venueId) {
  if (venueId == null) return { sections: [], source: null }
  const [sectionsRes, sourceRes] = await Promise.all([
    supabase
      .from('venue_menu_category')
      .select('venue_menu_category_id, category_name, kind, display_order, venue_menu_item(count)')
      .eq('venue_id', venueId)
      .order('display_order', { ascending: true }),
    supabase.from('venue_menu_source').select('source_url, read_at').eq('venue_id', venueId).maybeSingle(),
  ])
  if (sectionsRes.error) throw sectionsRes.error
  const sections = (sectionsRes.data || []).map((s) => ({
    venue_menu_category_id: s.venue_menu_category_id,
    category_name: s.category_name,
    kind: s.kind ?? null,
    display_order: s.display_order ?? 0,
    itemCount: s.venue_menu_item?.[0]?.count ?? 0,
  }))
  // The source row is a credit line; the menu still shows without it.
  return { sections, source: sourceRes.error ? null : sourceRes.data || null }
}

/** Every item of the given sections, as flat rows. */
export async function fetchVenueMenuItems(sectionIds) {
  const ids = (sectionIds || []).filter((id) => id != null)
  if (!ids.length) return []
  const { data, error } = await supabase
    .from('venue_menu_item')
    .select('venue_menu_item_id, venue_menu_category_id, item_name, description, price, price_options, display_order, is_available')
    .in('venue_menu_category_id', ids)
    .order('display_order', { ascending: true })
    .limit(1000)
  if (error) throw error
  return data || []
}
