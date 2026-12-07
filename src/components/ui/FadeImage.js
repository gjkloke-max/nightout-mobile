import { useRef, useState } from 'react'
import { Animated, StyleSheet, View } from 'react-native'
import { Image as ImageIcon } from 'lucide-react-native'
import { colors } from '../../theme'
import { durations, easings } from '../../theme/motion'

/**
 * A photograph that fades in over a quiet placeholder instead of snapping into an empty box.
 * With no address, or when the picture fails to load, the placeholder stays, with a small mark.
 *
 * `style` sizes the frame (width, height or aspectRatio, radius). The picture always fills it.
 */
export default function FadeImage({ uri, style, iconSize = 22, resizeMode = 'cover', accessibilityLabel, children }) {
  const opacity = useRef(new Animated.Value(0)).current
  const [failed, setFailed] = useState(false)
  const show = Boolean(uri) && !failed

  return (
    <View style={[styles.frame, style]} accessibilityLabel={accessibilityLabel}>
      {show ? null : <ImageIcon size={iconSize} color={colors.textMuted} strokeWidth={1.5} />}
      {show ? (
        <Animated.Image
          source={{ uri }}
          resizeMode={resizeMode}
          style={[StyleSheet.absoluteFill, styles.fill, { opacity }]}
          onLoad={() =>
            Animated.timing(opacity, { toValue: 1, duration: durations.base, easing: easings.out, useNativeDriver: true }).start()
          }
          onError={() => setFailed(true)}
        />
      ) : null}
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: {
    backgroundColor: colors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fill: { width: '100%', height: '100%' },
})
