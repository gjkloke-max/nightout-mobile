import { useEffect, useRef, useState } from 'react'
import { View, Text, Pressable, StyleSheet, Linking, Animated } from 'react-native'
import { Bookmark, ListPlus, MessageCircle, Send, Navigation, Globe, ChevronDown, ChevronUp } from 'lucide-react-native'
import { colors, fontSizes, fontFamilies, spacing, iconSizes } from '../../theme'
import { pressScale, springs } from '../../theme/motion'
import PressableScale from '../ui/PressableScale'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { haptics } from '../../utils/haptics'
import VenueLocationMiniMap from './VenueLocationMiniMap'
import VenueMenu, { useVenueMenuOutline } from './VenueMenu'
import {
  cleanUrl,
  formatFullAddress,
  isVenueTemporarilyClosed,
  parseVenueHours,
  parseVenueLatLng,
  venueWeekdayName,
} from '../../utils/venueProfileUtils'

/**
 * Opening hours: today's on one line, the whole week behind the round button. Hours typed by hand
 * (not Google's week list) are shown as written.
 */
function VenueHours({ hoursText }) {
  const [open, setOpen] = useState(false)
  const days = parseVenueHours(hoursText)
  if (!days) return <Text style={styles.infoValue}>{hoursText}</Text>

  const today = venueWeekdayName()
  const todayHours = days.find((d) => d.day === today)?.hours
  const Chevron = open ? ChevronUp : ChevronDown

  return (
    <>
      <Pressable
        style={styles.infoRow}
        onPress={() => {
          haptics.selection()
          setOpen((v) => !v)
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={open ? 'Hide hours for the week' : 'Show hours for the week'}
      >
        <Text style={styles.infoValue}>{todayHours ? `Today: ${todayHours.join(', ')}` : 'Hours by day'}</Text>
        <View style={styles.roundBtn}>
          <Chevron size={18} color={colors.textSecondary} strokeWidth={1.75} />
        </View>
      </Pressable>
      {open ? (
        <View style={styles.hoursWeek}>
          {days.map((d) => {
            const isToday = d.day === today
            return (
              <View key={d.day} style={styles.hoursDay}>
                <Text style={[styles.hoursText, isToday && styles.hoursToday]}>{d.day}</Text>
                <View style={styles.hoursDayTimes}>
                  {d.hours.map((h) => (
                    <Text key={h} style={[styles.hoursText, styles.hoursTime, isToday && styles.hoursToday]}>
                      {h}
                    </Text>
                  ))}
                </View>
              </View>
            )
          })}
        </View>
      ) : null}
    </>
  )
}

export default function VenueActionBar({
  venue,
  user,
  onAddToList,
  onReview,
  onSendVenue,
  onToggleFavorite,
  isFavorited,
  togglingFavorite,
  hasUserReview,
  actionsRef,
}) {
  const fullAddress = formatFullAddress(venue)
  const website = venue?.website ? cleanUrl(venue.website) : null
  const latLng = parseVenueLatLng(venue)
  // A temporarily closed venue's usual hours would mislead, and the banner above already says so.
  const hoursText =
    !isVenueTemporarilyClosed(venue) && typeof venue?.hours_of_operation === 'string'
      ? venue.hours_of_operation.trim()
      : ''
  const menu = useVenueMenuOutline(venue?.venue_id ?? null)
  const hasMenu = menu.sections.length > 0

  // The bookmark gives a small pop when the venue becomes saved (not when the page first loads).
  const bookmarkScale = useRef(new Animated.Value(1)).current
  const wasFavorited = useRef(isFavorited)
  const reducedMotion = useReducedMotion()
  useEffect(() => {
    if (isFavorited && !wasFavorited.current && !reducedMotion) {
      bookmarkScale.setValue(0.7)
      Animated.spring(bookmarkScale, { toValue: 1, ...springs.pop, useNativeDriver: true }).start()
    }
    wasFavorited.current = isFavorited
  }, [isFavorited, reducedMotion, bookmarkScale])

  const openWebsite = () => {
    if (website) Linking.openURL(website)
  }

  const openMaps = () => {
    if (fullAddress) {
      Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddress)}`)
    }
  }

  return (
    <View style={styles.container}>
      {user?.id ? (
        // The four actions as one block, so the tour of the app can point at them (src/tour).
        <View ref={actionsRef} collapsable={false}>
          <View style={styles.primaryRow}>
            <PressableScale
              style={styles.btnSave}
              dimTo={1}
              onPress={() => {
                // Felt as the venue is saved; a lighter tick when it is un-saved.
                if (isFavorited) haptics.selection()
                else haptics.success()
                onToggleFavorite?.(venue?.venue_id)
              }}
              disabled={togglingFavorite === venue?.venue_id}
              accessibilityRole="button"
              accessibilityLabel={isFavorited ? 'Saved. Remove from saved venues' : 'Save venue'}
              accessibilityState={{ selected: !!isFavorited }}
            >
              <Animated.View style={{ transform: [{ scale: bookmarkScale }] }}>
                <Bookmark
                  size={iconSizes.xs}
                  color="#fff"
                  fill={isFavorited ? '#fff' : 'transparent'}
                  strokeWidth={2}
                />
              </Animated.View>
              <Text style={styles.btnSaveText}>{isFavorited ? 'Saved' : 'Save'}</Text>
            </PressableScale>
            <PressableScale
              style={styles.btnList}
              haptic="tap"
              onPress={() => onAddToList?.({ id: venue?.venue_id, name: venue?.name })}
              accessibilityRole="button"
              accessibilityLabel="Add to a list"
            >
              <ListPlus size={iconSizes.xs} color={colors.textPrimary} strokeWidth={2} />
              <Text style={styles.btnListText}>List</Text>
            </PressableScale>
          </View>
          <View style={styles.secondaryRow}>
            <PressableScale style={styles.btnMuted} onPress={() => onReview?.()} accessibilityRole="button">
              <MessageCircle size={iconSizes.xs} color={colors.textPrimary} strokeWidth={2} />
              <Text style={styles.btnMutedText}>{hasUserReview ? 'Your review' : 'Review'}</Text>
            </PressableScale>
            <PressableScale
              style={styles.btnMuted}
              haptic="tap"
              onPress={() => onSendVenue?.()}
              accessibilityRole="button"
              accessibilityLabel="Send to a friend"
            >
              <Send size={iconSizes.xs} color={colors.textPrimary} strokeWidth={2} />
              <Text style={styles.btnMutedText}>Send</Text>
            </PressableScale>
          </View>
        </View>
      ) : (
        <Text style={styles.hint}>Sign in to save venues, add to lists, review, and send to friends.</Text>
      )}

      {(fullAddress || hoursText || hasMenu || website) && (
        <View style={styles.infoPanel}>
          {fullAddress ? (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>Location</Text>
              <View style={styles.infoRow}>
                <Text style={styles.infoValue}>{fullAddress}</Text>
                <PressableScale
                  style={styles.roundBtn}
                  scaleTo={pressScale.icon}
                  dimTo={0.7}
                  onPress={openMaps}
                  accessibilityRole="button"
                  accessibilityLabel="Open in maps"
                >
                  <Navigation size={18} color={colors.textSecondary} strokeWidth={1.75} />
                </PressableScale>
              </View>
              {latLng ? (
                <VenueLocationMiniMap lat={latLng.lat} lng={latLng.lng} venueId={venue?.venue_id} />
              ) : null}
            </View>
          ) : null}
          {fullAddress && (hoursText || hasMenu || website) ? <View style={styles.divider} /> : null}
          {hoursText ? (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>Hours</Text>
              <VenueHours hoursText={hoursText} />
            </View>
          ) : null}
          {hoursText && (hasMenu || website) ? <View style={styles.divider} /> : null}
          {hasMenu ? (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>Menu</Text>
              <VenueMenu key={String(venue?.venue_id)} sections={menu.sections} source={menu.source} venueName={venue?.name} />
            </View>
          ) : null}
          {hasMenu && website ? <View style={styles.divider} /> : null}
          {website ? (
            <View style={styles.infoBlock}>
              <Text style={styles.infoLabel}>Website</Text>
              <View style={styles.infoRow}>
                <Pressable
                  onPress={openWebsite}
                  style={({ pressed }) => [styles.websitePress, pressed && styles.pressedDim]}
                  accessibilityRole="link"
                >
                  <Text style={styles.websiteLink}>Visit Official Site</Text>
                </Pressable>
                <PressableScale
                  style={styles.roundBtn}
                  scaleTo={pressScale.icon}
                  dimTo={0.7}
                  onPress={openWebsite}
                  accessibilityRole="button"
                  accessibilityLabel="Open website"
                >
                  <Globe size={18} color={colors.textSecondary} strokeWidth={1.75} />
                </PressableScale>
              </View>
            </View>
          ) : null}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: spacing.xl },
  primaryRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md },
  secondaryRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
  btnSave: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 46,
    backgroundColor: colors.backgroundDark,
  },
  btnSaveText: {
    fontSize: 12,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    color: '#fff',
  },
  btnList: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 46,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.backgroundDark,
  },
  btnListText: {
    fontSize: 12,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    color: colors.textPrimary,
  },
  btnMuted: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 46,
    backgroundColor: colors.surface,
  },
  btnMutedText: {
    fontSize: 12,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1.2,
    color: colors.textPrimary,
  },
  hint: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    marginBottom: spacing.lg,
    lineHeight: 20,
  },
  infoPanel: {
    backgroundColor: '#fdfbf7',
    borderTopWidth: 2,
    borderBottomWidth: 2,
    borderColor: colors.borderLight,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
    marginHorizontal: -spacing.xl,
    marginBottom: spacing.sm,
  },
  infoBlock: { marginBottom: 0 },
  infoLabel: {
    fontSize: 10,
    fontFamily: fontFamilies.interBold,
    letterSpacing: 1,
    color: colors.textTag,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  infoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  infoValue: {
    flex: 1,
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.interMedium,
    color: colors.textPrimary,
    lineHeight: 24,
  },
  websitePress: { flex: 1, minHeight: 44, justifyContent: 'center' },
  pressedDim: { opacity: 0.6 },
  websiteLink: {
    fontSize: fontSizes.base,
    fontFamily: fontFamilies.interMedium,
    color: colors.browseAccent,
    textDecorationLine: 'underline',
  },
  roundBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.backgroundElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: { height: 1, backgroundColor: colors.borderLight, marginVertical: spacing.lg },
  hoursWeek: { marginTop: spacing.md, gap: 6 },
  hoursDay: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.base },
  hoursDayTimes: { flex: 1, alignItems: 'flex-end' },
  hoursText: {
    fontSize: fontSizes.sm,
    fontFamily: fontFamilies.inter,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  hoursTime: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  hoursToday: { fontFamily: fontFamilies.interBold, color: colors.textPrimary },
})
