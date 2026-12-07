import { useState, useEffect } from 'react'
import { View, DeviceEventEmitter, StyleSheet } from 'react-native'
import { CommonActions, useNavigation } from '@react-navigation/native'
import { Bell } from 'lucide-react-native'
import { useAuth } from '../contexts/AuthContext'
import { getUnseenCount } from '../services/notifications'
import { colors, spacing, touchTarget, pressScale } from '../theme'
import { iconSizes } from '../theme/icons'
import PressableScale from './ui/PressableScale'

const BADGE_REFRESH = 'notification-badge-refresh'

/** Same behavior as TabNavigator HeaderRight — use when the stack header is hidden (Profile-style layout). */
export default function NotificationsBellButton() {
  const navigation = useNavigation()
  const { user } = useAuth()
  const [unseenCount, setUnseenCount] = useState(0)

  useEffect(() => {
    if (!user?.id) return
    const refresh = () => getUnseenCount(user.id).then(setUnseenCount)
    refresh()
    const interval = setInterval(refresh, 15000)
    const sub = DeviceEventEmitter.addListener(BADGE_REFRESH, refresh)
    return () => {
      clearInterval(interval)
      sub.remove()
    }
  }, [user?.id])

  const openNotifications = () => {
    navigation.dispatch(
      CommonActions.navigate({
        name: 'Notifications',
      })
    )
  }

  return (
    <PressableScale
      onPress={openNotifications}
      scaleTo={pressScale.icon}
      dimTo={0.6}
      accessibilityRole="button"
      accessibilityLabel={unseenCount > 0 ? 'Notifications, new' : 'Notifications'}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      style={styles.button}
    >
      <Bell size={iconSizes.header} color={colors.textPrimary} strokeWidth={2} />
      {unseenCount > 0 && <View style={styles.dot} />}
    </PressableScale>
  )
}

const styles = StyleSheet.create({
  button: {
    padding: spacing.sm,
    position: 'relative',
    minWidth: touchTarget.min,
    minHeight: touchTarget.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.browseAccent,
  },
})
