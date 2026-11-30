/**
 * Read the server's reply to POST /api/concierge, which is either ordinary JSON or, when the
 * request asked with `stream: true` and the server has streaming on, a stream of events carrying
 * the answer's text as it is written (server/index.js beginConciergeAnswerStream):
 *
 *   data: {"type":"text","delta":"Lake View has"}
 *   data: {"type":"venue","venue_id":12,"name":"Taco Maya"}   a name in the text that follows is this venue
 *   data: {"type":"reset"}                       discard what was shown; the answer is being rewritten
 *   data: {"type":"final","status":200,"payload":{...}}   the whole reply, exactly as JSON would carry it
 *
 * Either way the caller gets the same result, so a server with streaming off, an older server, and
 * a turn that never streams (the pipeline engine) all need no special handling.
 *
 * Used by the website and, as a copy under src/vendor/pulse-web, by the mobile app. It relies only
 * on `response.body.getReader()` and `TextDecoder`, which browsers and Expo's fetch both provide.
 *
 * @param {Response} response
 * @param {{ onText?: (delta: string) => void, onVenue?: (venue: { venue_id: number|string, venueId: number|string, name: string }) => void, onReset?: () => void }} [handlers]
 *   onVenue: a venue named in the text that is about to arrive, in the shape the link splitter
 *   takes, so the name can be shown as a link as soon as it appears
 * @returns {Promise<{ ok: boolean, status: number, data: object, bodyFailed: boolean, streamed: boolean }>}
 *   bodyFailed: the reply did not arrive whole (a dropped connection), so `data` is empty
 */
export async function readConciergeReply(response, { onText, onVenue, onReset } = {}) {
  const type = response?.headers?.get?.('content-type') || ''
  if (!/text\/event-stream/i.test(type) || typeof response.body?.getReader !== 'function') {
    let bodyFailed = false
    const data = await response.json().catch(() => {
      bodyFailed = true
      return {}
    })
    return { ok: response.ok, status: response.status, data, bodyFailed, streamed: false }
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let final = null
  const handleFrame = (frame) => {
    for (const line of frame.split('\n')) {
      if (!line.startsWith('data:')) continue
      let event
      try {
        event = JSON.parse(line.slice(5).trim())
      } catch {
        continue
      }
      if (event?.type === 'text' && typeof event.delta === 'string') onText?.(event.delta)
      else if (event?.type === 'venue' && event.venue_id != null && typeof event.name === 'string') onVenue?.({ venue_id: event.venue_id, venueId: event.venue_id, name: event.name })
      else if (event?.type === 'reset') onReset?.()
      else if (event?.type === 'final') final = event
    }
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let cut
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        handleFrame(buffer.slice(0, cut))
        buffer = buffer.slice(cut + 2)
      }
    }
    if (buffer.trim()) handleFrame(buffer)
  } catch {
    // The connection dropped mid-stream: reported below as a reply that did not arrive.
  }
  if (!final) {
    // Whatever was shown is incomplete and there are no cards for it: the caller treats this like
    // any other reply that failed to download, after clearing the partial text.
    onReset?.()
    return { ok: false, status: 0, data: {}, bodyFailed: true, streamed: true }
  }
  const status = Number(final.status) || 200
  return { ok: status >= 200 && status < 300, status, data: final.payload && typeof final.payload === 'object' ? final.payload : {}, bodyFailed: false, streamed: true }
}
