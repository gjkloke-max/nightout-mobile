import { useRef } from 'react'
import { Animated, Pressable, StyleSheet } from 'react-native'
import { durations, easings, pressScale, springs } from '../../theme/motion'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { haptics } from '../../utils/haptics'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/**
 * The app's standard touch response: the control gives slightly under the finger and springs back.
 * A drop-in for Pressable / TouchableOpacity.
 *
 * - `scaleTo`: how far it shrinks (theme/motion pressScale). Cards move less than buttons.
 * - `dimTo`: opacity while pressed. 1 leaves it alone (for controls that change colour instead).
 * - `haptic`: 'selection' | 'tap' | 'success' | 'warning', felt as the press is released.
 *
 * With Reduce Motion on, nothing moves: the control only dims.
 */
export default function PressableScale({
  children,
  style,
  scaleTo = pressScale.control,
  dimTo = 0.86,
  haptic,
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}) {
  const pressed = useRef(new Animated.Value(0)).current
  const reduced = useReducedMotion()

  const handleIn = (e) => {
    Animated.timing(pressed, { toValue: 1, duration: durations.instant, easing: easings.out, useNativeDriver: true }).start()
    onPressIn?.(e)
  }
  const handleOut = (e) => {
    Animated.spring(pressed, { toValue: 0, ...springs.press, useNativeDriver: true }).start()
    onPressOut?.(e)
  }
  const handlePress = (e) => {
    if (haptic && haptics[haptic]) haptics[haptic]()
    onPress?.(e)
  }

  // An opacity the caller set (a disabled look, say) is kept: pressing dims from there.
  const flat = StyleSheet.flatten(style) || {}
  const restOpacity = typeof flat.opacity === 'number' ? flat.opacity : 1
  const pressedDim = reduced ? Math.min(dimTo, 0.7) : dimTo
  const scale = reduced ? 1 : pressed.interpolate({ inputRange: [0, 1], outputRange: [1, scaleTo] })
  const opacity = pressed.interpolate({ inputRange: [0, 1], outputRange: [restOpacity, restOpacity * pressedDim] })
  const callerTransform = Array.isArray(flat.transform) ? flat.transform : []

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPress={onPress || haptic ? handlePress : undefined}
      onPressIn={handleIn}
      onPressOut={handleOut}
      style={[style, { opacity, transform: [...callerTransform, { scale }] }]}
    >
      {children}
    </AnimatedPressable>
  )
}
