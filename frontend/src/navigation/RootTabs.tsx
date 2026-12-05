import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';

import { ConfirmObjectsScreen } from '../screens/ConfirmObjectsScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { PlaceholderScreen } from '../screens/PlaceholderScreen';
import { SimulateScreen } from '../screens/SimulateScreen';
import { useTheme } from '../theme/useTheme';
import type { RootTabParamList } from './types';

const Tab = createBottomTabNavigator<RootTabParamList>();

function ScanScreen() {
  return <PlaceholderScreen title="Scan" description="Capture or upload a room photo." />;
}

function AgentScreen() {
  return <PlaceholderScreen title="Agent" description="Ask the safety agent about your room." />;
}

function ReportsScreen() {
  return (
    <PlaceholderScreen title="Reports" description="Findings, completed fixes and data sources." />
  );
}

export function RootTabs() {
  const { colors } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        // No icon package is approved yet; labels only, vertically centred.
        tabBarIconStyle: { display: 'none' },
        tabBarLabelStyle: { fontSize: 14, fontWeight: '600' },
        tabBarItemStyle: { justifyContent: 'center' },
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Scan" component={ScanScreen} />
      <Tab.Screen name="Simulate" component={SimulateScreen} />
      <Tab.Screen name="Agent" component={AgentScreen} />
      <Tab.Screen name="Reports" component={ReportsScreen} />
      <Tab.Screen
        name="Confirm"
        component={ConfirmObjectsScreen}
        options={{ tabBarButton: () => null, tabBarItemStyle: { display: 'none' } }}
      />
    </Tab.Navigator>
  );
}
