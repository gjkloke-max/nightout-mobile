/**
 * Sharing a list: the link and the words that go in the message.
 *
 * The link is the list's web address (https://appbrio.com/lists/42). On a phone with the app it
 * opens the list in the app (the app is registered for those addresses: app.config.js
 * associatedDomains / intentFilters, and the site's .well-known files); the person is taken through
 * sign-up first if they need an account (hooks/useIncomingLinks.js). Without the app the same
 * address is a web page that sends them to the App Store or Google Play.
 */
import { Alert, Share } from 'react-native'
import { config } from '../lib/config'
import { setListVisibility } from './venueLists'

/** The address that is shared for a list. */
export function getListWebUrl(listId) {
  const base = String(config.webAppUrl || '').replace(/\/+$/, '') || 'https://appbrio.com'
  return `${base}/lists/${encodeURIComponent(String(listId ?? ''))}`
}

/** The address that is shared for one of Brio's own top lists. */
export function getTopListWebUrl(topListId) {
  const base = String(config.webAppUrl || '').replace(/\/+$/, '') || 'https://appbrio.com'
  return `${base}/top-lists/${encodeURIComponent(String(topListId ?? ''))}`
}

/** Open the share sheet for a top list. Top lists are public, so there is nothing to ask first. */
export async function shareTopList({ topListId, title }) {
  if (topListId == null || topListId === '') return
  const name = String(title || '').trim()
  const message = `${buildListShareMessage({ listName: name, isOwn: false })}\n\n${getTopListWebUrl(topListId)}`
  try {
    await Share.share({ message, title: name || 'Top List' })
  } catch {
    /* dismissed, or sharing failed */
  }
}

/** @param {{ listName?: string, isOwn?: boolean }} p */
export function buildListShareMessage({ listName, isOwn }) {
  const name = String(listName || '').trim()
  const whose = isOwn ? 'my list' : 'this list'
  return name ? `Check out ${whose} on Brio: ${name}` : `Check out ${whose} on Brio`
}

function ask(title, message, buttons) {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      buttons.map((b) => ({ text: b.text, style: b.style, onPress: () => resolve(b.value) })),
      { cancelable: true, onDismiss: () => resolve(null) },
    )
  })
}

/**
 * Open the share sheet for a list.
 *
 * A link to a list only its owner can see is a dead end for the person receiving it, so the owner
 * is asked first: a private list can be made public, and a followers-only one is flagged.
 *
 * @param {{ listId: number|string, listName?: string, isOwn?: boolean, visibility?: string }} p
 * @returns {Promise<{ shared: boolean, visibility?: string }>}  `visibility` when it was changed
 */
export async function shareList({ listId, listName, isOwn = false, visibility }) {
  if (listId == null || listId === '') return { shared: false }
  let changedTo
  if (isOwn && visibility === 'private') {
    const choice = await ask('This list is private', 'Only you can see it, so the link would not open for anyone else. Make it public and share it?', [
      { text: 'Cancel', style: 'cancel', value: null },
      { text: 'Make public and share', value: 'public' },
    ])
    if (choice !== 'public') return { shared: false }
    const { error } = await setListVisibility(listId, 'public')
    if (error) {
      Alert.alert('Could not change the list', error.message || 'Please try again.')
      return { shared: false }
    }
    changedTo = 'public'
  } else if (isOwn && visibility === 'followers') {
    const choice = await ask('Only your followers can open this list', 'Someone who does not follow you will be told the list is private.', [
      { text: 'Cancel', style: 'cancel', value: null },
      { text: 'Make public and share', value: 'public' },
      { text: 'Share anyway', value: 'share' },
    ])
    if (!choice) return { shared: false }
    if (choice === 'public') {
      const { error } = await setListVisibility(listId, 'public')
      if (error) {
        Alert.alert('Could not change the list', error.message || 'Please try again.')
        return { shared: false }
      }
      changedTo = 'public'
    }
  }

  const message = `${buildListShareMessage({ listName, isOwn })}\n\n${getListWebUrl(listId)}`
  try {
    await Share.share({ message, title: String(listName || '').trim() || 'List' })
  } catch {
    /* dismissed, or sharing failed */
  }
  return { shared: true, ...(changedTo ? { visibility: changedTo } : {}) }
}
