import { useCallback, useRef, useState } from 'react'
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
import { useAuth } from '../../contexts/AuthContext'

export default function SignInScreen({ navigation }) {
  const insets = useSafeAreaInsets()
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  // Which field has the cursor, for its outline only.
  const [focusedField, setFocusedField] = useState(null)
  const passwordRef = useRef(null)

  const onSubmit = async () => {
    setErr('')
    if (!email.trim() || !password) {
      setErr('Enter email and password.')
      return
    }
    setLoading(true)
    try {
      const { error } = await signIn(email.trim(), password)
      if (error) {
        setErr(error.message === 'Invalid login credentials' ? 'Invalid email or password.' : error.message)
        return
      }
    } finally {
      setLoading(false)
    }
  }

  // The same back arrow, in the same place, as the sign-up steps.
  const onBack = useCallback(() => navigation.goBack(), [navigation])
  useOnboardingHeader(navigation, onBack)

  const blur = (name) => setFocusedField((f) => (f === name ? null : f))

  return (
    <View style={styles.flex}>
      {/* The scroll view makes room for the keyboard itself and keeps the field being typed in
          above it (iOS); Android resizes the window. */}
      <ScrollView
        style={styles.flex}
        contentContainerStyle={onboardingScrollContentBase(insets, 0)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        automaticallyAdjustKeyboardInsets
      >
        <Text style={[onboardingHeaderStyles.title, styles.title]} accessibilityRole="header">
          Sign In
        </Text>
        <ErrorNotice message={err} style={authFormStyles.notice} />

        <Text style={authFormStyles.label}>Email</Text>
        <TextInput
          style={[authFormStyles.input, focusedField === 'email' && authFormStyles.inputFocused]}
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor={authColors.textMuted}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="username"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
          onFocus={() => setFocusedField('email')}
          onBlur={() => blur('email')}
          accessibilityLabel="Email"
        />

        <Text style={authFormStyles.label}>Password</Text>
        <TextInput
          ref={passwordRef}
          style={[authFormStyles.input, focusedField === 'password' && authFormStyles.inputFocused]}
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          placeholderTextColor={authColors.textMuted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => {
            if (!loading) onSubmit()
          }}
          onFocus={() => setFocusedField('password')}
          onBlur={() => blur('password')}
          accessibilityLabel="Password"
        />

        <PressableScale
          style={[authFormStyles.link, styles.forgot]}
          dimTo={0.6}
          onPress={() => navigation.navigate('ForgotPassword')}
          accessibilityRole="button"
        >
          <Text style={[authFormStyles.linkText, authFormStyles.linkAccent]}>Forgot password?</Text>
        </PressableScale>

        <PressableScale
          style={authFormStyles.primaryBtn}
          onPress={onSubmit}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel="Sign In"
          accessibilityState={{ disabled: loading, busy: loading }}
        >
          {loading ? (
            <ActivityIndicator color={authColors.onAccent} />
          ) : (
            <Text style={authFormStyles.primaryBtnText}>Sign In</Text>
          )}
        </PressableScale>

        <PressableScale
          style={[authFormStyles.link, styles.footer]}
          dimTo={0.6}
          onPress={() => navigation.navigate('GetStarted')}
          accessibilityRole="button"
          accessibilityLabel="Don't have an account? Create one"
        >
          <Text style={authFormStyles.linkText}>
            Don't have an account? <Text style={authFormStyles.linkAccent}>Create one</Text>
          </Text>
        </PressableScale>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: authColors.canvas },
  // No line of explanation under this title, so it carries the gap to the form itself.
  title: { marginBottom: authSpacing.xl },
  forgot: { alignSelf: 'flex-start', marginTop: -authSpacing.xs, marginBottom: authSpacing.sm },
  footer: { marginTop: authSpacing.md, alignItems: 'center' },
})
