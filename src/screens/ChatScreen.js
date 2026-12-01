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
  KeyboardAvoidingView,
} from 'react-native'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuth } from '../contexts/AuthContext'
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
import ConciergeLinkedText from '../components/ConciergeLinkedText'
import { CONCIERGE_USERS_SAYING_HEADING_RE } from '../vendor/pulse-web/src/constants/appBrand.js'
import { ChevronRight, Send, Menu, SquarePen } from 'lucide-react-native'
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
  useFocusEffect(
    useCallback(() => {
      // Each time the tab is shown, so a home changed in Profile is picked up.
      loadHomeLocation()
    }, [loadHomeLocation])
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
      conversationSearchState: session.searchState,
      canonicalConversationState: session.canonicalConversationState,
      recommendationState: session.recommendationState,
      lastGeoContext: lastGeoContextFromSession(session),
      priorSearchQuery: priorSearchQueryFromSession(session),
      extraIntroducedVenueIds: [...introducedVenueIdsRef.current],
      rankedVenueBacklog: rankedVenueBacklogFromSession(session),
      conciergeDebug: conciergeDebugEnabled,
    })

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
    }
  }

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
          <Pressable
            onPress={handleRetry}
            style={({ pressed }) => [styles.retryButton, pressed && styles.retryButtonPressed]}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.retryButtonText}>Try again</Text>
          </Pressable>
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

  if (!user) return null

  if (initializing) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color={colors.browseAccent} />
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <View style={[styles.headerRow, { paddingTop: Math.max(spacing.lg, insets.top) + spacing.md }]}>
        <View style={styles.headerLeft}>
          <Pressable
            style={styles.menuBtn}
            onPress={() => setHistoryOpen(true)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Chat history"
          >
            <Menu size={22} color={colors.textPrimary} strokeWidth={2} />
          </Pressable>
          <View style={styles.headerTitles}>
            <Text style={styles.headerTitle}>Concierge</Text>
            <Text style={styles.headerKicker}>CURATED AI</Text>
          </View>
        </View>
        <Pressable
          onPress={handleNewChat}
          style={styles.composeBtn}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="New chat"
        >
          <SquarePen size={20} color={colors.textPrimary} strokeWidth={2} />
        </Pressable>
      </View>

      <Modal
        visible={historyOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setHistoryOpen(false)}
      >
        <View style={styles.historyModalRoot}>
          <View style={[styles.historyDrawer, { paddingTop: insets.top }]}>
            <View style={styles.historyDrawerHeader}>
              <Text style={styles.historyDrawerTitle}>CHAT HISTORY</Text>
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
                      style={[
                        styles.historyRow,
                        item.chat_session_id === currentSessionId && styles.historyRowActive,
                      ]}
                      onPress={() => handleLoadSession(item.chat_session_id)}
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
                    <Pressable
                      style={styles.historyDelete}
                      onPress={() => handleDeleteSession(item.chat_session_id)}
                      hitSlop={8}
                    >
                      <Text style={styles.historyDeleteText}>×</Text>
                    </Pressable>
                  </View>
                )}
              />
            )}
          </View>
          <Pressable style={styles.historyBackdrop} onPress={() => setHistoryOpen(false)} />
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
          <View style={styles.landing}>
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
                  onPress={() => handlePromptPress(prompt)}
                  disabled={loading}
                >
                  <Text style={styles.promptLabel}>{prompt.toUpperCase()}</Text>
                  <ChevronRight size={16} color={colors.textPrimary} style={{ opacity: 0.55 }} />
                </Pressable>
              ))}
            </View>
            {renderError()}
          </View>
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
                    <View
                      key={index}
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
                    </View>
                  ))}
                  {isLastTurn && loading && !messages[messages.length - 1]?.streaming ? (
                    <View style={[styles.messageRow, styles.messageAssistant]}>
                      <View style={styles.bubble}>
                        <ActivityIndicator
                          size="small"
                          color={colors.browseAccent}
                          style={styles.loadingSpinner}
                          accessibilityLabel="Loading"
                        />
                      </View>
                    </View>
                  ) : null}
                  {isLastTurn ? renderError() : null}
                </View>
              )
            })}
          </>
        )}
      </ScrollView>
      <View
        style={[
          styles.inputRow,
          {
            paddingBottom: Math.max(spacing.sm, insets.bottom),
            paddingTop: spacing.sm,
          },
        ]}
      >
        <View style={styles.inputField}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Ask Concierge anything…"
            placeholderTextColor="#9f9fa9"
            multiline
            maxLength={500}
            editable={!loading}
            textAlignVertical="center"
            onSubmitEditing={() => handleSend()}
            blurOnSubmit={false}
            returnKeyType="send"
          />
          <Pressable
            style={[styles.sendBtn, (!input.trim() || loading) && styles.sendBtnDisabled]}
            onPress={() => handleSend()}
            disabled={!input.trim() || loading}
          >
            <Send
              size={18}
              color={!input.trim() || loading ? colors.textMuted : colors.textOnDark}
              strokeWidth={2}
            />
          </Pressable>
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
    gap: spacing.base,
    flex: 1,
    minWidth: 0,
  },
  menuBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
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
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyModalRoot: {
    flex: 1,
    flexDirection: 'row',
  },
  historyBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  historyDrawer: {
    width: 320,
    maxWidth: '88%',
    alignSelf: 'stretch',
    backgroundColor: colors.backgroundElevated,
    borderRightWidth: 1,
    borderRightColor: colors.borderLight,
  },
  historyDrawerHeader: {
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  historyDrawerTitle: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.lg,
    letterSpacing: 1.8,
    color: colors.textPrimary,
  },
  historyEmpty: {
    padding: spacing.base,
    fontSize: fontSizes.sm,
    color: colors.textMuted,
  },
  historyList: { flex: 1 },
  historyListContent: { paddingBottom: spacing['2xl'] },
  historyRowWrap: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottomWidth: 1,
    borderBottomColor: '#f4f4f5',
  },
  historyRow: {
    flex: 1,
    paddingVertical: spacing.md,
    paddingLeft: spacing.base,
    paddingRight: 36,
  },
  historyRowActive: {
    backgroundColor: 'rgba(157, 23, 77, 0.06)',
  },
  historyRowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  historyRowTitle: {
    flex: 1,
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.sm,
    color: colors.textPrimary,
  },
  historyRowDate: {
    fontFamily: fontFamilies.interMedium,
    fontSize: 10,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: '#9f9fa9',
  },
  historyRowPreview: {
    marginTop: spacing.xs,
    fontFamily: fontFamilies.frauncesItalic,
    fontSize: 12,
    lineHeight: 16,
    color: '#71717b',
  },
  historyDelete: {
    position: 'absolute',
    right: 4,
    top: 8,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyDeleteText: {
    fontSize: 20,
    color: colors.error,
    lineHeight: 22,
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
    minHeight: 49,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  promptRowPressed: { backgroundColor: 'rgba(24,24,27,0.03)' },
  promptLabel: {
    flex: 1,
    fontFamily: fontFamilies.interBold,
    fontSize: 12,
    letterSpacing: 1.2,
    color: '#27272a',
  },
  messageRow: { marginBottom: spacing.md },
  messageUser: { alignItems: 'flex-end' },
  messageAssistant: { alignItems: 'flex-start' },
  bubble: {
    maxWidth: '85%',
    padding: spacing.base,
    borderRadius: 14,
  },
  bubbleUser: {
    backgroundColor: colors.browseAccent,
    borderBottomRightRadius: 4,
  },
  bubbleAssistant: {
    backgroundColor: colors.surfaceLight,
    borderBottomLeftRadius: 4,
  },
  bubbleText: { fontSize: fontSizes.base, lineHeight: 22 },
  bubbleTextUser: { color: colors.textOnDark },
  bubbleTextAssistant: { color: colors.textPrimary },
  conciergeVenueLink: {
    color: colors.browseAccent,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  loadingSpinner: { alignSelf: 'flex-start' },
  errorRow: { padding: spacing.md, alignItems: 'flex-start', gap: spacing.sm },
  errorText: { fontSize: fontSizes.sm, color: colors.error },
  retryButton: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.browseAccent,
  },
  retryButtonPressed: { opacity: 0.6 },
  retryButtonText: { fontSize: fontSizes.sm, color: colors.browseAccent, fontWeight: '600' },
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
  sendBtnDisabled: { opacity: 0.42, backgroundColor: colors.border },
})
