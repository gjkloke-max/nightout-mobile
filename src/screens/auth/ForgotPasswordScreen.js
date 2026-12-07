import { useCallback, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  Platform,
  ScrollView,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { authColors, authSpacing } from '../../theme/authTheme'
import {
  authFormStyles,
  onboardingHeaderStyles,
  onboardingScrollContentBase,
} from '../../theme/onboardingLayout'
import { useOnboardingHeader } from '../../components/onboarding/useOnboardingHeader'
import PressableScale from '../../components/ui/PressableScale'
import { ErrorNotice } from '../../components/ui/StateViews'
import { haptics } from '../../utils/haptics'
import { supabase } from '../../lib/supabase'
import { config } from '../../lib/config'

export default function ForgotPasswordScreen({ navigation }) {
  const insets = useSafeAreaInsets()
  const [email, setEmail] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  const [focused, setFocused] = useState(false)

  const onSend = async () => {
    setErr('')
    setMsg('')
    const e = email.trim()
    if (!e) {
      setErr('Enter your email.')
      return
    }
    if (!supabase) {
      setErr('App not configured.')
      return
    }
    setLoading(true)
    try {
      // The reset link opens Brio's website, where the new password is set. A nightout:// link
      // did nothing when the email was read on a computer, and the app has no set-password screen.
      const base = String(config.webAppUrl || 'https://appbrio.com').replace(/\/+$/, '')
      const redirectTo = `${base}/reset-password`
      const { error } = await supabase.auth.resetPasswordForEmail(e, { redirectTo })
      if (error) {
        setErr(error.message)
        return
      }
      setMsg('Check your email for a link to choose a new password.')
      haptics.success()
    } finally {
      setLoading(false)
    }
  }

  // The same back arrow, in the same place, as the sign-up steps.
  const onBack = useCallback(() => navigation.goBack(), [navigation])
  useOnboardingHeader(navigation, onBack)

  return (
    <View style={styles.flex}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={onboardingScrollContentBase(insets, 0)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        automaticallyAdjustKeyboardInsets
      >
        <Text style={onboardingHeaderStyles.title} accessibilityRole="header">
          Reset Password
        </Text>
        <Text style={onboardingHeaderStyles.sub}>We'll email you a link to reset your password.</Text>

        <ErrorNotice message={err} style={authFormStyles.notice} />
        {msg ? (
          <View style={authFormStyles.note} accessibilityRole="alert">
            <Text style={authFormStyles.noteText}>{msg}</Text>
          </View>
        ) : null}

        <Text style={authFormStyles.label}>Email</Text>
        <TextInput
          style={[authFormStyles.input, focused && authFormStyles.inputFocused]}
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor={authColors.textMuted}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="send"
          onSubmitEditing={() => {
            if (!loading) onSend()
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel="Email"
        />

        <PressableScale
          style={[authFormStyles.primaryBtn, styles.btn]}
          onPress={onSend}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel="Send Reset Instructions"
          accessibilityState={{ disabled: loading, busy: loading }}
        >
          {loading ? (
            <ActivityIndicator color={authColors.onAccent} />
          ) : (
            <Text style={authFormStyles.primaryBtnText}>Send Reset Instructions</Text>
          )}
        </PressableScale>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: authColors.canvas },
  btn: { marginTop: authSpacing.sm },
})
