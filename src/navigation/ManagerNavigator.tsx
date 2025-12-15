import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import { ManagerDashboard } from '../screens/manager/ManagerDashboard';
import { AlertReviewScreen } from '../screens/manager/AlertReviewScreen';
import { ShiftReviewScreen } from '../screens/manager/ShiftReviewScreen';

export type ManagerStackParamList = {
  Dashboard: undefined;
  AlertReview: { alertId: string };
  ShiftReview: { shiftId: string };
};

const Stack = createStackNavigator<ManagerStackParamList>();

export const ManagerNavigator: React.FC = () => {
  return (
    <Stack.Navigator
      initialRouteName="Dashboard"
      screenOptions={{
        headerStyle: {
          backgroundColor: '#FF9800',
        },
        headerTintColor: '#fff',
        headerTitleStyle: {
          fontWeight: 'bold',
        },
      }}
    >
      <Stack.Screen 
        name="Dashboard" 
        component={ManagerDashboard}
        options={{ title: 'Manager Dashboard' }}
      />
      <Stack.Screen 
        name="AlertReview" 
        component={AlertReviewScreen}
        options={{ title: 'Alert Review' }}
      />
      <Stack.Screen 
        name="ShiftReview" 
        component={ShiftReviewScreen}
        options={{ title: 'Shift Review' }}
      />
    </Stack.Navigator>
  );
};