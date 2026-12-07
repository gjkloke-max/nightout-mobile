import { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Image,
  TextInput,
  ActivityIndicator,
} from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, Search } from 'lucide-react-native'
import { useAuth } from '../contexts/AuthContext'
import { useDebounce } from '../hooks/useDebounce'
import { searchUsers } from '../services/userSearch'
import { listSuggestedDmUsers, getOrCreateDirectConversation, displayNameFromProfile } from '../services/messaging'
import { colors, fontFamilies, fontSizes, spacing } from '../theme'
import { pressScale } from '../theme/motion'
import PressableScale from '../components/ui/PressableScale'
import { LoadingState, EmptyState } from '../components/ui/StateViews'

export default function DMNewMessageScreen() {
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const { user } = useAuth()
  const [query, setQuery] = useState('')
  const [suggested, setSuggested] = useState([])
  const [searchResults, setSearchResults] = useState([])
  const [loadingSuggested, setLoadingSuggested] = useState(true)
  const [searchLoading, setSearchLoading] = useState(false)
  const [opening, setOpening] = useState(null)
  const [searchFocused, setSearchFocused] = useState(false)

  const debouncedQuery = useDebounce(query.trim(), 300)
  const isSearching = debouncedQuery.length >= 2

  const loadSuggested = useCallback(() => {
    if (!user?.id) return
    listSuggestedDmUsers(user.id).then(setSuggested).finally(() => setLoadingSuggested(false))
  }, [user?.id])

  useFocusEffect(
    useCallback(() => {
      setLoadingSuggested(true)
      loadSuggested()
    }, [loadSuggested])
  )

  useEffect(() => {
    if (!user?.id || !isSearching) {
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
  }, [user?.id, debouncedQuery, isSearching])

  const openThread = async (otherId) => {
    if (!otherId || opening) return
    setOpening(otherId)
    try {
      const convId = await getOrCreateDirectConversation(otherId)
      navigation.replace('DMConversation', { conversationId: convId })
    } catch (e) {
      console.warn(e)
      setOpening(null)
    }
  }

  const list = isSearching ? searchResults : suggested
  const showSuggested = !isSearching && !loadingSuggested
  const emptySearch = isSearching && !searchLoading && searchResults.length === 0
  const emptySuggested = showSuggested && suggested.length === 0

  const renderItem = ({ item: p }) => {
    const name = displayNameFromProfile(p)
    const initials = name
      .split(/\s+/)
      .map((s) => s[0])
      .join('')
      .slice(0, 2)
      .toUpperCase()
    return (
      <PressableScale
        style={styles.row}
        scaleTo={pressScale.card}
        dimTo={0.9}
        disabled={opening === p.id}
        onPress={() => openThread(p.id)}
        accessibilityRole="button"
        accessibilityLabel={`Message ${name}`}
        accessibilityState={{ busy: opening === p.id }}
      >
        <View style={styles.avatar}>
          {p.avatar_url ? <Image source={{ uri: p.avatar_url }} style={styles.avatarImg} /> : <Text style={styles.avatarText}>{initials}</Text>}
        </View>
        <View style={styles.rowMain}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {opening === p.id ? <ActivityIndicator size="small" color={colors.browseAccent} /> : null}
        </View>
      </PressableScale>
    )
  }

  const listHeader = showSuggested ? <Text style={styles.sectionLabel}>Suggested</Text> : null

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
        <Text style={styles.headerTitle} accessibilityRole="header">
          New message
        </Text>
        <View style={styles.headerBtn} />
      </View>

      <View style={styles.searchSection}>
        <View style={[styles.searchRow, searchFocused && styles.searchRowFocused]}>
          <Search size={18} color={colors.borderInput} strokeWidth={2} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search people…"
            placeholderTextColor={colors.textTag}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            accessibilityLabel="Search people"
          />
        </View>
      </View>

      {/* The states sit at the top of the space under the search line, so the keyboard does not
          cover them. */}
      {loadingSuggested && !isSearching ? (
        <LoadingState style={styles.state} />
      ) : searchLoading ? (
        <LoadingState label="Searching…" style={styles.state} />
      ) : emptySearch ? (
        <EmptyState icon={Search} title="No users found." style={styles.state} />
      ) : emptySuggested ? (
        <EmptyState message="Follow people to see them here, or search by name." style={styles.state} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(u) => u.id}
          renderItem={renderItem}
          ListHeaderComponent={listHeader}
          contentContainerStyle={{ paddingBottom: insets.bottom + spacing['3xl'] }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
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
    // The chevron sits in a 44 pt target; this lines its edge up with the page margin.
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
  searchSection: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  // Same search line as Browse: an icon, the words, a rule underneath.
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderInput,
  },
  searchRowFocused: { borderBottomColor: colors.textPrimary },
  searchInput: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 0,
    fontFamily: fontFamilies.inter,
    fontSize: fontSizes.base,
    color: colors.textPrimary,
  },
  state: { justifyContent: 'flex-start', paddingTop: spacing['3xl'] },
  sectionLabel: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
    fontFamily: fontFamilies.interBold,
    fontSize: fontSizes.meta,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  // One person: a flat row on the page, with a hairline under the name.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.base,
    paddingLeft: spacing.xl,
  },
  avatar: {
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
  avatarImg: { width: '100%', height: '100%' },
  avatarText: { fontFamily: fontFamilies.interSemiBold, fontSize: fontSizes.sm, color: colors.textSecondary },
  rowMain: {
    flex: 1,
    minWidth: 0,
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingRight: spacing.xl,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderInput,
  },
  name: {
    flex: 1,
    fontFamily: fontFamilies.frauncesRegular,
    fontSize: fontSizes.lg,
    lineHeight: 23,
    color: colors.textPrimary,
  },
})
