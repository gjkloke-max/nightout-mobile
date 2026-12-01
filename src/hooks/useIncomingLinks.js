import { useEffect, useRef } from 'react'
import { Linking } from 'react-native'
import { navigationRef } from '../navigation/navigationRef'
import { parseIncomingLink, savePendingLink, takePendingLink } from '../services/incomingLinks'

const NAV_RETRY_MS = 200
const NAV_GIVE_UP_MS = 8000

/** Open a screen once the signed-in screens exist (they mount in the render that makes the app ready). */
function openWhenRoutesExist(target) {
  const started = Date.now()
  let timer = null
  const attempt = () => {
    const routeNames = navigationRef.isReady() ? navigationRef.getRootState()?.routeNames : null
    if (!routeNames?.includes(target.route)) {
      if (Date.now() - started < NAV_GIVE_UP_MS) timer = setTimeout(attempt, NAV_RETRY_MS)
      return
    }
    navigationRef.navigate(target.route, target.params)
  }
  attempt()
  return () => {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Opens the right screen for a link that opened the app (a shared list, top list or venue, or a friend's invitation), now or after sign-in.
 *
 * A link can arrive while the app is running, or be what launched it; and the person may be signed
 * out, half way through onboarding, or brand new. When the signed-in screens are not there yet the
 * link is kept (incomingLinks.js) and opened as soon as they are.
 *
 * @param {{ userId: string | null | undefined, mainAppReady: boolean }} args
 *   mainAppReady: the signed-in, onboarded screens are mounted, so their routes exist.
 */
export function useIncomingLinks({ userId, mainAppReady }) {
  const ready = Boolean(userId && mainAppReady)
  const readyRef = useRef(ready)
  readyRef.current = ready
  const cancelOpen = useRef(null)

  // Links as they arrive.
  useEffect(() => {
    let alive = true
    const onUrl = (url) => {
      const target = parseIncomingLink(url)
      if (!target) return
      if (readyRef.current) {
        cancelOpen.current?.()
        cancelOpen.current = openWhenRoutesExist(target)
      } else {
        savePendingLink(url)
      }
    }
    Linking.getInitialURL()
      .then((url) => {
        if (alive && url) onUrl(url)
      })
      .catch(() => {})
    const sub = Linking.addEventListener('url', (event) => onUrl(event?.url))
    return () => {
      alive = false
      sub.remove()
      cancelOpen.current?.()
    }
  }, [])

  // A link that was waiting for sign-in.
  useEffect(() => {
    if (!ready) return
    let cancelled = false
    takePendingLink().then((url) => {
      if (cancelled || !url) return
      const target = parseIncomingLink(url)
      if (!target) return
      cancelOpen.current?.()
      cancelOpen.current = openWhenRoutesExist(target)
    })
    return () => {
      cancelled = true
    }
  }, [ready])
}
