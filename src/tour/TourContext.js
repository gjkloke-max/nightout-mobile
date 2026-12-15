/**
 * Runs the tour of the app (tourSteps.js): which step it is on, moving between steps, and the
 * things screens hand it (what to point at, and what a button should do).
 *
 * Screens use three small hooks and nothing else:
 *   useTourTarget('name')      a ref for the view a step points at
 *   useTourStepId()            the step being shown, so a screen can get ready for it
 *   useTour()                  start / notify / set / registerAction
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { StackActions } from '@react-navigation/native'
import { useAuth } from '../contexts/AuthContext'
import { navigationRef } from '../navigation/navigationRef'
import { TOUR_STEPS } from './tourSteps'
import { TOUR_STATE, readTourState, writeTourState } from './tourStorage'

/** After the app's main screens appear, how long before the tour opens. */
const START_DELAY_MS = 700

const TourControlContext = createContext(null)
const TourStepContext = createContext(null)

const NOOP_CONTROL = {
  start: () => {},
  skip: () => {},
  next: () => {},
  primary: () => {},
  notify: () => {},
  set: () => {},
  setTarget: () => {},
  getTarget: () => null,
  registerAction: () => () => {},
}

export function TourProvider({ children }) {
  const { user, profile } = useAuth()
  const userId = user?.id || null
  const mainAppReady = !!userId && profile?.onboarding_completed === true

  const [stepIndex, setStepIndex] = useState(null)
  const stepIndexRef = useRef(null)
  stepIndexRef.current = stepIndex
  const userIdRef = useRef(userId)
  userIdRef.current = userId

  // What screens have handed over. Kept out of state: registering must not re-render anything.
  const targets = useRef(new Map())
  const actions = useRef(new Map())
  const values = useRef(new Map())

  const end = useCallback((state) => {
    if (stepIndexRef.current == null) return
    writeTourState(userIdRef.current, state)
    setStepIndex(null)
  }, [])

  const next = useCallback(() => {
    const at = stepIndexRef.current
    if (at == null) return
    if (at >= TOUR_STEPS.length - 1) end(TOUR_STATE.DONE)
    else setStepIndex(at + 1)
  }, [end])

  // What a step's own code can do (tourSteps.js).
  const app = useMemo(
    () => ({
      next,
      goToStep: (id) => {
        const at = TOUR_STEPS.findIndex((s) => s.id === id)
        if (at >= 0) setStepIndex(at)
      },
      get: (name) => values.current.get(name),
      /** Runs something a screen registered; false when no screen has. */
      run: (name) => {
        const fn = actions.current.get(name)
        if (!fn) return false
        fn()
        return true
      },
      /** Back out of anything opened on top of the tabs, then show a tab. */
      goToTab: (tab) => {
        if (!navigationRef.isReady()) return
        const root = navigationRef.getRootState()
        if (root?.index > 0) navigationRef.dispatch({ ...StackActions.popToTop(), target: root.key })
        navigationRef.navigate('MainTabs', { screen: tab })
      },
      openVenue: (venueId) => {
        if (navigationRef.isReady()) navigationRef.navigate('VenueProfile', { venueId })
      },
    }),
    [next],
  )

  const control = useMemo(
    () => ({
      start: () => setStepIndex(0),
      skip: () => end(TOUR_STATE.SKIPPED),
      next,
      /** The card's main button. */
      primary: () => {
        const step = TOUR_STEPS[stepIndexRef.current]
        if (!step) return
        if (step.primaryAction) step.primaryAction(app)
        else next()
      },
      /** A screen saying something happened ("the message was sent"). */
      notify: (event) => {
        const step = TOUR_STEPS[stepIndexRef.current]
        if (step?.advanceOnEvent === event) next()
      },
      set: (name, value) => values.current.set(name, value),
      setTarget: (name, node) => {
        if (node) targets.current.set(name, node)
        else targets.current.delete(name)
      },
      getTarget: (name) => targets.current.get(name) || null,
      registerAction: (name, fn) => {
        actions.current.set(name, fn)
        return () => {
          if (actions.current.get(name) === fn) actions.current.delete(name)
        }
      },
    }),
    [app, end, next],
  )

  // Offered once, to someone who has just finished onboarding (tourStorage.js).
  useEffect(() => {
    if (!mainAppReady) {
      setStepIndex(null)
      return undefined
    }
    let cancelled = false
    let timer = null
    readTourState(userId).then((state) => {
      if (cancelled || state !== TOUR_STATE.PENDING) return
      timer = setTimeout(() => {
        if (!cancelled && stepIndexRef.current == null) setStepIndex(0)
      }, START_DELAY_MS)
    })
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [mainAppReady, userId])

  const step = stepIndex == null ? null : TOUR_STEPS[stepIndex]

  // Bring the step's screen forward, and move on by itself where the step says so.
  useEffect(() => {
    if (!step) return undefined
    step.enter?.(app)

    const stops = []
    if (step.advanceOnRoute && navigationRef.isReady()) {
      const check = () => {
        if (navigationRef.getCurrentRoute()?.name === step.advanceOnRoute) next()
      }
      stops.push(navigationRef.addListener('state', check))
    }
    if (step.advanceAfterMs) {
      const timer = setTimeout(next, step.advanceAfterMs)
      stops.push(() => clearTimeout(timer))
    }
    return () => stops.forEach((stop) => stop())
  }, [step, app, next])

  return (
    <TourControlContext.Provider value={control}>
      <TourStepContext.Provider value={step}>{children}</TourStepContext.Provider>
    </TourControlContext.Provider>
  )
}

/** start / skip / notify / set / registerAction. Safe to call with no tour running. */
export function useTour() {
  return useContext(TourControlContext) || NOOP_CONTROL
}

/** The step on screen now, or null. */
export function useTourStep() {
  return useContext(TourStepContext)
}

/** Its id, for a screen that gets ready for particular steps. */
export function useTourStepId() {
  return useContext(TourStepContext)?.id || null
}

/**
 * A ref for the view a step points at:  <View ref={useTourTarget('venue:actions')} collapsable={false}>
 * (collapsable={false} keeps Android from optimising the view away, which would leave nothing to measure.)
 */
export function useTourTarget(name) {
  const control = useContext(TourControlContext)
  return useCallback(
    (node) => {
      control?.setTarget(name, node)
    },
    [control, name],
  )
}
