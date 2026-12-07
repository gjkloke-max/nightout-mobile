import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { Platform, StyleSheet } from 'react-native'
import { colors, fontSizes, fontFamilies } from '../theme'
import { haptics } from '../utils/haptics'
import { TabIcon } from '../components/TabIcons'
import NotificationsBellButton from '../components/NotificationsBellButton'
import BrowseScreen from '../screens/BrowseScreen'
import ChatScreen from '../screens/ChatScreen'
import SocialScreen from '../screens/SocialScreen'
import SocialReviewDetailScreen from '../screens/SocialReviewDetailScreen'
import ProfileScreen from '../screens/ProfileScreen'
import EditProfileScreen from '../screens/EditProfileScreen'
import NotificationSettingsScreen from '../screens/NotificationSettingsScreen'
import EditPreferencesScreen from '../screens/EditPreferencesScreen'
import SettingsScreen from '../screens/SettingsScreen'
import AccountPrivacyScreen from '../screens/AccountPrivacyScreen'
import ListDetailScreen from '../screens/ListDetailScreen'
import CreateListScreen from '../screens/CreateListScreen'

const Tab = createBottomTabNavigator()
const Stack = createNativeStackNavigator()

const screenOptions = () => ({
  headerStyle: { backgroundColor: colors.backgroundElevated },
  headerTintColor: colors.textPrimary,
  headerTitleStyle: { fontSize: fontSizes.lg, fontFamily: fontFamilies.frauncesSemiBold },
  headerShadowVisible: false,
  headerRight: () => <NotificationsBellButton />,
})

function BrowseStack() {
  return (
    <Stack.Navigator screenOptions={screenOptions}>
      <Stack.Screen
        name="BrowseMain"
        component={BrowseScreen}
        options={{
          headerShown: false,
        }}
      />
    </Stack.Navigator>
  )
}

function ChatStack() {
  return (
    <Stack.Navigator screenOptions={screenOptions}>
      <Stack.Screen name="ChatMain" component={ChatScreen} options={{ headerShown: false }} />
    </Stack.Navigator>
  )
}

function SocialStack() {
  return (
    <Stack.Navigator screenOptions={screenOptions}>
      <Stack.Screen name="SocialMain" component={SocialScreen} options={{ headerShown: false }} />
      <Stack.Screen
        name="SocialReviewDetail"
        component={SocialReviewDetailScreen}
        options={{ headerShown: false }}
      />
    </Stack.Navigator>
  )
}

function ProfileStack() {
  return (
    <Stack.Navigator screenOptions={screenOptions}>
      <Stack.Screen
        name="ProfileMain"
        component={ProfileScreen}
        options={{ title: '', headerShown: false }}
      />
      <Stack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ headerShown: true, title: 'Settings', headerRight: () => null }}
      />
      <Stack.Screen
        name="EditProfile"
        component={EditProfileScreen}
        options={{ title: 'Edit Profile', headerShown: true }}
      />
      <Stack.Screen
        name="NotificationSettings"
        component={NotificationSettingsScreen}
        options={{ title: 'Notification Settings', headerShown: true }}
      />
      <Stack.Screen
        name="EditPreferences"
        component={EditPreferencesScreen}
        options={{ title: 'Edit Preferences', headerShown: true, headerRight: () => null }}
      />
      <Stack.Screen
        name="AccountPrivacy"
        component={AccountPrivacyScreen}
        options={{ headerShown: true, title: 'Account Privacy', headerRight: () => null }}
      />
      <Stack.Screen name="ListDetail" component={ListDetailScreen} options={{ headerShown: false }} />
      <Stack.Screen
        name="CreateList"
        component={CreateListScreen}
        options={{ headerShown: false, title: 'New List' }}
      />
    </Stack.Navigator>
  )
}

export default function TabNavigator() {
  return (
    <Tab.Navigator
      // A light tick when moving to another tab; nothing when re-tapping the one you are on.
      screenListeners={({ navigation }) => ({
        tabPress: () => {
          if (!navigation.isFocused()) haptics.selection()
        },
      })}
      screenOptions={({ route }) => ({
        // Was true (duplicated) — combined with ChatScreen's own KeyboardAvoidingView, the tab bar
        // hide animation and the screen's padding animation were two independent, unsynchronized
        // responses to the same keyboard-show event, producing a visible jump/settle on focus.
        // KeyboardAvoidingView is now the sole thing that reacts to the keyboard.
        tabBarHideOnKeyboard: false,
        tabBarIcon: ({ focused, color }) => <TabIcon label={route.name} focused={focused} color={color} />,
        tabBarActiveTintColor: colors.browseAccent,
        // Was textMuted, which is too faint to read against the bar.
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          // Android draws a shadow box behind a see-through bar, which showed as a pale rectangle
          // inside it. A solid bar with no elevation there; the translucent one stays on iOS.
          backgroundColor: Platform.OS === 'android' ? colors.backgroundElevated : 'rgba(255,255,255,0.92)',
          borderTopColor: colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
          elevation: 0,
        },
        tabBarLabelStyle: {
          fontSize: fontSizes.micro,
          fontFamily: fontFamilies.frauncesSemiBold,
          letterSpacing: 0.5,
        },
        headerShown: false,
      })}
    >
      <Tab.Screen name="Browse" component={BrowseStack} options={{ headerShown: false }} />
      <Tab.Screen name="Chat" component={ChatStack} options={{ headerShown: false }} />
      <Tab.Screen name="Social" component={SocialStack} options={{ headerShown: false }} />
      <Tab.Screen name="Profile" component={ProfileStack} options={{ headerShown: false }} />
    </Tab.Navigator>
  )
}
