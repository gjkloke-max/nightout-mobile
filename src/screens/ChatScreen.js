import { useState, useRef, useEffect, useCallback } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Pressable,
  ActivityIndicator,
  Platform,
  Modal,
  FlatList,
  Alert,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
} from 'react-native'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../contexts/AuthContext'
import { useTour, useTourStepId, useTourTarget } from '../tour/TourContext'
import { TOUR_CONCIERGE_PROMPT } from '../tour/tourSteps'
import { sendConciergeMessage } from '../lib/conciergeApi'
import ConciergeFeedback from '../components/ConciergeFeedback'
import { friendlyErrorMessage } from '../lib/networkErrors'
import { isConciergeDebugEnabled } from '../lib/conciergeDebug'
import {
  applyConciergeResponseToSession,
  buildConciergeRequest,
  emptyConciergeClientSession,
  lastGeoContextFromSession,
  normalizeVenueId,
  pickConciergeLinkVenues,
  postProcessConciergeResponseText,
  priorSearchQueryFromSession,
  rehydrateConciergeSessionFromMessages,
  rankedVenueBacklogFromSession,
} from '../lib/conciergeRequestContext'
import { getUserHomeLocation } from '../services/userHomeLocation'
import { grantedDeviceLocation } from '../services/deviceLocation'
import ConciergeLinkedText from '../components/ConciergeLinkedText'
import { CONCIERGE_USERS_SAYING_HEADING_RE } from '../vendor/pulse-web/src/constants/appBrand.js'
import { ChevronRight, Send, Menu, SquarePen, X } from 'lucide-react-native'
import {
  getActiveSession,
  createNewSession,
  saveMessage,
  loadSession,
  loadSessionMessages,
  loadChatHistoryWithPreviews,
  updateSessionTitle,
  generateSessionTitle,
  formatChatRelativeDate,
  deleteSession,
} from '../utils/chatHistory'
import { colors, fontSizes, spacing, fontFamilies } from '../theme'
import PressableScale from '../components/ui/PressableScale'
import FadeInView from '../components/ui/FadeInView'
import TypingDots from '../components/ui/TypingDots'
import { pressScale } from '../theme/motion'
import { usePresence } from '../hooks/usePresence'
import { haptics } from '../utils/haptics'

// Space under the last message, and the gap left above a just-sent message when it is brought to
// the top of the screen. The height given to the turn being answered is worked out from both.
const LIST_BOTTOM_PADDING = spacing.lg
const ANCHOR_TOP_GAP = spacing.sm

const SUGGESTED_PROMPTS = [
  'Date night nearby',
  'Best cocktails',
  'Gluten-free options',
  'Where should I go in Lakeview?',
]

function collectIntroducedVenueIdsFromMessages(messages) {
  const ids = new Set()
  for (const m of messages || []) {
    if (m.role !== 'assistant' || !Array.isArray(m.venues)) continue
    for (const v of m.venues) {
      const id = normalizeVenueId(v?.venueId ?? v?.venue_id)
      if (id != null) ids.add(id)
    }
  }
  return ids
}

export default function ChatScreen() {
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  // The tour of the app (src/tour) ends here: a question is typed in, and the person sends it.
  const tour = useTour()
  const tourStepId = useTourStepId()
  const tourComposerTarget = useTourTarget('chat:composer')
  const tourSendRef = useRef(null)
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  // The turn whose reply failed, so "Try again" can resend it without repeating the message.
  const [retryTurn, setRetryTurn] = useState(null)
  const scrollRef = useRef(null)
  const lastSessionRef = useRef(emptyConciergeClientSession())
  const introducedVenueIdsRef = useRef(new Set())
  const conciergeDebugEnabled = isConciergeDebugEnabled()
  const [currentSessionId, setCurrentSessionId] = useState(null)
  const [chatSessions, setChatSessions] = useState([])
  const [chatPreviews, setChatPreviews] = useState({})
  const [historyOpen, setHistoryOpen] = useState(false)
  const [initializing, setInitializing] = useState(true)
  const inputRef = useRef(null)
  const lastSentRef = useRef(null)
  const [inputFocused, setInputFocused] = useState(false)
  const historyPresence = usePresence(historyOpen)

  const refreshHistoryList = useCallback(async () => {
    const { data: sessions, previews, error } = await loadChatHistoryWithPreviews()
    if (!error && sessions) {
      setChatSessions(sessions)
      setChatPreviews(previews || {})
    }
  }, [])

  /**
   * Saving the chat (the messages, the title, the history list) is bookkeeping: none of it is needed
   * to ask the concierge or to show its answer, so it runs in the background. The jobs run one at a
   * time in the order they were added, which keeps the saved messages in the order they were sent.
   */
  const persistQueueRef = useRef(Promise.resolve())
  const enqueuePersist = useCallback((job) => {
    const next = persistQueueRef.current.then(job).catch((e) => {
      console.warn('[concierge] chat history not saved:', e?.message || e)
    })
    persistQueueRef.current = next
    return next
  }, [])

  /**
   * The saved home area, read ahead of time (when the screen comes into view) so a message does not
   * wait for it. Held as a promise: a message sent before it has arrived waits for that same read.
   */
  const homeLocationRef = useRef(null)
  const loadHomeLocation = useCallback(() => {
    const read = user?.id ? getUserHomeLocation(user.id).catch(() => null) : Promise.resolve(null)
    homeLocationRef.current = read
    return read
  }, [user?.id])
  /**
   * Where the phone is, for "near me": read ahead of time in the same way, and only when location
   * access is already allowed (asking the Concierge never prompts for it). A message uses whatever
   * has arrived by the time it is sent and never waits on a position fix.
   */
  const deviceLocationRef = useRef(null)
  const refreshDeviceLocation = useCallback(() => {
    grantedDeviceLocation().then((here) => {
      deviceLocationRef.current = here
    })
  }, [])
  useFocusEffect(
    useCallback(() => {
      // Each time the tab is shown, so a home changed in Profile is picked up.
      loadHomeLocation()
      refreshDeviceLocation()
    }, [loadHomeLocation, refreshDeviceLocation])
  )

  useEffect(() => {
    if (!user?.id) {
      setInitializing(false)
      return
    }

    const init = async () => {
      try {
        const { data: activeSession } = await getActiveSession()
        if (activeSession?.chat_session_id) {
          // This chat is already the active one, so only its messages are needed. (loadSession also
          // re-marks it active, which is two more round trips for no change.)
          const { data: savedMessages, error } = await loadSessionMessages(activeSession.chat_session_id)
          if (!error && savedMessages) {
            setMessages(savedMessages)
            setCurrentSessionId(activeSession.chat_session_id)
            lastSessionRef.current = rehydrateConciergeSessionFromMessages(savedMessages)
            introducedVenueIdsRef.current = collectIntroducedVenueIdsFromMessages(savedMessages)
          } else {
            const { data: newSession } = await createNewSession()
            if (newSession) setCurrentSessionId(newSession.chat_session_id)
          }
        } else {
          const { data: newSession } = await createNewSession()
          if (newSession) setCurrentSessionId(newSession.chat_session_id)
        }
      } catch (e) {
        console.error('Chat init', e)
      } finally {
        setInitializing(false)
      }
      // The history list is only seen in the drawer; the screen does not wait for it.
      refreshHistoryList().catch(() => {})
    }

    init()
  }, [user?.id, refreshHistoryList])

  useEffect(() => {
    if (historyOpen && user?.id) refreshHistoryList()
  }, [historyOpen, user?.id, refreshHistoryList])

  /**
   * Where the list sits during a turn. When a message is sent it moves to the top of the screen and
   * stays there: the answer is written beneath it and the reader scrolls down when they want to.
   * Nothing follows the answer as it grows, so the question is never pushed off the screen.
   *
   * `anchorIndex` is the position of that message in `messages`, or null when no turn has been sent
   * since the chat was opened (a saved chat opens at its end, as before). For a short answer to
   * leave the message at the top there has to be room to scroll that far, so the turn being
   * answered is given at least the height of the visible list (see `turnMinHeight`).
   */
  const [anchorIndex, setAnchorIndex] = useState(null)
  const [listHeight, setListHeight] = useState(0)
  const pendingAnchorRef = useRef(false)
  const turnMinHeight = Math.max(0, listHeight - LIST_BOTTOM_PADDING - ANCHOR_TOP_GAP)

  const anchorTurn = (index) => {
    pendingAnchorRef.current = true
    setAnchorIndex(index)
  }
  const handleAnchoredTurnLayout = (e) => {
    // Once per sent message, when its turn first appears. Later layouts are the answer growing.
    if (!pendingAnchorRef.current) return
    pendingAnchorRef.current = false
    const y = Math.max(0, e.nativeEvent.layout.y - ANCHOR_TOP_GAP)
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y, animated: true }))
  }

  const followContent = () => {
    if (anchorIndex != null) return
    scrollRef.current?.scrollToEnd({ animated: true })
  }

  useEffect(() => {
    if (anchorIndex == null && messages.length > 0) {
      scrollRef.current?.scrollToEnd({ animated: true })
    }
  }, [messages, anchorIndex])

  /**
   * Messages grouped into turns: a user message and everything said in reply to it. Each turn is
   * one block in the list, keyed by where it starts, so a turn already on screen is not rebuilt
   * when the next one is added.
   */
  const turns = []
  messages.forEach((msg, index) => {
    if (msg.role === 'user' || turns.length === 0) turns.push({ start: index, items: [] })
    turns[turns.length - 1].items.push({ msg, index })
  })


  const showLanding = !messages.some((m) => m.role === 'user')

  /**
   * Ask the concierge for a reply to an already-shown user message.
   * `turnSession` is `{ id }`: the chat this turn is saved under. The id may still be on its way when
   * this starts (a chat created by the save job), which is why it is an object and not a value.
   */
  const requestReply = async ({ text, nextMessages, turnSession }) => {
    const conversationHistory = nextMessages.map((m) => ({
      role: m.role,
      content: typeof m.content === 'string' ? m.content : '',
    }))

    let homeLocation = await (homeLocationRef.current || loadHomeLocation())
    // Nothing came back (no saved home, or the read failed): read once more, as each message used to.
    if (user?.id && homeLocation?.lat == null && !homeLocation?.homeNeighborhoodName) {
      homeLocation = await loadHomeLocation()
    }
    const userHome = {
      homeNeighborhoodName: homeLocation?.homeNeighborhoodName ?? null,
      lat: homeLocation?.lat ?? null,
      lng: homeLocation?.lng ?? null,
    }

    const session = lastSessionRef.current
    const { body, turn } = buildConciergeRequest({
      userMessage: text,
      messages: nextMessages,
      conversationHistory,
      userHome,
      userLocation: deviceLocationRef.current,
      conversationSearchState: session.searchState,
      canonicalConversationState: session.canonicalConversationState,
      recommendationState: session.recommendationState,
      lastGeoContext: lastGeoContextFromSession(session),
      priorSearchQuery: priorSearchQueryFromSession(session),
      extraIntroducedVenueIds: [...introducedVenueIdsRef.current],
      rankedVenueBacklog: rankedVenueBacklogFromSession(session),
      conciergeDebug: conciergeDebugEnabled,
    })

    // Looked up again for the next message, so a long chat on the move stays current.
    refreshDeviceLocation()

    // The answer is shown while it is written, as the last message. It sits where the finished
    // message will go (same position in the list), so the finished one takes its place without the
    // bubble being rebuilt. The server sends text that is already clean and that the finished
    // answer starts with, so nothing the user has read changes when the turn completes.
    let streamedText = ''
    // Venues the server has said the text names, so each name is a link as soon as it appears. The
    // finished message brings the final list and replaces these.
    let streamedVenues = []
    const withoutStreamed = (list) => list.filter((m) => !m.streaming)
    const { data, error: err } = await sendConciergeMessage(body, {
      onText: (delta) => {
        streamedText += delta
        const content = streamedText
        const venues = streamedVenues
        setMessages((prev) => [...withoutStreamed(prev), { role: 'assistant', content, venues, streaming: true }])
      },
      onVenue: (venue) => {
        streamedVenues = [...streamedVenues, venue]
      },
      // The answer is being rewritten, or its download failed: take the partial one down. The
      // spinner comes back, since the turn is still in progress.
      onReset: () => {
        streamedText = ''
        streamedVenues = []
        setMessages(withoutStreamed)
      },
    })

    if (err) {
      setMessages(withoutStreamed)
      setError(err.message || 'Something went wrong')
      // Keep what's needed to resend this exact turn; the user message is already shown and saved.
      if (err.retryable) setRetryTurn({ text, nextMessages, turnSession })
      return
    }

    lastSessionRef.current = applyConciergeResponseToSession(session, {
      data,
      userMessage: text,
      turn,
    })

    if (conciergeDebugEnabled && data.conciergeDebug) {
      console.log('[concierge] debug payload', data.conciergeDebug)
    }

    const responseText = postProcessConciergeResponseText(
      data.response || '',
      data.venues || [],
      CONCIERGE_USERS_SAYING_HEADING_RE,
    )
    const linkVenues = pickConciergeLinkVenues({
      userMessage: text,
      messages: nextMessages,
      responseText,
      apiVenues: data.venues || [],
      reviews: data.reviews || [],
      geoContext: data.geoContext,
    })

    for (const v of linkVenues) {
      const id = normalizeVenueId(v?.venueId ?? v?.venue_id)
      if (id != null) introducedVenueIdsRef.current.add(id)
    }

    const assistantMessage = {
      role: 'assistant',
      content: responseText,
      venues: linkVenues,
      searchState: data.searchState ?? null,
      recommendationState: data.recommendationState ?? null,
      canonicalConversationState: data.canonicalConversationState ?? null,
      rankedVenueBacklog: data.rankedVenueBacklog ?? null,
      ...(data.traceId ? { traceId: data.traceId } : {}),
      ...(conciergeDebugEnabled && data.conciergeDebug ? { conciergeDebug: data.conciergeDebug } : {}),
    }
    setMessages((prev) => [...withoutStreamed(prev), assistantMessage])
    // The answer is on screen, so the user can type again. Saving it happens behind that.
    setLoading(false)

    enqueuePersist(async () => {
      if (!turnSession?.id) return
      await saveMessage(turnSession.id, 'assistant', assistantMessage.content, assistantMessage.venues || [])
      await refreshHistoryList()
    })
  }

  const handleSend = async (overrideText) => {
    const raw = overrideText != null ? String(overrideText) : input
    const text = raw.trim()
    if (!text || loading) return

    if (!user?.id) {
      setError('Sign in to save chats and use Concierge.')
      return
    }

    // The message is on its way: put the keyboard away so the answer has the whole screen. The box
    // stays editable, so tapping it brings the keyboard back to write the next message.
    Keyboard.dismiss()
    tour.notify('concierge-sent')

    setInput('')
    setError(null)
    setRetryTurn(null)

    const userMessage = { role: 'user', content: text }
    const nextMessages = [...messages, userMessage]
    setMessages(nextMessages)
    // Bring this message to the top of the screen; the answer is written below it.
    anchorTurn(nextMessages.length - 1)
    setLoading(true)

    try {
      // Save the message in the background and ask the concierge straight away. The save job runs
      // before the job that saves the answer, so the chat is stored in the order it happened.
      const turnSession = { id: currentSessionId }
      const isFirstMessage = messages.filter((m) => m.role === 'user').length === 0
      enqueuePersist(async () => {
        if (!turnSession.id) {
          const { data: newSession } = await createNewSession()
          if (newSession) {
            turnSession.id = newSession.chat_session_id
            setCurrentSessionId(turnSession.id)
          }
        }
        if (!turnSession.id) return
        await saveMessage(turnSession.id, 'user', text, [])
        if (isFirstMessage) await updateSessionTitle(turnSession.id, generateSessionTitle(text))
      })

      await requestReply({ text, nextMessages, turnSession })
    } catch (e) {
      console.error('[concierge] handleSend', e)
      setError(friendlyErrorMessage(e))
    } finally {
      setLoading(false)
      tour.notify('concierge-answered')
    }
  }

  // The tour's question goes into the box of a fresh chat; its "Send it" button sends what is there.
  tourSendRef.current = () => handleSend(input.trim() ? undefined : TOUR_CONCIERGE_PROMPT)
  useEffect(() => tour.registerAction('conciergeSend', () => tourSendRef.current?.()), [tour])
  useEffect(() => {
    if (tourStepId !== 'concierge') return undefined
    const typeIt = () => setInput(TOUR_CONCIERGE_PROMPT)
    if (messages.length > 0) handleNewChat().then(typeIt)
    else typeIt()
    // Skipped here without sending: the question the tour typed is taken back out.
    return () => setInput((current) => (current === TOUR_CONCIERGE_PROMPT ? '' : current))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourStepId])

  const handleRetry = async () => {
    const turn = retryTurn
    if (!turn || loading) return
    setRetryTurn(null)
    setError(null)
    setLoading(true)
    try {
      await requestReply(turn)
    } catch (e) {
      console.error('[concierge] handleRetry', e)
      setError(friendlyErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  const renderError = () =>
    error ? (
      <View style={styles.errorRow}>
        <Text style={styles.errorText}>{error}</Text>
        {retryTurn && !loading ? (
          <PressableScale
            onPress={handleRetry}
            haptic="tap"
            style={styles.retryButton}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.retryButtonText}>Try again</Text>
          </PressableScale>
        ) : null}
      </View>
    ) : null

  const handlePromptPress = (prompt) => {
    handleSend(prompt)
  }

  const handleNewChat = async () => {
    try {
      const { data: newSession } = await createNewSession()
      if (newSession) {
        setCurrentSessionId(newSession.chat_session_id)
        setMessages([])
        setAnchorIndex(null)
        setInput('')
        setError(null)
        setRetryTurn(null)
        lastSessionRef.current = emptyConciergeClientSession()
        introducedVenueIdsRef.current = new Set()
        await refreshHistoryList()
      }
    } catch (e) {
      setError('Could not start a new chat')
    }
  }

  const handleLoadSession = async (sessionId) => {
    try {
      setLoading(true)
      const { data: sessionData, error } = await loadSession(sessionId)
      if (!error && sessionData?.messages) {
        // A saved chat opens at its end; the next message sent in it is anchored again.
        setAnchorIndex(null)
        setMessages(sessionData.messages)
        setCurrentSessionId(sessionId)
        setHistoryOpen(false)
        setError(null)
        setRetryTurn(null)
        lastSessionRef.current = rehydrateConciergeSessionFromMessages(sessionData.messages)
        introducedVenueIdsRef.current = collectIntroducedVenueIdsFromMessages(sessionData.messages)
      } else {
        setError('Failed to load chat')
      }
    } catch (e) {
      setError('Failed to load chat')
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteSession = (sessionId) => {
    Alert.alert('Delete chat?', 'This conversation will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const { error: delErr } = await deleteSession(sessionId)
          if (delErr) {
            setError(delErr.message || 'Could not delete')
            return
          }
          if (sessionId === currentSessionId) {
            await handleNewChat()
          } else {
            await refreshHistoryList()
          }
        },
      },
    ])
  }

  /**
   * Sending from the text box. The box is emptied on the device itself as well as in state: with
   * autocorrect or predictive text the keyboard can deliver the finished word a moment after the
   * message has gone, which put the whole message back in the box. handleSend is unchanged.
   */
  const submitComposer = () => {
    const text = input.trim()
    if (text && !loading && user?.id) {
      lastSentRef.current = { text, at: Date.now() }
      inputRef.current?.clear()
      haptics.tap()
    }
    handleSend()
  }

  const handleInputChange = (value) => {
    const sent = lastSentRef.current
    if (sent && Date.now() - sent.at < 700 && value.trim() === sent.text) {
      // The keyboard handing back the message that was just sent. Keep the box empty.
      inputRef.current?.clear()
      return
    }
    setInput(value)
  }

  const canSend = Boolean(input.trim()) && !loading

  if (!user) return null

  if (initializing) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="small" color={colors.browseAccent} />
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <View style={[styles.headerRow, { paddingTop: Math.max(spacing.lg, insets.top) + spacing.md }]}>
        <View style={styles.headerLeft}>
          <PressableScale
            style={styles.menuBtn}
            scaleTo={pressScale.icon}
            dimTo={0.6}
            haptic="tap"
            onPress={() => setHistoryOpen(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Chat history"
          >
            <Menu size={22} color={colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
          <View style={styles.headerTitles}>
            <Text style={styles.headerTitle}>Concierge</Text>
            <Text style={styles.headerKicker}>CURATED AI</Text>
          </View>
        </View>
        <PressableScale
          onPress={handleNewChat}
          style={styles.composeBtn}
          scaleTo={pressScale.icon}
          dimTo={0.6}
          haptic="tap"
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="New chat"
        >
          <SquarePen size={20} color={colors.textPrimary} strokeWidth={1.75} />
        </PressableScale>
      </View>

      <Modal
        visible={historyPresence.mounted}
        transparent
        statusBarTranslucent
        animationType="none"
        onRequestClose={() => setHistoryOpen(false)}
      >
        <View style={styles.historyModalRoot}>
          <Animated.View style={[styles.historyBackdrop, { opacity: historyPresence.progress }]}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setHistoryOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Close chat history"
            />
          </Animated.View>
          <Animated.View
            style={[
              styles.historyDrawer,
              { paddingTop: insets.top },
              historyPresence.reduced
                ? { opacity: historyPresence.progress }
                : {
                    transform: [
                      {
                        translateX: historyPresence.progress.interpolate({
                          inputRange: [0, 1],
                          outputRange: [-340, 0],
                        }),
                      },
                    ],
                  },
            ]}
          >
            <View style={styles.historyDrawerHeader}>
              <Text style={styles.historyDrawerTitle}>CHAT HISTORY</Text>
              <PressableScale
                style={styles.historyClose}
                scaleTo={pressScale.icon}
                dimTo={0.6}
                onPress={() => setHistoryOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close chat history"
              >
                <X size={20} color={colors.textPrimary} strokeWidth={1.75} />
              </PressableScale>
            </View>
            {chatSessions.length === 0 ? (
              <Text style={styles.historyEmpty}>No previous chats</Text>
            ) : (
              <FlatList
                data={chatSessions}
                keyExtractor={(item) => String(item.chat_session_id)}
                style={styles.historyList}
                contentContainerStyle={styles.historyListContent}
                renderItem={({ item }) => (
                  <View style={styles.historyRowWrap}>
                    <Pressable
                      style={({ pressed }) => [
                        styles.historyRow,
                        item.chat_session_id === currentSessionId && styles.historyRowActive,
                        pressed && styles.historyRowPressed,
                      ]}
                      onPress={() => {
                        haptics.selection()
                        handleLoadSession(item.chat_session_id)
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: item.chat_session_id === currentSessionId }}
                    >
                      <View style={styles.historyRowTop}>
                        <Text style={styles.historyRowTitle} numberOfLines={1}>
                          {item.title || 'New Chat'}
                        </Text>
                        <Text style={styles.historyRowDate}>
                          {formatChatRelativeDate(item.updated_at, { uppercase: true })}
                        </Text>
                      </View>
                      {chatPreviews[item.chat_session_id] ? (
                        <Text style={styles.historyRowPreview} numberOfLines={2}>
                          {chatPreviews[item.chat_session_id]}
                        </Text>
                      ) : null}
                    </Pressable>
                    <PressableScale
                      style={styles.historyDelete}
                      scaleTo={pressScale.icon}
                      dimTo={0.5}
                      onPress={() => handleDeleteSession(item.chat_session_id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete chat ${item.title || 'New Chat'}`}
                    >
                      <X size={16} color={colors.textMuted} strokeWidth={2} />
                    </PressableScale>
                  </View>
                )}
              />
            )}
          </Animated.View>
        </View>
      </Modal>

      <KeyboardAvoidingView
        style={styles.keyboardAvoid}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        enabled={Platform.OS === 'ios'}
        keyboardVerticalOffset={0}
      >
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingBottom: LIST_BOTTOM_PADDING,
            paddingTop: showLanding ? spacing['2xl'] : spacing.md,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onContentSizeChange={followContent}
        onLayout={(e) => setListHeight(e.nativeEvent.layout.height)}
      >
        {showLanding ? (
          <FadeInView style={styles.landing}>
            <Text style={styles.heroLine}>What&apos;s your</Text>
            <Text style={styles.heroAccent}>vibe?</Text>
            <Text style={styles.heroSub}>
              Tell me what you&apos;re feeling and I&apos;ll recommend the perfect spot.
            </Text>
            <View style={styles.promptList}>
              {SUGGESTED_PROMPTS.map((prompt) => (
                <Pressable
                  key={prompt}
                  style={({ pressed }) => [styles.promptRow, pressed && styles.promptRowPressed]}
                  onPress={() => {
                    haptics.tap()
                    handlePromptPress(prompt)
                  }}
                  disabled={loading}
                  accessibilityRole="button"
                  accessibilityLabel={prompt}
                >
                  <Text style={styles.promptLabel}>{prompt.toUpperCase()}</Text>
                  <ChevronRight size={16} color={colors.textSecondary} strokeWidth={1.75} />
                </Pressable>
              ))}
            </View>
            {renderError()}
          </FadeInView>
        ) : (
          <>
            {turns.map((turn, t) => {
              const isLastTurn = t === turns.length - 1
              const anchored = isLastTurn && anchorIndex === turn.start
              return (
                <View
                  key={`turn-${turn.start}`}
                  collapsable={false}
                  style={anchored && turnMinHeight > 0 ? { minHeight: turnMinHeight } : null}
                  onLayout={anchored ? handleAnchoredTurnLayout : undefined}
                >
                  {turn.items.map(({ msg, index }) => (
                    <FadeInView
                      key={index}
                      rise={4}
                      style={[styles.messageRow, msg.role === 'user' ? styles.messageUser : styles.messageAssistant]}
                    >
                      <View style={[styles.bubble, msg.role === 'user' ? styles.bubbleUser : styles.bubbleAssistant]}>
                        {msg.role === 'user' ? (
                          <Text
                            style={[styles.bubbleText, styles.bubbleTextUser]}
                          >
                            {msg.content}
                          </Text>
                        ) : (
                          <ConciergeLinkedText
                            content={msg.content}
                            venues={msg.venues}
                            textStyle={[styles.bubbleText, styles.bubbleTextAssistant]}
                            linkStyle={styles.conciergeVenueLink}
                            onVenuePress={(venueId) => {
                              const root = navigation.getParent()?.getParent?.()
                              root?.navigate?.('VenueProfile', { venueId })
                            }}
                          />
                        )}
                      </View>
                      {msg.role === 'assistant' && msg.traceId ? <ConciergeFeedback traceId={msg.traceId} /> : null}
                    </FadeInView>
                  ))}
                  {isLastTurn && loading && !messages[messages.length - 1]?.streaming ? (
                    <FadeInView style={[styles.messageRow, styles.messageAssistant]} delay={120}>
                      <TypingDots style={styles.typing} />
                    </FadeInView>
                  ) : null}
                  {isLastTurn ? renderError() : null}
                </View>
              )
            })}
          </>
        )}
      </ScrollView>
      <View
        ref={tourComposerTarget}
        collapsable={false}
        style={[
          styles.inputRow,
          {
            paddingBottom: Math.max(spacing.sm, insets.bottom),
            paddingTop: spacing.sm,
          },
        ]}
      >
        <View style={[styles.inputField, inputFocused && styles.inputFieldFocused]}>
          {/* Always editable: the next message can be written while the concierge is still
              answering. It cannot be sent until the answer has arrived (handleSend refuses). */}
          <TextInput
            ref={inputRef}
            style={styles.input}
            value={input}
            onChangeText={handleInputChange}
            placeholder="Ask Concierge anything…"
            placeholderTextColor={colors.textTag}
            multiline
            maxLength={500}
            textAlignVertical="center"
            onSubmitEditing={submitComposer}
            submitBehavior="submit"
            returnKeyType="send"
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            accessibilityLabel="Message to Concierge"
          />
          <PressableScale
            style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]}
            scaleTo={pressScale.icon}
            dimTo={1}
            onPress={submitComposer}
            disabled={!canSend}
            accessibilityRole="button"
            accessibilityLabel={loading ? 'Concierge is answering' : 'Send message'}
            accessibilityState={{ disabled: !canSend }}
          >
            <Send size={18} color={canSend ? colors.textOnDark : colors.textMuted} strokeWidth={2} />
          </PressableScale>
        </View>
      </View>
      </KeyboardAvoidingView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.backgroundCanvas },
  keyboardAvoid: { flex: 1 },
  centered: { justifyContent: 'center', alignItems: 'center' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
    backgroundColor: colors.backgroundCanvas,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
    minWidth: 0,
  },
  menuBtn: {
    width: 44,
    height: 44,
    marginLeft: -11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitles: { flexShrink: 1 },
  headerTitle: {
    fontFamily: fontFamilies.frauncesSemiBold,
    fontSize: 24,
    lineHeight: 28,
    color: colors.textPrimary,
  },
  headerKicker: {
    fontFamily: fontFamilies.interBold,
    fontSize: 10,
    letterSpacing: 1,
    color: colors.textSecondary,
    marginTop: 4,
  },
  composeBtn: {
    width: 44,
    height: 44,
    marginRight: -12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyModalRoot: {
    flex: 1,
  },
  historyBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(24,24,27,0.32)',
  },
  historyDrawer: {
    flex: 1,
    width: 320,
    maxWidth: '88%',
    backgroundColor: colors.backgroundElevated,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.borderInput,
  },
  historyDrawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  historyDrawerTitle: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.xs,
    letterSpacing: 1.6,
    color: colors.textPrimary,
  },
  historyClose: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyEmpty: {
    padding: spacing.lg,
    fontFamily: fontFamilies.frauncesItalic,
    fontSize: fontSizes.base,
    color: colors.textSecondary,
  },
  historyList: { flex: 1 },
  historyListContent: { paddingBottom: spacing['2xl'] },
  historyRowWrap: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  historyRow: {
    flex: 1,
    paddingVertical: spacing.md + 2,
    paddingLeft: spacing.lg,
    paddingRight: 44,
  },
  historyRowActive: {
    backgroundColor: 'rgba(157, 23, 77, 0.06)',
  },
  historyRowPressed: {
    backgroundColor: 'rgba(24,24,27,0.04)',
  },
  historyRowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  historyRowTitle: {
    flex: 1,
    fontFamily: fontFamilies.interSemiBold,
    fontSize: fontSizes.sm,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  historyRowDate: {
    fontFamily: fontFamilies.interMedium,
    fontSize: 10,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    lineHeight: 20,
    color: colors.textTag,
  },
  historyRowPreview: {
    marginTop: 2,
    fontFamily: fontFamilies.frauncesItalic,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  historyDelete: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.xl, paddingBottom: spacing['2xl'] },
  landing: { paddingTop: 0 },
  heroLine: {
    fontFamily: fontFamilies.frauncesSemiBold,
    fontSize: 36,
    lineHeight: 40,
    color: colors.textPrimary,
  },
  heroAccent: {
    fontFamily: fontFamilies.frauncesSemiBold,
    fontSize: 36,
    lineHeight: 40,
    color: colors.textPrimary,
    marginTop: 0,
  },
  heroSub: {
    fontFamily: fontFamilies.frauncesItalic,
    fontSize: fontSizes.base,
    lineHeight: 24,
    color: '#52525c',
    marginTop: spacing.base,
    maxWidth: 320,
  },
  promptList: {
    marginTop: spacing.xl,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  promptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  promptRowPressed: { backgroundColor: 'rgba(24,24,27,0.04)' },
  promptLabel: {
    flex: 1,
    fontFamily: fontFamilies.interBold,
    fontSize: 12,
    letterSpacing: 1.2,
    color: '#27272a',
  },
  messageRow: { marginBottom: spacing.base },
  messageUser: { alignItems: 'flex-end' },
  messageAssistant: { alignItems: 'flex-start' },
  bubble: {
    maxWidth: '85%',
  },
  // What you said: a burgundy block, set to the right.
  bubbleUser: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: colors.browseAccent,
    borderRadius: 14,
    borderBottomRightRadius: 3,
  },
  // What the concierge said: plain text on the page, the full width, like the rest of the app's
  // reading text. (Its old background was the page colour, so it only cost width.)
  bubbleAssistant: {
    maxWidth: '100%',
    alignSelf: 'stretch',
  },
  bubbleText: { fontFamily: fontFamilies.inter, fontSize: fontSizes.base, lineHeight: 24 },
  bubbleTextUser: { color: colors.textOnDark, lineHeight: 22 },
  bubbleTextAssistant: { color: colors.textPrimary },
  conciergeVenueLink: {
    fontFamily: fontFamilies.interSemiBold,
    color: colors.browseAccent,
    textDecorationLine: 'underline',
  },
  typing: { marginTop: spacing.xs },
  errorRow: { paddingVertical: spacing.md, alignItems: 'flex-start', gap: spacing.md },
  errorText: { fontFamily: fontFamilies.inter, fontSize: fontSizes.sm, lineHeight: 20, color: colors.error },
  retryButton: {
    minHeight: 40,
    paddingHorizontal: spacing.base,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.browseAccent,
  },
  retryButtonText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.browseAccent,
  },
  inputRow: {
    flexShrink: 0,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.backgroundCanvas,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderLight,
  },
  inputField: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: 48,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 5,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.borderInput,
    borderRadius: 12,
    gap: spacing.sm,
  },
  inputFieldFocused: {
    borderColor: colors.textSecondary,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    paddingVertical: 10,
    paddingHorizontal: 2,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.inter,
    lineHeight: 22,
    color: colors.textPrimary,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: colors.textPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  sendBtnDisabled: { backgroundColor: colors.backgroundMuted },
})
