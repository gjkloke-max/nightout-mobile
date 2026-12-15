import { supabase, getSignedInUser } from '../lib/supabase'
import { VENUE_MICRO_NEIGHBORHOOD_SELECT } from './venueNeighborhood'
import { withCardTags } from './venueCardTags'

export const SUGGESTED_LIST_NAMES = [
  'Cozy Cafes',
  'Best Cocktails',
  'Date Night',
  "Great Food, Don't Care About Vibe",
  'Best Patios',
  'Birthday Dinner Ideas',
  'Best Brunch Spots',
  'Casual Weeknight Spots',
  'Worth the Hype',
  'Hidden Gems',
]

export async function createList(listName, options = {}) {
  if (!supabase) return { data: null, error: { message: 'Not configured' } }
  const user = await getSignedInUser()
  if (!user) return { data: null, error: { message: 'User not authenticated' } }
  const name = (listName || '').trim()
  if (!name) return { data: null, error: { message: 'List name is required' } }
  const raw = options.list_visibility
  const list_visibility =
    raw === 'public' ? 'public' : raw === 'followers' ? 'followers' : 'private'
  const { data, error } = await supabase
    .from('venue_list')
    .insert({ user_id: user.id, list_name: name, list_visibility })
    .select()
    .single()
  return { data, error }
}

export async function getUserLists() {
  if (!supabase) return { data: [], error: null }
  const user = await getSignedInUser()
  if (!user) return { data: null, error: { message: 'User not authenticated' } }
  const { data: lists, error: le } = await supabase
    .from('venue_list')
    .select('list_id, list_name, cover_image_url, created_at, updated_at')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false })
  if (le) return { data: null, error: le }
  if (!lists?.length) return { data: [], error: null }
  const listIds = lists.map((l) => l.list_id)
  const { data: items } = await supabase
    .from('venue_list_item')
    .select('list_id, venue_id')
    .in('list_id', listIds)
  const countByList = {}
  const venueIdsByList = {}
  ;(items || []).forEach((item) => {
    countByList[item.list_id] = (countByList[item.list_id] || 0) + 1
    if (!venueIdsByList[item.list_id]) venueIdsByList[item.list_id] = []
    venueIdsByList[item.list_id].push(item.venue_id)
  })
  const venueIds = [...new Set((items || []).map((i) => i.venue_id))]
  const { data: venues } = await supabase
    .from('venue')
    .select('venue_id, name, primary_photo_url')
    .in('venue_id', venueIds)
  const venueMap = new Map((venues || []).map((v) => [v.venue_id, v]))
  const listsWithMeta = lists.map((list) => ({
    ...list,
    item_count: countByList[list.list_id] || 0,
    preview_venues: (venueIdsByList[list.list_id] || [])
      .slice(0, 4)
      .map((vid) => venueMap.get(vid))
      .filter(Boolean),
  }))
  return { data: listsWithMeta, error: null }
}

/** @see NightOut web venueLists — public + followers lists; RLS matches profile/reviews audience. */
export async function getPublicListsForUser(profileUserId) {
  if (!profileUserId || !supabase) return { data: [], error: null }
  const { data: lists, error: listsError } = await supabase
    .from('venue_list')
    .select('list_id, list_name, cover_image_url, created_at, updated_at, list_visibility')
    .eq('user_id', profileUserId)
    .in('list_visibility', ['public', 'followers'])
    .order('updated_at', { ascending: false })
  if (listsError) return { data: null, error: listsError }
  if (!lists?.length) return { data: [], error: null }
  const listIds = lists.map((l) => l.list_id)
  const { data: items, error: itemsError } = await supabase
    .from('venue_list_item')
    .select('list_id, venue_id')
    .in('list_id', listIds)
  if (itemsError) return { data: null, error: itemsError }
  const countByList = {}
  const venueIdsByList = {}
  ;(items || []).forEach((item) => {
    countByList[item.list_id] = (countByList[item.list_id] || 0) + 1
    if (!venueIdsByList[item.list_id]) venueIdsByList[item.list_id] = []
    venueIdsByList[item.list_id].push(item.venue_id)
  })
  const venueIds = [...new Set((items || []).map((i) => i.venue_id))]
  const { data: venues } = await supabase
    .from('venue')
    .select('venue_id, name, primary_photo_url')
    .in('venue_id', venueIds)
  const venueMap = new Map((venues || []).map((v) => [v.venue_id, v]))
  const listsWithMeta = lists.map((list) => ({
    ...list,
    item_count: countByList[list.list_id] || 0,
    preview_venues: (venueIdsByList[list.list_id] || [])
      .slice(0, 4)
      .map((vid) => venueMap.get(vid))
      .filter(Boolean),
  }))
  return { data: listsWithMeta, error: null }
}

export async function getListWithItems(listId) {
  if (!supabase) return { data: null, error: { message: 'Not configured' } }
  const user = await getSignedInUser()
  if (!user) return { data: null, error: { message: 'User not authenticated' } }
  const { data: list, error: listError } = await supabase
    .from('venue_list')
    .select('list_id, list_name, cover_image_url, created_at, updated_at, user_id, list_visibility')
    .eq('list_id', listId)
    .maybeSingle()
  if (listError || !list) return { data: null, error: listError || { message: 'List not found' } }

  const { data: items, error: itemsError } = await supabase
    .from('venue_list_item')
    .select('list_item_id, venue_id, note, sort_order, created_at')
    .eq('list_id', listId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (itemsError) return { data: null, error: itemsError }

  const { data: creatorProfile } = await supabase
    .from('profiles')
    .select('id, first_name, last_name')
    .eq('id', list.user_id)
    .maybeSingle()

  const venueIds = (items || []).map((i) => i.venue_id).filter(Boolean)
  if (venueIds.length === 0) {
    return {
      data: { ...list, items: [], creator_profile: creatorProfile || null },
      error: null,
    }
  }

  const { data: venues, error: venuesError } = await withCardTags((cardTags) =>
    supabase
      .from('venue')
      .select(`
        venue_id,
        name,
        city,
        neighborhood_name,
        ${VENUE_MICRO_NEIGHBORHOOD_SELECT},
        primary_photo_url,
        rating10,
        compact_summary,
        review_summary,
        editorial_summary,
        cuisine_type${cardTags},
        venue_type(venue_type_name),
        state(state_code)
      `)
      .in('venue_id', venueIds),
  )

  if (venuesError) return { data: null, error: venuesError }

  const venueMap = new Map((venues || []).map((v) => [v.venue_id, v]))
  const itemsWithVenues = (items || []).map((item) => ({
    ...item,
    venue: venueMap.get(item.venue_id) || null,
  })).filter((i) => i.venue)

  return {
    data: {
      ...list,
      items: itemsWithVenues,
      creator_profile: creatorProfile || null,
    },
    error: null,
  }
}

export async function addVenueToList(listId, venueId, note = null) {
  if (!supabase) return { data: null, error: { message: 'Not configured' } }
  const user = await getSignedInUser()
  if (!user) return { data: null, error: { message: 'User not authenticated' } }
  const { data: list } = await supabase
    .from('venue_list')
    .select('list_id')
    .eq('list_id', listId)
    .eq('user_id', user.id)
    .single()
  if (!list) return { data: null, error: { message: 'List not found' } }
  const { data, error } = await supabase
    .from('venue_list_item')
    .insert({ list_id: listId, venue_id: venueId, note: (note || '').trim() || null })
    .select()
    .single()
  if (error?.code === '23505') return { data: null, error: { message: 'Venue is already in this list' } }
  return { data, error }
}

/**
 * Add many venues to one of the current user's lists (skips duplicates).
 */
export async function addVenuesToListBulk(targetListId, venueIds) {
  const ids = [...new Set((venueIds || []).map((id) => Number(id)).filter((n) => !Number.isNaN(n)))]
  if (ids.length === 0) return { data: { added: 0, skipped: 0 }, error: null }
  let added = 0
  let skipped = 0
  for (const venueId of ids) {
    const { error } = await addVenueToList(targetListId, venueId)
    if (error) {
      const dup =
        error.code === '23505' ||
        String(error.message || '').toLowerCase().includes('already')
      if (dup) skipped += 1
      else return { data: { added, skipped }, error }
    } else {
      added += 1
    }
  }
  return { data: { added, skipped }, error: null }
}

/**
 * Delete a list owned by the current user.
 */
export async function deleteList(listId) {
  if (!supabase) return { data: null, error: { message: 'Not configured' } }
  const user = await getSignedInUser()
  if (!user) return { data: null, error: { message: 'User not authenticated' } }
  const { error } = await supabase
    .from('venue_list')
    .delete()
    .eq('list_id', listId)
    .eq('user_id', user.id)
  return { data: { success: !error }, error }
}

/**
 * Change who can see a list owned by the current user.
 * @param {number|string} listId
 * @param {'private'|'followers'|'public'} visibility
 */
export async function setListVisibility(listId, visibility) {
  if (!supabase) return { data: null, error: { message: 'Not configured' } }
  if (!['private', 'followers', 'public'].includes(visibility)) return { data: null, error: { message: 'Unknown visibility' } }
  const user = await getSignedInUser()
  if (!user) return { data: null, error: { message: 'User not authenticated' } }
  const { error } = await supabase
    .from('venue_list')
    .update({ list_visibility: visibility })
    .eq('list_id', listId)
    .eq('user_id', user.id)
  return { data: { success: !error }, error }
}

export async function removeVenueFromList(listItemId) {
  if (!supabase) return { data: null, error: { message: 'Not configured' } }
  const user = await getSignedInUser()
  if (!user) return { data: null, error: { message: 'User not authenticated' } }
  const { data: item } = await supabase
    .from('venue_list_item')
    .select('list_id')
    .eq('list_item_id', listItemId)
    .single()
  if (!item) return { data: null, error: { message: 'Item not found' } }
  const { data: list } = await supabase
    .from('venue_list')
    .select('list_id')
    .eq('list_id', item.list_id)
    .eq('user_id', user.id)
    .single()
  if (!list) return { data: null, error: { message: 'List not found' } }
  const { error } = await supabase.from('venue_list_item').delete().eq('list_item_id', listItemId)
  return { data: { success: true }, error }
}

export async function getListsForAddModal() {
  if (!supabase) return { data: [], error: null }
  const user = await getSignedInUser()
  if (!user) return { data: null, error: { message: 'User not authenticated' } }
  const { data: lists, error } = await supabase
    .from('venue_list')
    .select('list_id, list_name, list_visibility')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false })
  if (error) return { data: null, error }
  if (!lists?.length) return { data: [], error: null }

  const listIds = lists.map((l) => l.list_id)
  const { data: items, error: itemsError } = await supabase
    .from('venue_list_item')
    .select('list_id')
    .in('list_id', listIds)
  if (itemsError) return { data: null, error: itemsError }

  const countByList = {}
  for (const row of items || []) {
    countByList[row.list_id] = (countByList[row.list_id] || 0) + 1
  }

  const enriched = lists.map((l) => ({
    ...l,
    item_count: countByList[l.list_id] || 0,
  }))
  return { data: enriched, error: null }
}
