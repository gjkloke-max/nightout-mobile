import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { authColors } from '../theme/authTheme'
import { onboardingStackScreenOptions } from '../theme/onboardingStackScreenOptions'
import LandingScreen from '../screens/auth/LandingScreen'
import SignInScreen from '../screens/auth/SignInScreen'
import ForgotPasswordScreen from '../screens/auth/ForgotPasswordScreen'
import GetStartedScreen from '../screens/auth/GetStartedScreen'

const Stack = createNativeStackNavigator()

export default function AuthStackNavigator() {
  return (
    <Stack.Navigator
      initialRouteName="Landing"
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: authColors.canvas },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="Landing" component={LandingScreen} />
      {/* Every screen past the landing page carries the same thin bar with a back arrow. */}
      <Stack.Screen name="SignIn" component={SignInScreen} options={onboardingStackScreenOptions} />
      <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} options={onboardingStackScreenOptions} />
      <Stack.Screen name="GetStarted" component={GetStartedScreen} options={onboardingStackScreenOptions} />
    </Stack.Navigator>
  )
}
