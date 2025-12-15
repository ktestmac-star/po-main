import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import { OperatorDashboard } from '../screens/operator/OperatorDashboard';
import { OpeningStockScreen } from '../screens/operator/OpeningStockScreen';
import { ClosingStockScreen } from '../screens/operator/ClosingStockScreen';
import { CashReconciliationScreen } from '../screens/operator/CashReconciliationScreen';

export type OperatorStackParamList = {
  Dashboard: undefined;
  OpeningStock: { dispenserId: string };
  ClosingStock: { shiftId: string };
  CashReconciliation: { shiftId: string };
};

const Stack = createStackNavigator<OperatorStackParamList>();

export const OperatorNavigator: React.FC = () => {
  return (
    <Stack.Navigator
      initialRouteName="Dashboard"
      screenOptions={{
        headerStyle: {
          backgroundColor: '#2196F3',
        },
        headerTintColor: '#fff',
        headerTitleStyle: {
          fontWeight: 'bold',
        },
      }}
    >
      <Stack.Screen 
        name="Dashboard" 
        component={OperatorDashboard}
        options={{ title: 'Operator Dashboard' }}
      />
      <Stack.Screen 
        name="OpeningStock" 
        component={OpeningStockScreen}
        options={{ title: 'Opening Stock Entry' }}
      />
      <Stack.Screen 
        name="ClosingStock" 
        component={ClosingStockScreen}
        options={{ title: 'Closing Stock Entry' }}
      />
      <Stack.Screen 
        name="CashReconciliation" 
        component={CashReconciliationScreen}
        options={{ title: 'Cash Reconciliation' }}
      />
    </Stack.Navigator>
  );
};