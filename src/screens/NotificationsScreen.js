import { useState, useEffect, useCallback } from 'react'
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Image,
  ActivityIndicator,
  DeviceEventEmitter,
} from 'react-native'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import { Bell } from 'lucide-react-native'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import {
  getNotificationsForUser,
  markAllAsRead,
  markAsRead,
  markAsSeen,
  deleteNotification,
} from '../services/notifications'
import { navigateFromNotificationMobileLink } from '../services/notificationDeepLink'
import { acceptFollowRequest, denyFollowRequest } from '../services/follows'
import { colors, fontSizes, fontFamilies, spacing } from '../theme'
import PressableScale from '../components/ui/PressableScale'
import FadeInView from '../components/ui/FadeInView'
import { SkeletonBlock } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/StateViews'
import { haptics } from '../utils/haptics'

const BADGE_REFRESH = 'notification-badge-refresh'

const LEGACY_TYPES = {
  follow_request: 'follow_request_received',
  follow_accepted: 'follow_request_accepted',
  follow_denied: 'follow_request_declined',
}

function normalizeType(t) {
  return LEGACY_TYPES[t] || t
}

function getMeta(n) {
  if (n.metadata && typeof n.metadata === 'object') return n.metadata
  return n.payload || {}
}

function isUnread(n) {
  if (n.read_at != null) return false
  if (n.is_read === true) return false
  return true
}

function displayName(p) {
  if (!p) return null
  const parts = [p.first_name, p.last_name].filter(Boolean)
  return parts.length ? parts.join(' ') : null
}

function formatTime(createdAt) {
  if (!createdAt) return ''
  const date = new Date(createdAt)
  const now = new Date()
  const diffMins = Math.floor((now - date) / 60000)
  const diffHours = Math.floor((now - date) / 3600000)
  const diffDays = Math.floor((now - date) / 86400000)
  if (diffMins < 1) return 'Just now'
  if (diffMins < 60) return `${diffMins}m ago`
  if (diffHours < 24) return `${diffHours}h ago`
  if (diffDays < 7) return `${diffDays}d ago`
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function resolveName(profile, payloadName, fallback = 'Someone') {
  const fromProfile = displayName(profile)
  if (fromProfile) return fromProfile
  if (payloadName && payloadName !== 'A user' && payloadName !== 'They') return payloadName
  return fallback
}

const SKELETON_LINE_WIDTHS = ['82%', '64%', '90%', '58%', '76%', '68%']

/** Notification rows while the feed loads: the same shape as the rows that replace them. */
function NotificationsSkeleton() {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading">
      {SKELETON_LINE_WIDTHS.map((width, i) => (
        <View key={i} style={styles.itemRow}>
          <SkeletonBlock style={styles.skeletonAvatar} />
          <View style={styles.textCol}>
            <SkeletonBlock style={[styles.skeletonLine, { width }]} />
            <SkeletonBlock style={styles.skeletonTime} />
          </View>
        </View>
      ))}
    </View>
  )
}

/** Who it is from, what happened and when; a burgundy dot marks one that has not been read. */
function NotificationContent({ avatarUrl, initials, body, time, unread }) {
  return (
    <>
      <View style={styles.avatar}>
        {avatarUrl ? (
          <Image source={{ uri: avatarUrl }} style={styles.avatarImg} />
        ) : (
          <Text style={styles.avatarText}>{initials}</Text>
        )}
      </View>
      <View style={styles.textCol}>
        <Text style={[styles.text, unread ? styles.textUnread : null]}>{body}</Text>
        {time ? <Text style={styles.time}>{time}</Text> : null}
      </View>
      {unread ? <View style={styles.unreadDot} /> : null}
    </>
  )
}

function rowLabel(body, time, unread) {
  return [unread ? 'Unread' : null, body, time].filter(Boolean).join(', ')
}

export default function NotificationsScreen() {
  const navigation = useNavigation()
  const { user } = useAuth()
  const [notifications, setNotifications] = useState([])
  const [actorProfiles, setActorProfiles] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [nextCursor, setNextCursor] = useState(null)
  const [acting, setActing] = useState(null)

  const loadPage = useCallback(
    async (cursor = null, append = false) => {
      if (!user?.id) return
      if (append) setLoadingMore(true)
      else setLoading(true)
      try {
        const { notifications: rows, nextCursor: nc } = await getNotificationsForUser(user.id, {
          limit: 20,
          cursor,
          includeCounts: false,
        })
        setNotifications((prev) => (append ? [...prev, ...(rows || [])] : rows || []))
        setNextCursor(nc)
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [user?.id]
  )

  useFocusEffect(
    useCallback(() => {
      if (!user?.id) return undefined
      let cancelled = false
      ;(async () => {
        // Load feed first — do not await markAsSeen first (RPC can stall and block UI forever).
        void markAsSeen(user.id, null).then(() => {
          if (!cancelled) DeviceEventEmitter.emit(BADGE_REFRESH)
        })
        await loadPage(null, false)
      })()
      return () => {
        cancelled = true
      }
    }, [user?.id, loadPage])
  )

  useEffect(() => {
    if (!notifications.length) return
    const ids = new Set()
    notifications.forEach((n) => {
      const t = normalizeType(n.type)
      const meta = getMeta(n)
      if (t === 'follow_request_received' && (meta.requester_user_id || n.actor_user_id)) {
        ids.add(meta.requester_user_id || n.actor_user_id)
      }
      if (
        (t === 'follow_request_accepted' || t === 'follow_request_declined') &&
        (meta.target_user_id || n.actor_user_id)
      ) {
        ids.add(meta.target_user_id || n.actor_user_id)
      }
      if (n.actor_user_id) ids.add(n.actor_user_id)
    })
    if (ids.size === 0) return
    supabase
      .from('profiles')
      .select('id, first_name, last_name, avatar_url')
      .in('id', [...ids])
      .then(({ data }) => {
        setActorProfiles(Object.fromEntries((data || []).map((p) => [p.id, p])))
      })
  }, [notifications])

  const handleAccept = async (n) => {
    const meta = getMeta(n)
    const rid = meta.requester_user_id || n.actor_user_id
    if (!rid) return
    setActing(n.id)
    try {
      await acceptFollowRequest(user.id, rid)
      await deleteNotification(n.id, user.id)
      haptics.success()
      setNotifications((prev) => prev.filter((x) => x.id !== n.id))
    } finally {
      setActing(null)
    }
  }

  const handleDeny = async (n) => {
    const meta = getMeta(n)
    const rid = meta.requester_user_id || n.actor_user_id
    if (!rid) return
    setActing(n.id)
    try {
      await denyFollowRequest(user.id, rid)
      await deleteNotification(n.id, user.id)
      setNotifications((prev) => prev.filter((x) => x.id !== n.id))
    } finally {
      setActing(null)
    }
  }

  const handleMarkAllRead = async () => {
    if (!user?.id) return
    await markAllAsRead(user.id)
    const now = new Date().toISOString()
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true, read_at: n.read_at || now })))
  }

  const openFriendProfile = (uid) => {
    if (!uid || uid === user?.id) return
    navigation.navigate('FriendProfile', { userId: uid })
  }

  const handleGenericPress = async (n) => {
    if (!user?.id) return
    await markAsRead(n.id, user.id)
    setNotifications((prev) =>
      prev.map((x) => (x.id === n.id ? { ...x, is_read: true, read_at: x.read_at || new Date().toISOString() } : x))
    )
    const navigated = navigateFromNotificationMobileLink(navigation, n.mobile_link)
    if (!navigated && n.actor_user_id) {
      openFriendProfile(n.actor_user_id)
    }
  }

  const renderNotification = ({ item: n }) => {
    const timeStr = formatTime(n.created_at)
    const t = normalizeType(n.type)
    const meta = getMeta(n)
    const unread = isUnread(n)

    if (t === 'follow_request_received') {
      const rid = meta.requester_user_id || n.actor_user_id
      const profile = rid ? actorProfiles[rid] || null : null
      const name = resolveName(profile, meta.requester_name, 'A user')
      const avatarUrl = profile?.avatar_url || meta.requester_avatar_url || null
      const bodyLine = n.body || `${name} wants to follow you.`
      return (
        <View style={[styles.item, unread && styles.itemUnread]}>
          <PressableScale
            style={styles.itemBody}
            scaleTo={1}
            dimTo={0.6}
            onPress={() => rid && openFriendProfile(rid)}
            accessibilityRole="button"
            accessibilityLabel={rowLabel(bodyLine, timeStr, unread)}
          >
            <NotificationContent
              avatarUrl={avatarUrl}
              initials={(name || 'U').slice(0, 2).toUpperCase()}
              body={bodyLine}
              time={timeStr}
              unread={unread}
            />
          </PressableScale>
          <View style={styles.actions}>
            <PressableScale
              style={styles.acceptBtn}
              onPress={() => handleAccept(n)}
              disabled={acting === n.id}
              accessibilityRole="button"
              accessibilityState={{ disabled: acting === n.id, busy: acting === n.id }}
            >
              {acting === n.id ? (
                <ActivityIndicator size="small" color={colors.textOnDark} />
              ) : (
                <Text style={styles.acceptBtnText}>Accept</Text>
              )}
            </PressableScale>
            <PressableScale
              style={styles.denyBtn}
              onPress={() => handleDeny(n)}
              disabled={acting === n.id}
              accessibilityRole="button"
              accessibilityState={{ disabled: acting === n.id }}
            >
              <Text style={styles.denyBtnText}>Deny</Text>
            </PressableScale>
          </View>
        </View>
      )
    }

    if (t === 'follow_request_accepted') {
      const tid = meta.target_user_id || n.actor_user_id
      const profile = tid ? actorProfiles[tid] || null : null
      const name = resolveName(profile, meta.target_name, 'They')
      const avatarUrl = profile?.avatar_url || meta.target_avatar_url || null
      const bodyLine = n.body || `${name} accepted your follow request.`
      return (
        <PressableScale
          style={[styles.itemRow, unread && styles.itemUnread]}
          scaleTo={1}
          dimTo={0.6}
          onPress={() => tid && openFriendProfile(tid)}
          accessibilityRole="button"
          accessibilityLabel={rowLabel(bodyLine, timeStr, unread)}
        >
          <NotificationContent
            avatarUrl={avatarUrl}
            initials={(name || 'T').slice(0, 2).toUpperCase()}
            body={bodyLine}
            time={timeStr}
            unread={unread}
          />
        </PressableScale>
      )
    }

    if (t === 'follow_request_declined') {
      const tid = meta.target_user_id || n.actor_user_id
      const profile = tid ? actorProfiles[tid] || null : null
      const name = resolveName(profile, meta.target_name, 'They')
      const avatarUrl = profile?.avatar_url || meta.target_avatar_url || null
      const bodyLine = n.body || `${name} declined your follow request.`
      return (
        <PressableScale
          style={[styles.itemRow, unread && styles.itemUnread]}
          scaleTo={1}
          dimTo={0.6}
          onPress={() => tid && openFriendProfile(tid)}
          accessibilityRole="button"
          accessibilityLabel={rowLabel(bodyLine, timeStr, unread)}
        >
          <NotificationContent
            avatarUrl={avatarUrl}
            initials={(name || 'T').slice(0, 2).toUpperCase()}
            body={bodyLine}
            time={timeStr}
            unread={unread}
          />
        </PressableScale>
      )
    }

    const aid = n.actor_user_id
    const profile = aid ? actorProfiles[aid] || null : null
    const fallbackName = resolveName(profile, meta.actor_display_name || meta.requester_name, '')
    const avatarUrl = profile?.avatar_url || n.image_url || null
    const bodyLine = n.body || normalizeType(n.type).replace(/_/g, ' ')
    return (
      <PressableScale
        style={[styles.itemRow, unread && styles.itemUnread]}
        scaleTo={1}
        dimTo={0.6}
        onPress={() => handleGenericPress(n)}
        accessibilityRole="button"
        accessibilityLabel={rowLabel(bodyLine, timeStr, unread)}
      >
        <NotificationContent
          avatarUrl={avatarUrl}
          initials={(fallbackName || '?').slice(0, 2).toUpperCase()}
          body={bodyLine}
          time={timeStr}
          unread={unread}
        />
      </PressableScale>
    )
  }

  const unreadCount = notifications.filter((n) => isUnread(n)).length

  const onEndReached = () => {
    if (!nextCursor || loadingMore || loading) return
    loadPage(nextCursor, true)
  }

  return (
    <View style={styles.container}>
      {unreadCount > 0 ? (
        <View style={styles.toolbar}>
          <PressableScale
            style={styles.markAll}
            onPress={handleMarkAllRead}
            haptic="tap"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
          >
            <Text style={styles.markAllText}>Mark all read</Text>
          </PressableScale>
        </View>
      ) : null}
      {loading && notifications.length === 0 ? (
        <NotificationsSkeleton />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="Notifications"
          message="Follow requests, likes, and comments will appear here."
        />
      ) : (
        <FadeInView style={styles.flex}>
          <FlatList
            data={notifications}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderNotification}
            onEndReached={onEndReached}
            onEndReachedThreshold={0.3}
            removeClippedSubviews
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={
              loadingMore ? (
                <View style={styles.footerLoad}>
                  <ActivityIndicator size="small" color={colors.browseAccent} />
                </View>
              ) : null
            }
            contentContainerStyle={styles.scrollContent}
          />
        </FadeInView>
      )}
    </View>
  )
}

/** Avatar width plus the gap beside it: where the text column starts. */
const TEXT_INSET = 44 + spacing.md

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.backgroundCanvas },
  flex: { flex: 1 },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  markAll: { minHeight: 44, justifyContent: 'center' },
  markAllText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.browseAccent,
  },
  scrollContent: { paddingBottom: spacing['3xl'] },
  footerLoad: { padding: spacing.lg, alignItems: 'center' },
  // A follow request: the notification, with its two answers on a line of their own beneath it.
  item: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 68,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  itemUnread: { backgroundColor: 'rgba(157, 23, 77, 0.05)' },
  itemBody: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontSize: 13, fontFamily: fontFamilies.interSemiBold, color: colors.textSecondary },
  textCol: { flex: 1, minWidth: 0, marginLeft: spacing.md },
  text: { fontSize: 15, lineHeight: 21, fontFamily: fontFamilies.inter, color: colors.textPrimary },
  textUnread: { fontFamily: fontFamilies.interMedium },
  time: {
    fontSize: fontSizes.xs,
    lineHeight: 16,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    marginTop: 3,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginLeft: spacing.md,
    backgroundColor: colors.browseAccent,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingLeft: TEXT_INSET,
  },
  acceptBtn: {
    minWidth: 104,
    minHeight: 44,
    paddingHorizontal: spacing.base,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.browseAccent,
    backgroundColor: colors.browseAccent,
  },
  acceptBtnText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textOnDark,
  },
  denyBtn: {
    minWidth: 104,
    minHeight: 44,
    paddingHorizontal: spacing.base,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.textPrimary,
    backgroundColor: colors.backgroundElevated,
  },
  denyBtnText: {
    fontSize: fontSizes.meta,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textPrimary,
  },
  skeletonAvatar: { width: 44, height: 44, borderRadius: 22 },
  skeletonLine: { height: 13 },
  skeletonTime: { height: 9, width: 56, marginTop: spacing.sm },
})
