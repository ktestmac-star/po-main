import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  RefreshControl,
} from 'react-native';
import { StackNavigationProp } from '@react-navigation/stack';
import { OperatorStackParamList } from '../../navigation/OperatorNavigator';
import { useAuth } from '../../hooks/useAuth';
import { Shift, Dispenser, ShiftStatus, ShiftType } from '../../types';
import { StockManagementService } from '../../services/StockManagementService';
import { ShiftRepository } from '../../repositories/ShiftRepository';
import { DispenserRepository } from '../../repositories/DispenserRepository';

type OperatorDashboardNavigationProp = StackNavigationProp<OperatorStackParamList, 'Dashboard'>;

interface Props {
  navigation: OperatorDashboardNavigationProp;
}

export const OperatorDashboard: React.FC<Props> = ({ navigation }) => {
  const { user, logout } = useAuth();
  const [activeShift, setActiveShift] = useState<Shift | null>(null);
  const [dispensers, setDispensers] = useState<Dispenser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const shiftRepository = new ShiftRepository();
  const dispenserRepository = new DispenserRepository();
  const stockService = new StockManagementService(shiftRepository, dispenserRepository);

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    try {
      // Load dispensers for this pump
      const pumpDispensers = await dispenserRepository.findByPumpId(user?.petrol_pump_id || '');
      setDispensers(pumpDispensers);

      // Check for active shift
      if (pumpDispensers.length > 0) {
        const shift = await stockService.getActiveShift(pumpDispensers[0].id);
        setActiveShift(shift);
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to load dashboard data');
    } finally {
      setIsLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadDashboardData();
    setRefreshing(false);
  };

  const handleStartShift = (dispenserId: string) => {
    navigation.navigate('OpeningStock', { dispenserId });
  };

  const handleClosingStock = () => {
    if (activeShift) {
      navigation.navigate('ClosingStock', { shiftId: activeShift.id });
    }
  };

  const handleCashReconciliation = () => {
    if (activeShift) {
      navigation.navigate('CashReconciliation', { shiftId: activeShift.id });
    }
  };

  const getCurrentShiftType = (): ShiftType => {
    const hour = new Date().getHours();
    if (hour >= 6 && hour < 14) return ShiftType.MORNING;
    if (hour >= 14 && hour < 22) return ShiftType.EVENING;
    return ShiftType.NIGHT;
  };

  const canRecordClosingStock = () => {
    return activeShift && 
           activeShift.opening_reading !== undefined && 
           activeShift.closing_reading === undefined;
  };

  const canRecordCash = () => {
    return activeShift && 
           activeShift.closing_reading !== undefined && 
           activeShift.actual_cash === undefined;
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <Text>Loading...</Text>
      </View>
    );
  }

  return (
    <ScrollView 
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View style={styles.header}>
        <Text style={styles.welcomeText}>Welcome, {user?.username}</Text>
        <Text style={styles.roleText}>Operator Dashboard</Text>
        <TouchableOpacity style={styles.logoutButton} onPress={logout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.shiftInfo}>
        <Text style={styles.sectionTitle}>Current Shift: {getCurrentShiftType()}</Text>
        {activeShift ? (
          <View style={styles.activeShiftCard}>
            <Text style={styles.shiftStatus}>Status: {activeShift.status}</Text>
            <Text style={styles.shiftDetail}>
              Started: {activeShift.start_time.toLocaleTimeString()}
            </Text>
            {activeShift.opening_reading !== undefined && (
              <Text style={styles.shiftDetail}>
                Opening Reading: {activeShift.opening_reading.toFixed(2)} L
              </Text>
            )}
            {activeShift.closing_reading !== undefined && (
              <Text style={styles.shiftDetail}>
                Closing Reading: {activeShift.closing_reading.toFixed(2)} L
              </Text>
            )}
            {activeShift.fuel_sold !== undefined && (
              <Text style={styles.shiftDetail}>
                Fuel Sold: {activeShift.fuel_sold.toFixed(2)} L
              </Text>
            )}
          </View>
        ) : (
          <View style={styles.noShiftCard}>
            <Text style={styles.noShiftText}>No active shift</Text>
          </View>
        )}
      </View>

      <View style={styles.actions}>
        <Text style={styles.sectionTitle}>Actions</Text>
        
        {!activeShift && dispensers.map((dispenser) => (
          <TouchableOpacity
            key={dispenser.id}
            style={styles.actionButton}
            onPress={() => handleStartShift(dispenser.id)}
          >
            <Text style={styles.actionButtonText}>
              Start Shift - {dispenser.dispenser_code} ({dispenser.fuel_type})
            </Text>
          </TouchableOpacity>
        ))}

        {canRecordClosingStock() && (
          <TouchableOpacity
            style={styles.actionButton}
            onPress={handleClosingStock}
          >
            <Text style={styles.actionButtonText}>Record Closing Stock</Text>
          </TouchableOpacity>
        )}

        {canRecordCash() && (
          <TouchableOpacity
            style={styles.actionButton}
            onPress={handleCashReconciliation}
          >
            <Text style={styles.actionButtonText}>Cash Reconciliation</Text>
          </TouchableOpacity>
        )}

        {activeShift && activeShift.status === ShiftStatus.COMPLETED && (
          <View style={styles.completedCard}>
            <Text style={styles.completedText}>Shift Completed Successfully</Text>
          </View>
        )}

        {activeShift && activeShift.status === ShiftStatus.FLAGGED && (
          <View style={styles.flaggedCard}>
            <Text style={styles.flaggedText}>
              Shift Flagged for Manager Review
            </Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    backgroundColor: '#2196F3',
    padding: 20,
    paddingTop: 40,
  },
  welcomeText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
  },
  roleText: {
    fontSize: 16,
    color: '#E3F2FD',
    marginTop: 4,
  },
  logoutButton: {
    position: 'absolute',
    top: 40,
    right: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 20,
  },
  logoutText: {
    color: '#fff',
    fontWeight: '600',
  },
  shiftInfo: {
    padding: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 15,
  },
  activeShiftCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#4CAF50',
  },
  noShiftCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#FFC107',
  },
  shiftStatus: {
    fontSize: 16,
    fontWeight: '600',
    color: '#4CAF50',
    marginBottom: 8,
  },
  shiftDetail: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  noShiftText: {
    fontSize: 16,
    color: '#FFC107',
    textAlign: 'center',
  },
  actions: {
    padding: 20,
  },
  actionButton: {
    backgroundColor: '#2196F3',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
    alignItems: 'center',
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  completedCard: {
    backgroundColor: '#4CAF50',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  completedText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  flaggedCard: {
    backgroundColor: '#FF5722',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  flaggedText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});