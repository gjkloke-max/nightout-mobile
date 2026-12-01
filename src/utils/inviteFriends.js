/**
 * Inviting friends: the link and the words that go in the message.
 *
 * The link is the inviter's own profile on the web (https://appbrio.com/profile/<their id>). For a
 * friend who has the app it opens that profile in the app, where they can follow; a friend who does
 * not is taken to the App Store or Google Play by the same address, and through sign-up first if
 * they need an account (services/incomingLinks.js, hooks/useIncomingLinks.js). So one message works
 * for "join" and for "connect".
 */
import { Share } from 'react-native'
import { config } from '../lib/config'

/** The address of someone's profile, as it is shared. */
export function getProfileWebUrl(userId) {
  const base = String(config.webAppUrl || '').replace(/\/+$/, '') || 'https://appbrio.com'
  return `${base}/profile/${encodeURIComponent(String(userId ?? ''))}`
}

export const INVITE_MESSAGE = 'Join me on Brio. It’s where I keep the places I love, and I want to see yours.'

/**
 * Open the share sheet (Messages, WhatsApp, mail…) with an invitation from this person.
 * @param {{ userId: string }} p
 * @returns {Promise<boolean>} false when there was nobody to invite from
 */
export async function inviteFriends({ userId }) {
  if (!userId) return false
  try {
    await Share.share({ message: `${INVITE_MESSAGE}\n\n${getProfileWebUrl(userId)}`, title: 'Join me on Brio' })
  } catch {
    /* dismissed, or sharing failed */
  }
  return true
}
