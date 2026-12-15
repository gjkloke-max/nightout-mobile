/**
 * For You opens once a person has chosen enough preferences to build a list from.
 *
 * One list is made per preference, so a single choice gives a thin, one-note page. Five is where it
 * starts to feel personal. The web app has the same rule (src/utils/forYouUnlock.js there).
 */
export const FOR_YOU_MIN_PREFERENCES = 5

/** How many preferences are saved, from the grouped names that search and For You use. */
export function countSavedPreferences(organized) {
  if (!organized || typeof organized !== 'object') return 0
  const names = new Set()
  for (const key of ['foodStyles', 'ambience', 'allergies', 'dislikes']) {
    for (const name of Array.isArray(organized[key]) ? organized[key] : []) {
      if (typeof name === 'string' && name.trim()) names.add(name.trim().toLowerCase())
    }
  }
  return names.size
}

/** @param {number} count how many preferences are chosen */
export function forYouUnlock(count) {
  const chosen = Math.max(0, Number(count) || 0)
  const remaining = Math.max(0, FOR_YOU_MIN_PREFERENCES - chosen)
  return { chosen, remaining, unlocked: remaining === 0, needed: FOR_YOU_MIN_PREFERENCES }
}

/** One line saying where the person stands, for under the meter. */
export function forYouUnlockLine(count) {
  const { chosen, remaining, unlocked, needed } = forYouUnlock(count)
  if (unlocked) return 'For You is unlocked'
  if (chosen === 0) return `Pick ${needed} or more to unlock For You`
  return `${chosen} of ${needed} · ${remaining} more to unlock For You`
}
