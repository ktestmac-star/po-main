import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import { OwnerDashboard } from '../screens/owner/OwnerDashboard';
import { ReportsScreen } from '../screens/owner/ReportsScreen';
import { AnalyticsScreen } from '../screens/owner/AnalyticsScreen';

export type OwnerStackParamList = {
  Dashboard: undefined;
  Reports: undefined;
  Analytics: undefined;
};

const Stack = createStackNavigator<OwnerStackParamList>();

export const OwnerNavigator: React.FC = () => {
  return (
    <Stack.Navigator
      initialRouteName="Dashboard"
      screenOptions={{
        headerStyle: {
          backgroundColor: '#4CAF50',
        },
        headerTintColor: '#fff',
        headerTitleStyle: {
          fontWeight: 'bold',
        },
      }}
    >
      <Stack.Screen 
        name="Dashboard" 
        component={OwnerDashboard}
        options={{ title: 'Owner Dashboard' }}
      />
      <Stack.Screen 
        name="Reports" 
        component={ReportsScreen}
        options={{ title: 'Reports' }}
      />
      <Stack.Screen 
        name="Analytics" 
        component={AnalyticsScreen}
        options={{ title: 'Analytics' }}
      />
    </Stack.Navigator>
  );
};