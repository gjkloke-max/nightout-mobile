import { useEffect, useState } from 'react'
import {
  View,
  Text,
  Modal,
  TextInput,
  FlatList,
  Image,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X, Search, Send } from 'lucide-react-native'
import { useAuth } from '../../contexts/AuthContext'
import { useDebounce } from '../../hooks/useDebounce'
import { searchUsers } from '../../services/userSearch'
import {
  listSuggestedDmUsers,
  getOrCreateDirectConversation,
  sendMessage,
  displayNameFromProfile,
  formatDmHandle,
} from '../../services/messaging'
import DmVenueShareCard from '../dm/DmVenueShareCard'
import { buildVenueShareSnapshot, serializeVenueShareDm } from '../../utils/dmVenueShareMessage'
import { colors, fontFamilies, fontSizes, spacing } from '../../theme'
import { pressScale } from '../../theme/motion'
import PressableScale from '../ui/PressableScale'
import { LoadingState, EmptyState, ErrorNotice } from '../ui/StateViews'
import { haptics } from '../../utils/haptics'

function profileRowHandle(p) {
  const u = (p?.username || '').trim()
  if (u) return u.startsWith('@') ? u : `@${u}`
  return formatDmHandle(p) || ''
}

function profileInitials(p) {
  const n = displayNameFromProfile(p)
  return n
    .split(/\s+/)
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export default function VenueDmShareModal({ visible, venue, onClose, navigation }) {
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const [query, setQuery] = useState('')
  const [suggested, setSuggested] = useState([])
  const [searchResults, setSearchResults] = useState([])
  const [loadingSuggested, setLoadingSuggested] = useState(true)
  const [searchLoading, setSearchLoading] = useState(false)
  const [recipient, setRecipient] = useState(null)
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)
  // Which field has the cursor, for its border only.
  const [focusedField, setFocusedField] = useState(null)

  const debouncedQuery = useDebounce(query.trim(), 300)
  const isSearching = debouncedQuery.length >= 2
  const venueName = venue?.name || 'this place'

  useEffect(() => {
    if (!visible || !user?.id) return
    setQuery('')
    setRecipient(null)
    setNote('')
    setError(null)
    setLoadingSuggested(true)
    listSuggestedDmUsers(user.id).then(setSuggested).finally(() => setLoadingSuggested(false))
  }, [visible, user?.id])

  useEffect(() => {
    if (!visible || !user?.id || !isSearching) {
      setSearchResults([])
      setSearchLoading(false)
      return
    }
    let cancelled = false
    setSearchLoading(true)
    searchUsers(user.id, debouncedQuery)
      .then((data) => {
        if (!cancelled) setSearchResults(data || [])
      })
      .finally(() => {
        if (!cancelled) setSearchLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [visible, user?.id, debouncedQuery, isSearching])

  const pickRecipient = (p) => {
    setRecipient(p)
    setQuery('')
    setSearchResults([])
    setError(null)
  }

  const handleSend = async () => {
    if (!recipient?.id || sending || !venue?.venue_id) return
    setSending(true)
    setError(null)
    try {
      const body = serializeVenueShareDm(venue, note)
      const convId = await getOrCreateDirectConversation(recipient.id)
      await sendMessage(convId, body)
      haptics.success()
      onClose?.()
      navigation?.navigate?.('DMConversation', { conversationId: convId })
    } catch (e) {
      setError(e?.message || 'Could not send')
    } finally {
      setSending(false)
    }
  }

  const list = isSearching ? searchResults : suggested
  const snapshot = buildVenueShareSnapshot(venue)

  const renderFriendRow = ({ item }) => (
    <PressableScale
      style={styles.friendRow}
      scaleTo={pressScale.card}
      dimTo={0.9}
      haptic="selection"
      onPress={() => pickRecipient(item)}
      accessibilityRole="button"
      accessibilityLabel={`Send to ${displayNameFromProfile(item)}`}
    >
      <View style={styles.friendAvatar}>
        {item.avatar_url ? (
          <Image source={{ uri: item.avatar_url }} style={styles.friendAvatarImg} />
        ) : (
          <Text style={styles.friendAvatarTxt}>{profileInitials(item)}</Text>
        )}
      </View>
      <View style={styles.friendMain}>
        <View style={styles.friendText}>
          <Text style={styles.friendName} numberOfLines={1}>
            {displayNameFromProfile(item)}
          </Text>
          {profileRowHandle(item) ? (
            <Text style={styles.friendHandle} numberOfLines={1}>
              {profileRowHandle(item)}
            </Text>
          ) : null}
        </View>
        <Send size={16} color={colors.textSecondary} strokeWidth={1.75} />
      </View>
    </PressableScale>
  )

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[
          styles.root,
          {
            // On iOS this is a page sheet, which already starts below the status bar.
            paddingTop: Platform.OS === 'ios' ? 0 : insets.top,
            paddingBottom: recipient ? 0 : Math.max(spacing.md, insets.bottom),
          },
        ]}
        behavior="padding"
      >
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title} accessibilityRole="header">
              Send to Friend
            </Text>
            <Text style={styles.subtitle} numberOfLines={2}>
              Share {venueName} with your friends
            </Text>
          </View>
          <PressableScale
            onPress={onClose}
            style={styles.closeBtn}
            scaleTo={pressScale.icon}
            dimTo={0.6}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <X size={20} color={colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        </View>

        {!recipient ? (
          <>
            <View style={styles.searchBlock}>
              <View style={[styles.searchInner, focusedField === 'search' && styles.searchInnerFocused]}>
                <Search size={18} color={colors.borderInput} strokeWidth={2} />
                <TextInput
                  style={styles.searchInput}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search friends..."
                  placeholderTextColor={colors.textTag}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="search"
                  onFocus={() => setFocusedField('search')}
                  onBlur={() => setFocusedField((f) => (f === 'search' ? null : f))}
                  accessibilityLabel="Search friends"
                />
              </View>
            </View>
            {loadingSuggested || searchLoading ? (
              <LoadingState style={styles.state} />
            ) : (
              <FlatList
                data={list}
                keyExtractor={(item) => item.id}
                style={styles.friendList}
                contentContainerStyle={styles.friendListContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
                ListEmptyComponent={
                  <EmptyState
                    icon={isSearching ? Search : undefined}
                    title={isSearching ? 'No users found.' : 'No suggested people yet.'}
                    style={styles.state}
                  />
                }
                renderItem={renderFriendRow}
              />
            )}
          </>
        ) : (
          <>
            <ScrollView
              style={styles.composeScroll}
              contentContainerStyle={styles.composeScrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.recipientCard}>
                <View style={styles.recipientAvatar}>
                  {recipient.avatar_url ? (
                    <Image source={{ uri: recipient.avatar_url }} style={styles.recipientAvatarImg} />
                  ) : (
                    <Text style={styles.recipientAvatarTxt}>{profileInitials(recipient)}</Text>
                  )}
                </View>
                <View style={styles.recipientMeta}>
                  <Text style={styles.recipientLabel}>Sending to</Text>
                  <Text style={styles.recipientName} numberOfLines={1}>
                    {displayNameFromProfile(recipient)}
                  </Text>
                </View>
                <PressableScale
                  style={styles.changeBtn}
                  onPress={() => setRecipient(null)}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text style={styles.change}>Change</Text>
                </PressableScale>
              </View>

              {snapshot ? <DmVenueShareCard snapshot={snapshot} variant="sheet" /> : null}

              <View style={styles.messageBlock}>
                <Text style={styles.messageLabel}>Add a message (optional)</Text>
                <TextInput
                  style={[styles.note, focusedField === 'note' && styles.noteFocused]}
                  value={note}
                  onChangeText={setNote}
                  placeholder="Say something about this place..."
                  placeholderTextColor={colors.textTag}
                  multiline
                  textAlignVertical="top"
                  onFocus={() => setFocusedField('note')}
                  onBlur={() => setFocusedField((f) => (f === 'note' ? null : f))}
                />
              </View>
              <ErrorNotice message={error} />
            </ScrollView>

            <View style={[styles.footer, { paddingBottom: Math.max(spacing.base, insets.bottom) }]}>
              <PressableScale style={styles.backBtn} onPress={() => setRecipient(null)} accessibilityRole="button">
                <Text style={styles.backBtnText}>Back</Text>
              </PressableScale>
              <PressableScale
                style={styles.sendBtn}
                dimTo={1}
                haptic="tap"
                onPress={handleSend}
                disabled={sending}
                accessibilityRole="button"
                accessibilityState={{ disabled: sending, busy: sending }}
              >
                <Send size={14} color={colors.textOnDark} strokeWidth={2} />
                <Text style={styles.sendBtnText}>{sending ? 'Sending…' : 'Send'}</Text>
              </PressableScale>
            </View>
          </>
        )}
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.backgroundCanvas,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: spacing.xl,
    // The 20 pt cross sits in a 44 pt target; this lines its edge up with the page margin.
    paddingRight: spacing.xl - 12,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    paddingTop: spacing.sm,
    paddingRight: spacing.sm,
  },
  title: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: 22,
    lineHeight: 28,
    color: colors.textPrimary,
  },
  subtitle: {
    marginTop: 2,
    fontFamily: fontFamilies.frauncesItalic,
    fontSize: 15,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  searchBlock: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  // Same search line as Browse: an icon, the words, a rule underneath.
  searchInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderInput,
  },
  searchInnerFocused: { borderBottomColor: colors.textPrimary },
  searchInput: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 0,
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.base,
    color: colors.textPrimary,
  },
  state: { justifyContent: 'flex-start', paddingTop: spacing['3xl'] },
  friendList: { flex: 1 },
  friendListContent: {
    paddingBottom: spacing.xl,
    flexGrow: 1,
  },
  // One person: a flat row on the page, with a hairline under the name.
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.base,
    paddingLeft: spacing.xl,
  },
  friendAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
    overflow: 'hidden',
    backgroundColor: colors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendAvatarImg: { width: '100%', height: '100%' },
  friendAvatarTxt: {
    fontFamily: fontFamilies.interSemiBold,
    fontSize: fontSizes.sm,
    color: colors.textSecondary,
  },
  friendMain: {
    flex: 1,
    minWidth: 0,
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingRight: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  friendText: { flex: 1, minWidth: 0 },
  friendName: {
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes.lg,
    lineHeight: 23,
    color: colors.textPrimary,
  },
  friendHandle: {
    marginTop: 1,
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.xs,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  composeScroll: { flex: 1 },
  composeScrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
    gap: spacing.lg,
  },
  // Who it is going to: a plain line with a rule under it, not a box.
  recipientCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 64,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  recipientAvatar: {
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
  recipientAvatarImg: { width: '100%', height: '100%' },
  recipientAvatarTxt: {
    fontFamily: fontFamilies.interSemiBold,
    fontSize: fontSizes.xs,
    color: colors.textSecondary,
  },
  recipientMeta: { flex: 1, minWidth: 0 },
  recipientLabel: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.micro,
    lineHeight: 14,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  recipientName: {
    marginTop: 2,
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes.lg,
    lineHeight: 23,
    color: colors.textPrimary,
  },
  changeBtn: { minHeight: 44, justifyContent: 'center', paddingLeft: spacing.sm },
  change: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.browseAccent,
  },
  messageBlock: { gap: spacing.sm },
  messageLabel: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    lineHeight: 15,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  note: {
    minHeight: 104,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderInput,
    backgroundColor: colors.backgroundElevated,
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.base,
    lineHeight: 22,
    color: colors.textPrimary,
  },
  noteFocused: { borderColor: colors.textPrimary },
  // The actions stay put at the foot of the sheet, above the keyboard and the home indicator.
  footer: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderInput,
  },
  backBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderInput,
    backgroundColor: colors.backgroundElevated,
  },
  backBtnText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.xs,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textPrimary,
  },
  sendBtn: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.browseAccent,
  },
  sendBtnText: {
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.xs,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
})
