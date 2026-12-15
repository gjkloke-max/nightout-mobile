/**
 * Whether a person has been shown the tour of the app.
 *
 * Kept on the phone, per account. It is set to "pending" at the moment onboarding is finished, so
 * the tour is offered to someone who has just signed up and to nobody else: an existing account
 * signing in on a new phone has no entry and is not shown it. Once the tour is finished or skipped
 * it is not offered again (it can be replayed from Settings).
 */
import AsyncStorage from '@react-native-async-storage/async-storage'

export const TOUR_STATE = { PENDING: 'pending', DONE: 'done', SKIPPED: 'skipped' }

const key = (userId) => `brio.tour:${userId}`

export async function readTourState(userId) {
  if (!userId) return null
  try {
    return await AsyncStorage.getItem(key(userId))
  } catch {
    return null
  }
}

export async function writeTourState(userId, state) {
  if (!userId) return
  try {
    await AsyncStorage.setItem(key(userId), state)
  } catch {
    // Not being able to remember it costs, at worst, the tour being offered once more.
  }
}

/** Called as onboarding finishes: the tour starts when the app opens. */
export const markTourPending = (userId) => writeTourState(userId, TOUR_STATE.PENDING)
