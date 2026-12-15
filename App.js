import { useEffect } from 'react'
import { View, ActivityIndicator } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import * as WebBrowser from 'expo-web-browser'
import { NavigationContainer, DefaultTheme } from '@react-navigation/native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useFonts } from 'expo-font'
import { AuthProvider } from './src/contexts/AuthContext'
import { logDevOAuthRedirectUrl } from './src/services/oauthSupabase'
import { colors } from './src/theme'
import AppNavigator from './src/navigation/AppNavigator'
import AppUpdateGate from './src/components/AppUpdateGate'
import { TourProvider } from './src/tour/TourContext'
import TourOverlay from './src/tour/TourOverlay'
import { navigationRef } from './src/navigation/navigationRef'
// Registers the foreground notification handler at startup.
import './src/services/pushNotifications'

WebBrowser.maybeCompleteAuthSession()

// The navigator's own colours, so nothing falls back to React Navigation's grey page and blue
// tint: the page behind a screen that is still arriving is the app's canvas.
const navigationTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.browseAccent,
    background: colors.backgroundCanvas,
    card: colors.backgroundElevated,
    text: colors.textPrimary,
    border: colors.border,
  },
}

function AppContent() {
  const [fontsLoaded] = useFonts({
    Fraunces_400Regular: require('@expo-google-fonts/fraunces/400Regular').Fraunces_400Regular,
    Fraunces_400Regular_Italic: require('@expo-google-fonts/fraunces/400Regular_Italic').Fraunces_400Regular_Italic,
    Fraunces_600SemiBold: require('@expo-google-fonts/fraunces/600SemiBold').Fraunces_600SemiBold,
    Fraunces_700Bold: require('@expo-google-fonts/fraunces/700Bold').Fraunces_700Bold,
    Inter_400Regular: require('@expo-google-fonts/inter/400Regular').Inter_400Regular,
    Inter_500Medium: require('@expo-google-fonts/inter/500Medium').Inter_500Medium,
    Inter_600SemiBold: require('@expo-google-fonts/inter/600SemiBold').Inter_600SemiBold,
    Inter_700Bold: require('@expo-google-fonts/inter/700Bold').Inter_700Bold,
  })

  useEffect(() => {
    if (fontsLoaded) logDevOAuthRedirectUrl()
  }, [fontsLoaded])

  if (!fontsLoaded) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.backgroundCanvas }}>
        <ActivityIndicator size="small" color={colors.browseAccent} />
      </View>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.backgroundCanvas }}>
      {/* Asks for an update, or requires one, by the build numbers in app_release_config. */}
      <TourProvider>
        <AppUpdateGate>
          <AppNavigator />
        </AppUpdateGate>
        {/* The tour of the app, over everything, shown once after onboarding (src/tour). */}
        <TourOverlay />
      </TourProvider>
      <StatusBar style="dark" />
    </View>
  )
}

// Links that open the app (a shared list, top list or venue, as a web address or nightout://) are
// handled by useIncomingLinks, called from AppNavigator, not by NavigationContainer's `linking`.
// That option can only open a screen that is mounted, and someone following a shared link is often
// signed out; and with both in place a signed-in tap on nightout://venue/<id> would open the venue
// twice.
export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer ref={navigationRef} theme={navigationTheme}>
          <AppContent />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  )
}
