import { useRef } from 'react'
import { View, ActivityIndicator, StyleSheet } from 'react-native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { colors, fontSizes, fontFamilies } from '../theme'
import { useAuth } from '../contexts/AuthContext'
import { usePushNotifications } from '../hooks/usePushNotifications'
import { useIncomingLinks } from '../hooks/useIncomingLinks'
import TabNavigator from './TabNavigator'
import AuthStackNavigator from './AuthStackNavigator'
import OnboardingStackNavigator from './OnboardingStackNavigator'
import NotificationsScreen from '../screens/NotificationsScreen'
import VenueProfileScreen from '../screens/VenueProfileScreen'
import WriteReviewScreen from '../screens/WriteReviewScreen'
import FriendProfileScreen from '../screens/FriendProfileScreen'
import SocialReviewDetailScreen from '../screens/SocialReviewDetailScreen'
import ListDetailScreen from '../screens/ListDetailScreen'
import TopListDetailScreen from '../screens/TopListDetailScreen'
import CreateListScreen from '../screens/CreateListScreen'
import FollowListScreen from '../screens/FollowListScreen'
import ReviewedVenuesListScreen from '../screens/ReviewedVenuesListScreen'
import DMMessagesHomeScreen from '../screens/DMMessagesHomeScreen'
import DMConversationScreen from '../screens/DMConversationScreen'
import DMNewMessageScreen from '../screens/DMNewMessageScreen'

const Stack = createNativeStackNavigator()

function MainAppStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.backgroundElevated },
        headerTintColor: colors.textPrimary,
        headerTitleStyle: {
          fontSize: fontSizes.lg,
          fontFamily: fontFamilies.frauncesSemiBold,
        },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.backgroundCanvas },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="MainTabs" component={TabNavigator} options={{ headerShown: false }} />
      <Stack.Screen name="VenueProfile" component={VenueProfileScreen} options={{ headerShown: false }} />
      <Stack.Screen name="FriendProfile" component={FriendProfileScreen} options={{ headerShown: false }} />
      <Stack.Screen name="WriteReview" component={WriteReviewScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Notifications' }} />
      <Stack.Screen name="SocialReviewDetail" component={SocialReviewDetailScreen} options={{ headerShown: false }} />
      <Stack.Screen name="ListDetail" component={ListDetailScreen} options={{ headerShown: false }} />
      <Stack.Screen name="TopListDetail" component={TopListDetailScreen} options={{ headerShown: false }} />
      <Stack.Screen name="CreateList" component={CreateListScreen} options={{ headerShown: false }} />
      <Stack.Screen name="FollowList" component={FollowListScreen} options={{ headerShown: false }} />
      <Stack.Screen name="ReviewedVenuesList" component={ReviewedVenuesListScreen} options={{ headerShown: false }} />
      <Stack.Screen name="DMMessagesHome" component={DMMessagesHomeScreen} options={{ headerShown: false }} />
      <Stack.Screen name="DMConversation" component={DMConversationScreen} options={{ headerShown: false }} />
      <Stack.Screen name="DMNewMessage" component={DMNewMessageScreen} options={{ headerShown: false }} />
    </Stack.Navigator>
  )
}

export default function AppNavigator() {
  const { user, loading, profile, profileLoading } = useAuth()
  // Screens inside OnboardingStackNavigator call refreshProfile() between steps (About You ->
  // Preferences, GetStarted -> About You), which flips profileLoading true/false. Gating render on
  // that unmounts OnboardingStackNavigator for the duration - since the profile has already advanced
  // to the next step by the time it remounts, it comes back rooted at that next screen with its
  // stack history wiped, breaking back navigation. Only show the blocking spinner for the very first
  // load (before any real content has rendered); after that, screens already show their own local
  // loading state during a refresh, so profileLoading doesn't need to unmount the navigator too.
  const hasRenderedOnce = useRef(false)

  const onboardingIncomplete = !profile || profile.onboarding_completed !== true
  const mainAppReady = !loading && !!user && !onboardingIncomplete
  usePushNotifications({ userId: user?.id, mainAppReady })
  // A shared list link: opened now, or kept until the person has signed up and finished onboarding.
  useIncomingLinks({ userId: user?.id, mainAppReady })

  if (loading || (user && profileLoading && !hasRenderedOnce.current)) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="small" color={colors.browseAccent} />
      </View>
    )
  }
  hasRenderedOnce.current = true

  if (!user) {
    return <AuthStackNavigator />
  }

  if (onboardingIncomplete) {
    return <OnboardingStackNavigator initialStep={profile?.onboarding_step} />
  }

  return <MainAppStack />
}

const styles = StyleSheet.create({
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.backgroundCanvas },
})
