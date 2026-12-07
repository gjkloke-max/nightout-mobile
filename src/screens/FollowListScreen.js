import { useState, useEffect, useCallback } from 'react'
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Image,
} from 'react-native'
import { useNavigation, useRoute } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, Users } from 'lucide-react-native'
import { useAuth } from '../contexts/AuthContext'
import { getFollowers, getFollowing } from '../services/follows'
import { colors, fontSizes, fontFamilies, spacing, pressScale } from '../theme'
import PressableScale from '../components/ui/PressableScale'
import FadeInView from '../components/ui/FadeInView'
import { SkeletonBlock } from '../components/ui/Skeleton'
import { EmptyState } from '../components/ui/StateViews'

function displayName(p) {
  if (!p) return 'Anonymous'
  const parts = [p.first_name, p.last_name].filter(Boolean)
  return parts.length ? parts.join(' ') : 'Anonymous'
}

const SKELETON_NAME_WIDTHS = ['46%', '58%', '38%', '52%', '44%', '60%', '40%']

/** People rows while the list loads: the same shape as the rows that replace them. */
function PeopleSkeleton() {
  return (
    <View style={styles.listPad} accessibilityRole="progressbar" accessibilityLabel="Loading">
      {SKELETON_NAME_WIDTHS.map((width, i) => (
        <View key={i} style={styles.row}>
          <SkeletonBlock style={styles.skeletonAvatar} />
          <SkeletonBlock style={[styles.skeletonName, { width }]} />
        </View>
      ))}
    </View>
  )
}

export default function FollowListScreen() {
  const navigation = useNavigation()
  const route = useRoute()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const userId = route.params?.userId
  const mode = route.params?.mode === 'following' ? 'following' : 'followers'

  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    try {
      const data = mode === 'following' ? await getFollowing(userId, 200) : await getFollowers(userId, 200)
      setRows(data || [])
    } catch (e) {
      console.error(e)
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [userId, mode])

  useEffect(() => {
    load()
  }, [load])

  const title = mode === 'following' ? 'Following' : 'Followers'

  const openProfile = (uid) => {
    if (!uid || uid === user?.id) {
      navigation.navigate('MainTabs', { screen: 'Profile' })
      return
    }
    navigation.navigate('FriendProfile', { userId: uid })
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <View style={styles.headerSide}>
          <PressableScale
            style={styles.backBtn}
            onPress={() => navigation.goBack()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <ChevronLeft size={22} color={colors.textPrimary} strokeWidth={2} />
            <Text style={styles.backText}>BACK</Text>
          </PressableScale>
        </View>
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        <View style={styles.headerSide} />
      </View>
      {loading ? (
        <PeopleSkeleton />
      ) : (
        <FadeInView style={styles.flex}>
          <FlatList
            data={rows}
            keyExtractor={(item) => String(item.userId)}
            contentContainerStyle={[
              styles.listPad,
              rows.length === 0 ? styles.listEmpty : null,
              { paddingBottom: insets.bottom + spacing['2xl'] },
            ]}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={<EmptyState icon={Users} message="No users yet." />}
            renderItem={({ item }) => (
              <PressableScale
                style={styles.row}
                scaleTo={pressScale.card}
                dimTo={0.9}
                onPress={() => openProfile(item.userId)}
                accessibilityRole="button"
                accessibilityLabel={displayName(item.profile)}
              >
                <View style={styles.avatar}>
                  {item.profile?.avatar_url ? (
                    <Image source={{ uri: item.profile.avatar_url }} style={styles.avatarImg} />
                  ) : (
                    <Text style={styles.avatarText}>{displayName(item.profile).slice(0, 2).toUpperCase()}</Text>
                  )}
                </View>
                <Text style={styles.name} numberOfLines={1}>
                  {displayName(item.profile)}
                </Text>
              </PressableScale>
            )}
          />
        </FadeInView>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.backgroundCanvas },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  // Equal space either side keeps the title in the middle whatever the back button's width.
  headerSide: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  // The chevron's own margin is pulled back so its stroke sits on the screen's side padding.
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, marginLeft: -6 },
  backText: {
    fontSize: fontSizes.xs,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    color: colors.textPrimary,
  },
  title: {
    fontSize: fontSizes.lg,
    lineHeight: 24,
    fontFamily: fontFamilies.frauncesSemiBold,
    color: colors.textPrimary,
  },
  listPad: { paddingHorizontal: spacing.xl },
  listEmpty: { flexGrow: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 68,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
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
  name: {
    flex: 1,
    fontSize: fontSizes.lg,
    lineHeight: 24,
    fontFamily: fontFamilies.frauncesRegular,
    color: colors.textPrimary,
  },
  skeletonAvatar: { width: 44, height: 44, borderRadius: 22 },
  skeletonName: { height: 16 },
})
