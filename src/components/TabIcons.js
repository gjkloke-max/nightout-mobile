import React from 'react'
import { View } from 'react-native'
import { Compass, MessageCircle, Users, User } from 'lucide-react-native'
import { iconSizes } from '../theme/icons'
import { useTourTarget } from '../tour/TourContext'

const ICON_SIZE = iconSizes.nav

export function TabIcon({ label, focused, color }) {
  // The tour points at a tab by its icon.
  const tourTarget = useTourTarget(`tab:${label}`)
  return (
    <View ref={tourTarget} collapsable={false}>
      <TabGlyph label={label} color={color} />
    </View>
  )
}

function TabGlyph({ label, color }) {
  const iconProps = { size: ICON_SIZE, color, strokeWidth: 2 }

  switch (label) {
    case 'Browse':
      return <Compass {...iconProps} />
    case 'Chat':
      return <MessageCircle {...iconProps} />
    case 'Social':
      return <Users {...iconProps} />
    case 'Profile':
      return <User {...iconProps} />
    default:
      return null
  }
}
