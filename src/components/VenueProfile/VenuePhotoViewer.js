import { useEffect, useRef, useState } from 'react'
import { View, Image, Pressable, StyleSheet, Modal, ScrollView, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X, ChevronLeft, ChevronRight } from 'lucide-react-native'
import { spacing } from '../../theme'
import { pressScale } from '../../theme/motion'
import PressableScale from '../ui/PressableScale'
import { haptics } from '../../utils/haptics'

/**
 * Photographs, full screen. Swipe between them, or use the arrows and dots; tap the dark area
 * above or below the photograph (or the cross) to close.
 */
export default function VenuePhotoViewer({ photos = [], initialIndex = 0, onClose }) {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const pagerRef = useRef(null)
  const [index, setIndex] = useState(initialIndex)
  const count = photos?.length || 0

  // Open on the photograph that was tapped.
  useEffect(() => {
    if (!count || !initialIndex) return undefined
    const id = requestAnimationFrame(() => {
      pagerRef.current?.scrollTo({ x: initialIndex * width, animated: false })
    })
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!count) return null

  const goTo = (next) => {
    const target = ((next % count) + count) % count
    setIndex(target)
    pagerRef.current?.scrollTo({ x: target * width, animated: true })
  }

  const frameHeight = height * 0.7

  return (
    <Modal visible transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose} accessibilityLabel="Close photos" accessibilityRole="button">
        <View style={{ height: frameHeight }}>
          <ScrollView
            ref={pagerRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            contentOffset={{ x: initialIndex * width, y: 0 }}
            onMomentumScrollEnd={(e) => {
              const next = Math.round(e.nativeEvent.contentOffset.x / width)
              const clamped = Math.max(0, Math.min(next, count - 1))
              if (clamped !== index) haptics.selection()
              setIndex(clamped)
            }}
          >
            {photos.map((uri, i) => (
              // A tap on the photograph itself does nothing: only the dark area closes.
              <Pressable key={`${uri}-${i}`} style={{ width, height: frameHeight }} onPress={() => {}}>
                <Image
                  source={{ uri }}
                  style={styles.image}
                  resizeMode="contain"
                  accessibilityLabel={`Photo ${i + 1} of ${count}`}
                />
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <PressableScale
          style={[styles.closeBtn, { top: insets.top + spacing.sm }]}
          scaleTo={pressScale.icon}
          dimTo={0.6}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close photos"
        >
          <X size={24} color="#fff" strokeWidth={1.75} />
        </PressableScale>

        {count > 1 ? (
          <>
            <PressableScale
              style={[styles.nav, styles.navPrev]}
              scaleTo={pressScale.icon}
              dimTo={0.6}
              onPress={() => goTo(index - 1)}
              accessibilityRole="button"
              accessibilityLabel="Previous photo"
            >
              <ChevronLeft size={28} color="#fff" strokeWidth={1.75} />
            </PressableScale>
            <PressableScale
              style={[styles.nav, styles.navNext]}
              scaleTo={pressScale.icon}
              dimTo={0.6}
              onPress={() => goTo(index + 1)}
              accessibilityRole="button"
              accessibilityLabel="Next photo"
            >
              <ChevronRight size={28} color="#fff" strokeWidth={1.75} />
            </PressableScale>
            <View style={[styles.dots, { bottom: insets.bottom + spacing['2xl'] }]}>
              {photos.map((_, i) => (
                <Pressable
                  key={i}
                  hitSlop={8}
                  style={[styles.dot, i === index && styles.dotActive]}
                  onPress={() => goTo(i)}
                  accessibilityRole="button"
                  accessibilityLabel={`Photo ${i + 1} of ${count}`}
                  accessibilityState={{ selected: i === index }}
                />
              ))}
            </View>
          </>
        ) : null}
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.95)',
    justifyContent: 'center',
  },
  closeBtn: {
    position: 'absolute',
    right: spacing.sm,
    zIndex: 10,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nav: {
    position: 'absolute',
    top: '50%',
    marginTop: -30,
    width: 44,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  navPrev: { left: spacing.xs },
  navNext: { right: spacing.xs },
  image: { width: '100%', height: '100%' },
  dots: {
    position: 'absolute',
    left: spacing.xl,
    right: spacing.xl,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  dotActive: { backgroundColor: '#fff' },
})
