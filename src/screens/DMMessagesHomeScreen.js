import { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Image,
} from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MessageSquarePlus, ChevronLeft } from 'lucide-react-native'
import { useAuth } from '../contexts/AuthContext'
import { listConversations, displayNameFromProfile } from '../services/messaging'
import { formatDmRelativeTime } from '../utils/dmRelativeTime'
import { formatDmMessagePreview } from '../utils/dmVenueShareMessage'
import { colors, fontFamilies, fontSizes, spacing } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from '../components/ui/PressableScale'
import { LoadingState, EmptyState } from '../components/ui/StateViews'

export default function DMMessagesHomeScreen() {
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(() => {
    if (!user?.id) return
    listConversations(user.id).then(setRows).finally(() => setLoading(false))
  }, [user?.id])

  useFocusEffect(
    useCallback(() => {
      setLoading(true)
      load()
    }, [load])
  )

  useEffect(() => {
    const t = setInterval(load, 20000)
    return () => clearInterval(t)
  }, [load])

  const renderItem = ({ item: row }) => {
    const name = displayNameFromProfile({
      first_name: row.other_first_name,
      last_name: row.other_last_name,
    })
    const initials = name
      .split(/\s+/)
      .map((s) => s[0])
      .join('')
      .slice(0, 2)
      .toUpperCase()
    const unread = row.unread_count > 0
    const preview = formatDmMessagePreview(row.last_message_body || '')
    const time = formatDmRelativeTime(row.last_message_at || row.updated_at)

    return (
      <PressableScale
        style={styles.row}
        scaleTo={pressScale.card}
        dimTo={0.9}
        onPress={() => navigation.navigate('DMConversation', { conversationId: row.conversation_id })}
        accessibilityRole="button"
        accessibilityLabel={[name, unread ? 'unread' : null, preview, time].filter(Boolean).join(', ')}
      >
        <View style={styles.avatar}>
          {row.other_avatar_url ? (
            <Image source={{ uri: row.other_avatar_url }} style={styles.avatarImg} />
          ) : (
            <Text style={styles.avatarText}>{initials}</Text>
          )}
        </View>
        <View style={styles.rowMain}>
          <View style={styles.rowTop}>
            <Text style={[styles.name, unread && styles.nameUnread]} numberOfLines={1}>
              {name}
            </Text>
            <Text style={[styles.time, unread && styles.timeUnread]}>{time}</Text>
          </View>
          <View style={styles.rowBottom}>
            <Text style={[styles.preview, unread ? styles.previewActive : styles.previewMuted]} numberOfLines={1}>
              {preview || '—'}
            </Text>
            {unread ? <View style={styles.dot} /> : null}
          </View>
        </View>
      </PressableScale>
    )
  }

  return (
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
        <Text style={styles.headerTitle} pointerEvents="none" accessibilityRole="header">
          Messages
        </Text>
        <PressableScale
          onPress={() => navigation.navigate('DMNewMessage')}
          style={styles.headerBtn}
          scaleTo={pressScale.icon}
          dimTo={0.6}
          haptic="tap"
          accessibilityRole="button"
          accessibilityLabel="New message"
        >
          <MessageSquarePlus size={22} color={colors.textPrimary} strokeWidth={1.75} />
        </PressableScale>
      </View>

      {/* Coming back to this screen refreshes the list; the spinner is only for the first load,
          so the conversations already on screen do not blink away while it refreshes. */}
      {loading && rows.length === 0 ? (
        <LoadingState />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.conversation_id}
          renderItem={renderItem}
          ListEmptyComponent={
            <EmptyState icon={MessageSquarePlus} title="No messages yet." message="Tap compose to start." />
          }
          contentContainerStyle={
            rows.length === 0 ? styles.emptyList : { paddingBottom: insets.bottom + spacing['3xl'] }
          }
          showsVerticalScrollIndicator={false}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.backgroundCanvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    // The icons sit in 44 pt targets; this lines their edges up with the page margin.
    paddingHorizontal: spacing.xl - 11,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fontFamilies.frauncesSemiBold,
    fontSize: fontSizes['2xl'],
    lineHeight: 28,
    color: colors.textPrimary,
  },
  // One conversation: a flat row on the page, with a hairline under the text column.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.base,
    paddingLeft: spacing.xl,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderInput,
    overflow: 'hidden',
    backgroundColor: colors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontFamily: fontFamilies.interSemiBold, fontSize: fontSizes.sm, color: colors.textSecondary },
  rowMain: {
    flex: 1,
    minWidth: 0,
    minHeight: 76,
    justifyContent: 'center',
    gap: 3,
    paddingVertical: spacing.md,
    paddingRight: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.sm },
  name: {
    flex: 1,
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes.lg,
    lineHeight: 23,
    color: colors.textPrimary,
  },
  nameUnread: { fontFamily: fontFamilies.frauncesSemiBold },
  time: {
    fontFamily: fontFamilies.interMedium,
    fontSize: fontSizes.micro,
    lineHeight: 14,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  timeUnread: { color: colors.browseAccent },
  rowBottom: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  preview: { flex: 1, fontFamily: fontFamilies.inter, fontSize: fontSizes.sm, lineHeight: 20 },
  previewMuted: { color: colors.textSecondary },
  previewActive: { fontFamily: fontFamilies.interMedium, color: colors.textPrimary },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.browseAccent,
  },
  emptyList: { flexGrow: 1 },
})
