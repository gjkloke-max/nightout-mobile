import { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  ScrollView,
  Keyboard,
} from 'react-native'
import { MapPin } from 'lucide-react-native'
import { authColors, authFonts, authSpacing } from '../theme/authTheme'
import { haptics } from '../utils/haptics'
import PoweredByGoogle from './PoweredByGoogle'

/**
 * Address search input + suggestions; styled as one bordered control (onboarding / settings).
 *
 * `inputRef` lets the form move the cursor here from the field before it. `chromeStyle` lets a
 * screen match the outline to its own fields.
 */
export default function AddressAutocompleteField({
  value,
  onChangeText,
  placeholder,
  placeholderTextColor,
  predictions = [],
  predictionsLoading = false,
  onSelectPrediction,
  multiline = false,
  minHeight,
  testID,
  onInputFocus,
  onInputBlur,
  inputRef,
  chromeStyle,
}) {
  const [focused, setFocused] = useState(false)
  const open = predictions.length > 0
  const showLoader = predictionsLoading && !open

  const inputMinH = multiline ? minHeight ?? 88 : minHeight ?? 52

  return (
    <View style={styles.outer}>
      <View style={[styles.chrome, chromeStyle, focused && styles.chromeFocused]}>
        <TextInput
          ref={inputRef}
          testID={testID}
          style={[
            styles.input,
            multiline ? { minHeight: inputMinH, textAlignVertical: 'top', paddingTop: 14 } : { minHeight: inputMinH },
            open && styles.inputOpenBottom,
          ]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={placeholderTextColor || authColors.textMuted}
          multiline={multiline}
          autoCorrect={false}
          returnKeyType="done"
          blurOnSubmit
          onSubmitEditing={() => Keyboard.dismiss()}
          onFocus={() => {
            setFocused(true)
            onInputFocus?.()
          }}
          onBlur={() => {
            setFocused(false)
            onInputBlur?.()
          }}
        />

        {showLoader ? (
          <View style={styles.loadingInset} accessibilityRole="progressbar" accessibilityLabel="Searching addresses">
            <ActivityIndicator size="small" color={authColors.accent} />
            <Text style={styles.loadingHint}>Searching addresses…</Text>
          </View>
        ) : null}

        {open ? (
          <>
            <View style={styles.divider} />
            <ScrollView
              style={styles.dropdownScroll}
              contentContainerStyle={styles.dropdownContent}
              keyboardShouldPersistTaps="always"
              nestedScrollEnabled
              showsVerticalScrollIndicator={predictions.length > 4}
            >
              {predictions.map((p, i) => (
                <Pressable
                  key={p.placeId}
                  style={({ pressed }) => [
                    styles.suggestionRow,
                    i > 0 && styles.suggestionRowDivider,
                    pressed && styles.suggestionPressed,
                  ]}
                  onPressIn={() => {
                    haptics.selection()
                    onSelectPrediction(p)
                    Keyboard.dismiss()
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={p.description}
                >
                  <MapPin size={16} color={authColors.textSecondary} style={styles.pinIcon} strokeWidth={1.75} />
                  <Text style={styles.suggestionText} numberOfLines={2}>
                    {p.description}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            {/* Places Autocomplete predictions are shown without a Google Map, which is exactly
                the case their policies require this for. */}
            <PoweredByGoogle style={styles.attribution} />
          </>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  outer: { width: '100%' },
  // One flat, square outline around the field and its suggestions: the list opens inside the form
  // (it pushes the rest down), so it is part of the page, not something floating over it.
  chrome: {
    width: '100%',
    borderWidth: 1,
    borderColor: authColors.border,
    backgroundColor: authColors.surface,
    overflow: 'hidden',
  },
  chromeFocused: {
    borderColor: authColors.textPrimary,
  },
  input: {
    paddingHorizontal: authSpacing.md,
    paddingVertical: 14,
    fontSize: 16,
    fontFamily: authFonts.inter,
    color: authColors.textPrimary,
    backgroundColor: 'transparent',
  },
  inputOpenBottom: {
    paddingBottom: 12,
  },
  loadingInset: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: authSpacing.sm,
    paddingHorizontal: authSpacing.md,
    paddingBottom: 12,
  },
  loadingHint: {
    fontFamily: authFonts.inter,
    fontSize: 13,
    lineHeight: 18,
    color: authColors.textSecondary,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: authColors.border,
  },
  dropdownScroll: {
    maxHeight: 240,
  },
  dropdownContent: {
    paddingBottom: 0,
  },
  attribution: {
    paddingRight: 12,
    paddingBottom: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: authColors.border,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: authSpacing.md,
  },
  suggestionRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: authColors.border,
  },
  suggestionPressed: { backgroundColor: 'rgba(157, 23, 77, 0.06)' },
  pinIcon: { marginRight: 12 },
  suggestionText: {
    flex: 1,
    fontFamily: authFonts.inter,
    fontSize: 15,
    lineHeight: 20,
    color: authColors.textPrimary,
  },
})
