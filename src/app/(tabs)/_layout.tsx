import { Tabs } from 'expo-router';
import { View } from 'react-native';

import { SideMenu } from '@/components/SideMenu';

import { TabBar } from '@/components/TabBar';
import { useTabBarHeight } from '@/lib/chrome';
import { useTheme } from '@/theme';

/**
 * The main screens as real tabs: each stays mounted after its first visit,
 * so switching is instant and feeds keep their place. "me" has no button in
 * the bar (the avatar in the home header opens it); back goes to the last tab.
 */
export default function TabLayout() {
  const { colors } = useTheme();
  const bar = useTabBarHeight();
  // The bar lies over the screens: most keep clear of it, the two feeds run underneath.
  const scene = { backgroundColor: colors.bg, paddingBottom: bar };
  const feedScene = { options: { sceneStyle: { backgroundColor: colors.bg } } };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
    <Tabs
      backBehavior="history"
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: scene }}>
      <Tabs.Screen name="home" {...feedScene} />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="messages" />
      <Tabs.Screen name="wallet" />
      <Tabs.Screen name="notifications" {...feedScene} />
      <Tabs.Screen name="me" />
    </Tabs>
    {/* Above the tabs and the tab bar. */}
    <SideMenu />
    </View>
  );
}
