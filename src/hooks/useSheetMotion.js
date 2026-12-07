import { useEffect, useRef, useState } from 'react'
import { Animated, PanResponder, useWindowDimensions } from 'react-native'
import { springs } from '../theme/motion'

/**
 * How a bottom sheet moves: it rises by its own height as it opens (so a short sheet does not
 * spend most of its time off screen), and it can be pulled down by its header to close.
 *
 *   const presence = usePresence(open)
 *   const sheet = useSheetMotion(presence, onClose)
 *   <Animated.View style={[styles.sheet, sheet.style]} onLayout={sheet.onLayout}>
 *     <View {...sheet.dragHandlers}> header </View>
 *
 * The pull is on the header alone, so it never fights the sheet's own scrolling list, and the
 * header's own buttons still work.
 */
export function useSheetMotion(presence, onClose) {
  const { height: windowHeight } = useWindowDimensions()
  const [sheetHeight, setSheetHeight] = useState(0)
  const drag = useRef(new Animated.Value(0)).current
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  const settle = () => Animated.spring(drag, { toValue: 0, ...springs.settle, useNativeDriver: true }).start()

  const pan = useRef(
    PanResponder.create({
      // The header takes the touch from the start: a Modal otherwise keeps it for itself and the
      // pull never begins. Buttons inside the header sit deeper and still get their presses first.
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
      onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 110 || (g.dy > 24 && g.vy > 1.1)) closeRef.current?.()
        else settle()
      },
      onPanResponderTerminate: settle,
    }),
  ).current

  // Back to rest once the sheet has gone, ready for the next time it opens.
  useEffect(() => {
    if (!presence.mounted) drag.setValue(0)
  }, [presence.mounted, drag])

  const travel = sheetHeight || windowHeight
  const style = presence.reduced
    ? { opacity: presence.progress }
    : {
        transform: [
          {
            translateY: Animated.add(
              presence.progress.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] }),
              drag,
            ),
          },
        ],
      }

  return {
    style,
    onLayout: (e) => setSheetHeight(e.nativeEvent.layout.height),
    dragHandlers: pan.panHandlers,
  }
}
