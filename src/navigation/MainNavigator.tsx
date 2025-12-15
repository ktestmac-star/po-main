import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import { UserRole } from '../types';
import { useAuth } from '../hooks/useAuth';
import { OperatorNavigator } from './OperatorNavigator';
import { ManagerNavigator } from './ManagerNavigator';
import { OwnerNavigator } from './OwnerNavigator';

const Stack = createStackNavigator();

export const MainNavigator: React.FC = () => {
  const { user } = useAuth();

  const getNavigatorForRole = () => {
    switch (user?.role) {
      case UserRole.OPERATOR:
        return OperatorNavigator;
      case UserRole.MANAGER:
        return ManagerNavigator;
      case UserRole.OWNER:
        return OwnerNavigator;
      default:
        return OperatorNavigator; // Default fallback
    }
  };

  const Navigator = getNavigatorForRole();

  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="RoleBasedMain" component={Navigator} />
    </Stack.Navigator>
  );
};