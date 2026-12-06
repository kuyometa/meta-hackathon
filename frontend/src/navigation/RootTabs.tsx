import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import { CompareScreen } from '../screens/CompareScreen';
import { ConfirmObjectsScreen } from '../screens/ConfirmObjectsScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { RecommendationsScreen } from '../screens/RecommendationsScreen';
import { ReportsScreen } from '../screens/ReportsScreen';
import { ScanScreen } from '../screens/ScanScreen';
import { SimulateScreen } from '../screens/SimulateScreen';
import { typography } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import type { RootTabParamList } from './types';

const Tab = createBottomTabNavigator<RootTabParamList>();
const HIDDEN = { tabBarButton: () => null, tabBarItemStyle: { display: 'none' } } as const;

export function RootTabs() {
  const { colors } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.background, borderTopColor: colors.rule, borderTopWidth: 1 },
        // No icon package is approved yet; labels only, vertically centred.
        tabBarIconStyle: { display: 'none' },
        tabBarLabelStyle: typography.overline,
        tabBarItemStyle: { justifyContent: 'center' },
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Reports" component={ReportsScreen} />
      {/* A linear flow (#188): scan → modules → check → advice are reached by their buttons,
          not tabs. Only Home and Reports stay in the tab bar. */}
      <Tab.Screen name="Scan" component={ScanScreen} options={HIDDEN} />
      <Tab.Screen name="Simulate" component={SimulateScreen} options={HIDDEN} />
      <Tab.Screen name="Agent" component={RecommendationsScreen} options={HIDDEN} />
      <Tab.Screen
        name="Confirm"
        component={ConfirmObjectsScreen}
        options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }}
      />
      <Tab.Screen
        name="Compare"
        component={CompareScreen}
        options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }}
      />
    </Tab.Navigator>
  );
}
