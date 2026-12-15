/**
 * The tour of the app: what it points at, in order, and what it says.
 *
 * Every step is on a real screen with the person's real data. Nothing is made up for it: no sample
 * lists, saved places or reviews. The one thing it does for real is the last step, a Concierge
 * question the person sends themselves.
 *
 * A step has:
 *   id           used by screens to get ready for it (useTourStepId)
 *   kind         'card' (words only), 'spot' (points at something, the default) or 'quiet' (nothing
 *                on screen: the app is doing something the person is watching)
 *   target       the name a screen registered for the thing to point at (useTourTarget)
 *   pad          extra room around the target, in points
 *   extendDownShare  the highlight also takes in this share of the screen below the target (the
 *                content a tab opens)
 *   touchable    the real control under the highlight can be used
 *   sameScreen   the screen is the one the step before was on, so the highlight slides across
 *   enter        runs as the step starts, to bring the right screen forward
 *   primary      the button's label; primaryAction runs instead of simply moving on
 *   advanceOnRoute / advanceOnEvent   move on when the app gets there by itself
 */

/** The question typed into the Concierge for the last step. */
export const TOUR_CONCIERGE_PROMPT = 'Best pizza'

export const TOUR_STEPS = [
  {
    id: 'welcome',
    kind: 'card',
    title: 'Welcome to Brio',
    body: 'Here is a quick look at where everything lives. It takes about a minute.',
    primary: 'Show me around',
    secondary: 'Not now',
  },
  {
    id: 'profile-lists',
    target: 'profile:tabs',
    pad: { x: 8, top: 8, bottom: 0 },
    extendDownShare: 0.3,
    enter: (app) => app.goToTab('Profile'),
    title: 'Your lists',
    body: 'Group places any way you like: date nights, visitors in town, places to try. Any list can be shared with a link.',
  },
  {
    id: 'profile-saved',
    target: 'profile:tabs',
    pad: { x: 8, top: 8, bottom: 0 },
    extendDownShare: 0.3,
    sameScreen: true,
    title: 'Saved places',
    body: 'Save a place and it is kept here, ready for the next time you cannot decide.',
  },
  {
    id: 'social',
    target: 'tab:Social',
    pad: { x: 18, top: 10, bottom: 24 },
    enter: (app) => app.goToTab('Social'),
    title: 'Social',
    body: 'Follow friends to see where they have been and what they thought of it.',
  },
  {
    id: 'browse',
    target: 'browse:trending',
    pad: { x: -12, top: 2, bottom: 2 },
    enter: (app) => app.goToTab('Browse'),
    title: 'Browse',
    body: "What's Hot is where Chicago is going right now. What's New is the latest openings.",
  },
  {
    id: 'browse-venue',
    target: 'browse:firstVenue',
    pad: { x: 8, top: 4, bottom: 4 },
    touchable: true,
    sameScreen: true,
    title: 'Open a place',
    body: 'Tap it to see the whole picture.',
    primary: 'Open it',
    primaryAction: (app) => {
      const venueId = app.get('firstVenueId')
      if (venueId == null) return app.goToStep('concierge')
      app.openVenue(venueId)
    },
    advanceOnRoute: 'VenueProfile',
  },
  {
    id: 'venue-actions',
    target: 'venue:actions',
    pad: { x: 8, top: 8, bottom: -8 },
    settleMs: 500,
    title: 'Make it yours',
    body: 'Save it, add it to a list, write a review, or send it to a friend.',
  },
  {
    id: 'venue-share',
    target: 'venue:share',
    pad: { x: 6, top: 6, bottom: 6 },
    sameScreen: true,
    title: 'Share it',
    body: 'Send a link to anyone. It opens the place in Brio.',
  },
  {
    id: 'concierge',
    target: 'chat:composer',
    pad: { x: -8, top: 0, bottom: -4 },
    touchable: true,
    enter: (app) => app.goToTab('Chat'),
    title: 'Your Concierge',
    body: 'Ask for anything in your own words. We typed one to start you off: send it.',
    primary: 'Send it',
    primaryAction: (app) => {
      if (!app.run('conciergeSend')) app.next()
    },
    advanceOnEvent: 'concierge-sent',
  },
  {
    // The answer is being written: nothing in the way of it.
    id: 'concierge-answer',
    kind: 'quiet',
    advanceOnEvent: 'concierge-answered',
    advanceAfterMs: 60000,
  },
  {
    id: 'done',
    kind: 'card',
    placement: 'bottom',
    light: true,
    delayMs: 900,
    title: 'You are all set',
    body: 'That is Brio. You can take this tour again from Settings.',
    primary: 'Start exploring',
  },
]

/** The steps that count towards "3 of 8": the ones that point at something. */
export const COUNTED_STEP_IDS = TOUR_STEPS.filter((s) => s.target).map((s) => s.id)
