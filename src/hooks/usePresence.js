import { useEffect, useRef, useState } from 'react'
import { Animated } from 'react-native'
import { durations, easings } from '../theme/motion'
import { useReducedMotion } from './useReducedMotion'

/**
 * For things that open and close (sheets, drawers, panels): keeps the thing mounted while it
 * animates out, and gives one value that runs 0 → 1 as it opens and back as it closes.
 *
 *   const { mounted, progress, reduced } = usePresence(open)
 *   <Modal visible={mounted} transparent animationType="none"> ... </Modal>
 *
 * Opening uses the sheet curve; closing is a little quicker. With Reduce Motion on, `reduced` is
 * true and the caller should fade instead of slide.
 */
export function usePresence(open, { inDuration = durations.sheetIn, outDuration = durations.sheetOut } = {}) {
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current
  const [mounted, setMounted] = useState(Boolean(open))
  const reduced = useReducedMotion()

  useEffect(() => {
    if (open) {
      setMounted(true)
      const anim = Animated.timing(progress, {
        toValue: 1,
        duration: reduced ? durations.fast : inDuration,
        easing: easings.sheet,
        useNativeDriver: true,
      })
      anim.start()
      return () => anim.stop()
    }
    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: reduced ? durations.fast : outDuration,
      easing: easings.in,
      useNativeDriver: true,
    })
    anim.start(({ finished }) => {
      if (finished) setMounted(false)
    })
    return () => anim.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return { mounted, progress, reduced }
}
