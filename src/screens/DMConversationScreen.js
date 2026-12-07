import { useCallback, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Image,
  Keyboard,
  Alert,
} from 'react-native'
import { useNavigation, useRoute } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, Send, MoreVertical } from 'lucide-react-native'
import ReportContentModal from '../components/ReportContentModal'
import { REPORT_CONTENT_TYPE } from '../services/contentReports'
import { blockUser } from '../services/userBlocks'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import {
  fetchMessages,
  sendMessage,
  markConversationRead,
  subscribeToConversationMessages,
  displayNameFromProfile,
  formatDmHandle,
} from '../services/messaging'
import { formatMessageTimestamp } from '../utils/dmRelativeTime'
import { parseVenueShareDm } from '../utils/dmVenueShareMessage'
import DmVenueShareCard from '../components/dm/DmVenueShareCard'
import { colors, fontFamilies, fontSizes, spacing } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from '../components/ui/PressableScale'
import { EmptyState } from '../components/ui/StateViews'
import { haptics } from '../utils/haptics'

export default function DMConversationScreen() {
  const navigation = useNavigation()
  const route = useRoute()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const conversationId = route.params?.conversationId
  const [peer, setPeer] = useState({ name: 'Messages', handle: '', avatarUrl: null })
  const [peerUserId, setPeerUserId] = useState(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [keyboardVisible, setKeyboardVisible] = useState(false)
  const [inputFocused, setInputFocused] = useState(false)
  const scrollRef = useRef(null)

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const showSub = Keyboard.addListener(showEvt, () => setKeyboardVisible(true))
    const hideSub = Keyboard.addListener(hideEvt, () => setKeyboardVisible(false))
    return () => {
      showSub.remove()
      hideSub.remove()
    }
  }, [])

  const scrollToBottom = () => {
    scrollRef.current?.scrollToEnd?.({ animated: true })
  }

  const loadPeerProfile = useCallback(async () => {
    if (!user?.id || !conversationId) return
    const { data: parts } = await supabase
      .from('dm_conversation_participants')
      .select('user_id')
      .eq('conversation_id', conversationId)
    const otherId = (parts || []).map((p) => p.user_id).find((id) => id !== user.id)
    if (!otherId) {
      setPeerUserId(null)
      return
    }
    setPeerUserId(otherId)
    const { data: prof } = await supabase
      .from('profiles')
      .select('first_name, last_name, avatar_url')
      .eq('id', otherId)
      .maybeSingle()
    setPeer({
      name: displayNameFromProfile(prof),
      handle: formatDmHandle(prof),
      avatarUrl: prof?.avatar_url || null,
    })
  }, [conversationId, user?.id])

  const loadMessages = useCallback(async () => {
    if (!conversationId) return
    const rows = await fetchMessages(conversationId, 200)
    setMessages(rows)
    setTimeout(scrollToBottom, 80)
  }, [conversationId])

  useEffect(() => {
    if (!user?.id || !conversationId) return
    loadPeerProfile()
    loadMessages()
    markConversationRead(conversationId, user.id)

    const unsub = subscribeToConversationMessages(conversationId, (row) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === row.id)) return prev
        return [...prev, row]
      })
      if (row.sender_user_id !== user.id) {
        markConversationRead(conversationId, user.id)
      }
      setTimeout(scrollToBottom, 80)
    })
    return () => unsub()
  }, [conversationId, user?.id, loadMessages, loadPeerProfile])

  const openPeerProfile = useCallback(() => {
    if (!peerUserId) return
    navigation.navigate('FriendProfile', { userId: peerUserId })
  }, [navigation, peerUserId])

  const openVenueFromDm = useCallback(
    (venueId) => {
      const id = venueId != null ? String(venueId) : ''
      if (!id) return
      navigation.navigate('VenueProfile', { venueId: id })
    },
    [navigation]
  )

  const onSend = async () => {
    const text = input.trim()
    if (!text || !conversationId || sending) return
    setSending(true)
    const tempId = `temp-${Date.now()}`
    const optimistic = {
      id: tempId,
      sender_user_id: user.id,
      body: text,
      created_at: new Date().toISOString(),
    }
    setMessages((prev) => [...prev, optimistic])
    setInput('')
    setTimeout(scrollToBottom, 40)

    try {
      const saved = await sendMessage(conversationId, text)
      setMessages((prev) => prev.map((m) => (m.id === tempId ? saved : m)))
    } catch (e) {
      console.warn(e)
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
    } finally {
      setSending(false)
    }
  }

  // Sending from the keyboard or the button: the same onSend, with a tap the finger can feel when
  // there is something to send.
  const submitComposer = () => {
    if (input.trim() && conversationId && !sending) haptics.tap()
    onSend()
  }

  // Guideline 1.2: a conversation must offer a way out. Block is confirmed because it is
  // bidirectional and hides the thread for both people -- see migrations/dm_blocking.sql.
  const openConversationOptions = () => {
    if (!peerUserId) return
    Alert.alert(peer.name || 'Conversation', undefined, [
      { text: 'Report conversation', onPress: () => setReportOpen(true) },
      {
        text: 'Block this person',
        style: 'destructive',
        onPress: () =>
          Alert.alert(
            'Block this person?',
            'You will no longer see each other, and this conversation disappears for both of you. You can undo this from their profile.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Block',
                style: 'destructive',
                onPress: async () => {
                  const { error } = await blockUser(peerUserId)
                  if (error) Alert.alert('Could not block', error.message)
                  else navigation.goBack()
                },
              },
            ],
          ),
      },
      { text: 'Cancel', style: 'cancel' },
    ])
  }

  const peerInitials = peer.name
    .split(/\s+/)
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  const canSend = Boolean(input.trim()) && !sending

  if (!user) return null

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      <View style={[styles.container, { paddingTop: Math.max(spacing.lg, insets.top) }]}>
        <View style={styles.header}>
          <PressableScale
            onPress={() => navigation.goBack()}
            style={styles.headerBtn}
            scaleTo={pressScale.icon}
            dimTo={0.6}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <ChevronLeft size={24} color={colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
          <View style={styles.headerPeer}>
            <PressableScale
              onPress={openPeerProfile}
              disabled={!peerUserId}
              style={styles.headerAvatar}
              scaleTo={pressScale.icon}
              dimTo={0.75}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={`Open profile for ${peer.name}`}
            >
              {peer.avatarUrl ? (
                <Image source={{ uri: peer.avatarUrl }} style={styles.headerAvatarImg} />
              ) : (
                <Text style={styles.headerAvatarText}>{peerInitials}</Text>
              )}
            </PressableScale>
            <View style={styles.headerText}>
              <PressableScale
                onPress={openPeerProfile}
                disabled={!peerUserId}
                scaleTo={1}
                dimTo={0.75}
                hitSlop={{ top: 10, bottom: peer.handle ? 0 : 10 }}
                accessibilityRole="button"
                accessibilityLabel={`Open profile for ${peer.name}`}
              >
                <Text style={styles.headerName} numberOfLines={1}>
                  {peer.name}
                </Text>
              </PressableScale>
              {peer.handle ? (
                <PressableScale
                  onPress={openPeerProfile}
                  disabled={!peerUserId}
                  style={styles.headerHandlePress}
                  scaleTo={1}
                  dimTo={0.75}
                  hitSlop={{ bottom: 10 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Open profile for ${peer.handle}`}
                >
                  <Text style={styles.headerHandle} numberOfLines={1}>
                    {peer.handle}
                  </Text>
                </PressableScale>
              ) : null}
            </View>
          </View>
          <PressableScale
            style={styles.headerBtn}
            scaleTo={pressScale.icon}
            dimTo={0.6}
            haptic="tap"
            accessibilityRole="button"
            accessibilityLabel="Conversation options"
            onPress={openConversationOptions}
            disabled={!peerUserId}
          >
            <MoreVertical size={20} color={colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          onContentSizeChange={scrollToBottom}
        >
          {messages.length === 0 ? (
            <EmptyState title="No messages yet." message="Say hello below." />
          ) : (
            messages.map((m) => {
              const sent = m.sender_user_id === user.id
              const share = parseVenueShareDm(m.body || '')
              if (share) {
                return (
                  <View key={m.id} style={[styles.messageRow, sent ? styles.messageSent : styles.messageRecv]}>
                    <DmVenueShareCard
                      variant="thread"
                      snapshot={share.snapshot}
                      onPress={() => openVenueFromDm(share.snapshot.venueId)}
                      style={styles.venueShareCard}
                    />
                    {share.caption ? (
                      <View style={[styles.bubble, styles.venueShareCaption, sent ? styles.bubbleSent : styles.bubbleRecv]}>
                        <Text style={[styles.bubbleBody, sent ? styles.bubbleBodySent : styles.bubbleBodyRecv]}>
                          {share.caption}
                        </Text>
                      </View>
                    ) : null}
                    <Text style={styles.bubbleTime}>{formatMessageTimestamp(m.created_at)}</Text>
                  </View>
                )
              }
              return (
                <View key={m.id} style={[styles.messageRow, sent ? styles.messageSent : styles.messageRecv]}>
                  <View style={[styles.bubble, sent ? styles.bubbleSent : styles.bubbleRecv]}>
                    <Text style={[styles.bubbleBody, sent ? styles.bubbleBodySent : styles.bubbleBodyRecv]}>{m.body}</Text>
                  </View>
                  <Text style={styles.bubbleTime}>{formatMessageTimestamp(m.created_at)}</Text>
                </View>
              )
            })
          )}
        </ScrollView>

        {/* The same composer as the Concierge: one field, the send button inside it. */}
        <View
          style={[
            styles.inputWrap,
            {
              paddingBottom: keyboardVisible ? spacing.sm : Math.max(spacing.sm, insets.bottom),
            },
          ]}
        >
          <View style={[styles.inputRow, inputFocused && styles.inputRowFocused]}>
            <TextInput
              style={styles.input}
              value={input}
              onChangeText={setInput}
              placeholder="Message…"
              placeholderTextColor={colors.textTag}
              maxLength={8000}
              onSubmitEditing={submitComposer}
              returnKeyType="send"
              blurOnSubmit={false}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              accessibilityLabel={`Message to ${peer.name}`}
            />
            <PressableScale
              style={[styles.sendIconBtn, !canSend && styles.sendIconBtnDisabled]}
              scaleTo={pressScale.icon}
              dimTo={1}
              onPress={submitComposer}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              accessibilityState={{ disabled: !canSend }}
            >
              <Send size={18} color={canSend ? colors.textOnDark : colors.textMuted} strokeWidth={2} />
            </PressableScale>
          </View>
        </View>
      </View>

      <ReportContentModal
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
        contentType={REPORT_CONTENT_TYPE.MESSAGE}
        contentId={conversationId}
        reportedUserId={peerUserId}
        title="Report conversation"
        onAlsoBlock={async () => {
          const { error } = await blockUser(peerUserId)
          if (error) Alert.alert('Could not block', error.message)
        }}
        onReported={({ blocked }) => {
          // Either way the thread is handled; leaving the screen avoids sitting in a conversation
          // that is now hidden for both people.
          if (blocked) navigation.goBack()
        }}
      />
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: colors.backgroundCanvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 56,
    // The icons sit in 44 pt targets; this lines their edges up with the page margin.
    paddingHorizontal: spacing.xl - 11,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerPeer: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minWidth: 0 },
  headerAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
    overflow: 'hidden',
    backgroundColor: colors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerHandlePress: { alignSelf: 'flex-start' },
  headerAvatarImg: { width: '100%', height: '100%' },
  headerAvatarText: { fontFamily: fontFamilies.interSemiBold, fontSize: fontSizes.sm, color: colors.textSecondary },
  headerText: { flex: 1, minWidth: 0 },
  headerName: {
    fontFamily: fontFamilies.frauncesSemiBold,
    fontSize: fontSizes.lg,
    lineHeight: 23,
    color: colors.textPrimary,
  },
  headerHandle: {
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.xs,
    lineHeight: 16,
    color: colors.textSecondary,
    marginTop: 1,
  },
  scroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
    flexGrow: 1,
  },
  /* Full width so %-sized venue cards resolve against the thread, not shrink-wrapped text */
  messageRow: { width: '100%', marginBottom: spacing.md },
  messageSent: { alignItems: 'flex-end' },
  messageRecv: { alignItems: 'flex-start' },
  bubble: {
    maxWidth: '85%',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
  },
  // What you said: the same burgundy block as in the Concierge, set to the right.
  bubbleSent: { backgroundColor: colors.browseAccent, borderBottomRightRadius: 3 },
  // What they said: a light tint, set to the left.
  bubbleRecv: { backgroundColor: colors.backgroundMuted, borderBottomLeftRadius: 3 },
  bubbleBody: { fontFamily: fontFamilies.inter, fontSize: fontSizes.base, lineHeight: 22 },
  bubbleBodySent: { color: colors.textOnDark },
  bubbleBodyRecv: { color: colors.textPrimary },
  // The time sits under the bubble as a small quiet label, on the side the message is on.
  bubbleTime: {
    marginTop: spacing.xs,
    marginHorizontal: 2,
    fontFamily: fontFamilies.inter,
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 0.2,
    color: colors.textSecondary,
  },
  venueShareCard: { width: '86%' },
  venueShareCaption: { marginTop: spacing.xs + 2 },
  inputWrap: {
    flexShrink: 0,
    backgroundColor: colors.backgroundCanvas,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderLight,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: 48,
    gap: spacing.sm,
    backgroundColor: colors.backgroundElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderInput,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 5,
  },
  inputRowFocused: { borderColor: colors.textSecondary },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    paddingVertical: 10,
    paddingHorizontal: 2,
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.base,
    lineHeight: 22,
    color: colors.textPrimary,
  },
  sendIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.textPrimary,
    marginBottom: 2,
  },
  sendIconBtnDisabled: { backgroundColor: colors.backgroundMuted },
})
