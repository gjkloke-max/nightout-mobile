/**
 * Links that open the app: which screen a link is for, and holding a link until that screen can open.
 *
 * A shared list, top list or venue, or an invitation from a friend, arrives as a web address
 * (https://appbrio.com/lists/42, /top-lists/7, /venue/1234, /profile/<user id>). On a phone with the app installed the system hands that address to
 * the app instead of the browser. The person tapping it may not be signed in, or may not have an
 * account at all, so the link is kept until they are in: through sign-up, the onboarding steps,
 * and even a restart of the app in between.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { config } from '../lib/config'

const PENDING_KEY = 'incomingLink.pending'
/** A link nobody followed up on within a week is dropped rather than opened out of the blue. */
const PENDING_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const DEFAULT_WEB_HOST = 'appbrio.com'

function webHost() {
  const m = /^https?:\/\/([^/?#]+)/i.exec(String(config.webAppUrl || ''))
  return (m ? m[1] : DEFAULT_WEB_HOST).toLowerCase().replace(/^www\./, '')
}

/**
 * The path of a link that is ours: "/lists/42" for https://appbrio.com/lists/42 and for
 * nightout://lists/42. Null for anything else.
 */
function ownPath(url) {
  const text = String(url || '').trim()
  const web = /^https?:\/\/([^/?#]+)(\/[^?#]*)?/i.exec(text)
  if (web) {
    const host = web[1].toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '')
    return host === webHost() ? web[2] || '/' : null
  }
  const scheme = String(config.appScheme || 'nightout').replace(/:\/*$/, '')
  const app = new RegExp(`^${scheme}:\\/\\/([^?#]*)`, 'i').exec(text)
  return app ? `/${app[1].replace(/^\/+/, '')}` : null
}

/**
 * The screen a link is for.
 * @param {string|null|undefined} url
 * @returns {{ route: string, params: object } | null}  null when the link is not one the app opens
 */
export function parseIncomingLink(url) {
  const path = ownPath(url)
  if (!path) return null
  const list = /^\/lists\/(\d+)\/?$/.exec(path)
  if (list) return { route: 'ListDetail', params: { listId: Number(list[1]) } }
  const topList = /^\/top-lists\/(\d+)\/?$/.exec(path)
  if (topList) return { route: 'TopListDetail', params: { topListId: Number(topList[1]) } }
  const venue = /^\/venue\/(\d+)\/?$/.exec(path)
  if (venue) return { route: 'VenueProfile', params: { venueId: Number(venue[1]) } }
  // An invitation: the inviter's profile. (Their own link takes them to their own Profile tab;
  // FriendProfileScreen does that.)
  const person = /^\/profile\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i.exec(path)
  if (person) return { route: 'FriendProfile', params: { userId: person[1].toLowerCase() } }
  return null
}

/**
 * The waiting link, held in memory as well as on disk: saving to disk takes a moment, and the app
 * can become ready within that moment.
 */
let inMemory = null
const listeners = new Set()

/** Be told when a link starts waiting (the welcome screen is already showing when one arrives). */
export function onPendingLink(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Keep a link for after sign-in. */
export async function savePendingLink(url) {
  inMemory = { url, at: Date.now() }
  for (const listener of listeners) listener(url)
  try {
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify({ url, at: Date.now() }))
  } catch {
    /* the link is simply not reopened */
  }
}

async function readPending() {
  if (inMemory && Date.now() - inMemory.at <= PENDING_MAX_AGE_MS) return inMemory.url
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY)
    const saved = raw ? JSON.parse(raw) : null
    if (!saved?.url || Date.now() - Number(saved.at || 0) > PENDING_MAX_AGE_MS) return null
    return saved.url
  } catch {
    return null
  }
}

/** Is a link waiting? (The welcome screen says so, so signing up has an obvious reason.) */
export async function peekPendingLink() {
  return readPending()
}

/** The waiting link, removed so it opens once. */
export async function takePendingLink() {
  const url = await readPending()
  inMemory = null
  try {
    await AsyncStorage.removeItem(PENDING_KEY)
  } catch {
    /* ignore */
  }
  return url
}
