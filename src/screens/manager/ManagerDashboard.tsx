import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  RefreshControl,
  FlatList,
} from 'react-native';
import { StackNavigationProp } from '@react-navigation/stack';
import { ManagerStackParamList } from '../../navigation/ManagerNavigator';
import { useAuth } from '../../hooks/useAuth';
import { DiscrepancyAlert, Shift, ShiftStatus } from '../../types';
import { AlertService } from '../../services/AlertService';
import { ShiftRepository } from '../../repositories/ShiftRepository';

type ManagerDashboardNavigationProp = StackNavigationProp<ManagerStackParamList, 'Dashboard'>;

interface Props {
  navigation: ManagerDashboardNavigationProp;
}

interface DashboardStats {
  totalShifts: number;
  activeShifts: number;
  flaggedShifts: number;
  pendingAlerts: number;
  todayRevenue: number;
}

export const ManagerDashboard: React.FC<Props> = ({ navigation }) => {
  const { user, logout } = useAuth();
  const [stats, setStats] = useState<DashboardStats>({
    totalShifts: 0,
    activeShifts: 0,
    flaggedShifts: 0,
    pendingAlerts: 0,
    todayRevenue: 0,
  });
  const [recentAlerts, setRecentAlerts] = useState<DiscrepancyAlert[]>([]);
  const [flaggedShifts, setFlaggedShifts] = useState<Shift[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const alertService = new AlertService();
  const shiftRepository = new ShiftRepository();

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    try {
      // Load recent alerts
      const alerts = await alertService.getUnresolvedAlerts();
      setRecentAlerts(alerts.slice(0, 5)); // Show only 5 most recent

      // Load flagged shifts
      const shifts = await shiftRepository.findByStatus(ShiftStatus.FLAGGED);
      setFlaggedShifts(shifts.slice(0, 5)); // Show only 5 most recent

      // Calculate stats
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      
      const todayShifts = await shiftRepository.findByDateRange(today, new Date());
      const activeShifts = await shiftRepository.findByStatus(ShiftStatus.ACTIVE);
      
      const todayRevenue = todayShifts
        .filter(s => s.status === ShiftStatus.COMPLETED && s.fuel_sold)
        .reduce((sum, s) => sum + (s.fuel_sold! * (s.expected_cash! / s.fuel_sold!)), 0);

      setStats({
        totalShifts: todayShifts.length,
        activeShifts: activeShifts.length,
        flaggedShifts: shifts.length,
        pendingAlerts: alerts.length,
        todayRevenue,
      });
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

  const handleAlertPress = (alertId: string) => {
    navigation.navigate('AlertReview', { alertId });
  };

  const handleShiftPress = (shiftId: string) => {
    navigation.navigate('ShiftReview', { shiftId });
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'HIGH': return '#F44336';
      case 'MEDIUM': return '#FF9800';
      case 'LOW': return '#FFC107';
      default: return '#666';
    }
  };

  const renderAlertItem = ({ item }: { item: DiscrepancyAlert }) => (
    <TouchableOpacity
      style={styles.alertItem}
      onPress={() => handleAlertPress(item.id)}
    >
      <View style={styles.alertHeader}>
        <Text style={styles.alertType}>{item.type}</Text>
        <View style={[styles.severityBadge, { backgroundColor: getSeverityColor(item.severity) }]}>
          <Text style={styles.severityText}>{item.severity}</Text>
        </View>
      </View>
      <Text style={styles.alertMessage} numberOfLines={2}>
        {item.message}
      </Text>
      <Text style={styles.alertTime}>
        {item.created_at.toLocaleString()}
      </Text>
    </TouchableOpacity>
  );

  const renderShiftItem = ({ item }: { item: Shift }) => (
    <TouchableOpacity
      style={styles.shiftItem}
      onPress={() => handleShiftPress(item.id)}
    >
      <View style={styles.shiftHeader}>
        <Text style={styles.shiftType}>{item.shift_type}</Text>
        <Text style={styles.shiftStatus}>{item.status}</Text>
      </View>
      <Text style={styles.shiftDetail}>
        Started: {item.start_time.toLocaleTimeString()}
      </Text>
      {item.fuel_sold && (
        <Text style={styles.shiftDetail}>
          Fuel Sold: {item.fuel_sold.toFixed(2)} L
        </Text>
      )}
    </TouchableOpacity>
  );

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <Text>Loading dashboard...</Text>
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
        <Text style={styles.roleText}>Manager Dashboard</Text>
        <TouchableOpacity style={styles.logoutButton} onPress={logout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.statsContainer}>
        <View style={styles.statsGrid}>
          <View style={styles.statCard}>
            <Text style={styles.statNumber}>{stats.totalShifts}</Text>
            <Text style={styles.statLabel}>Today's Shifts</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statNumber}>{stats.activeShifts}</Text>
            <Text style={styles.statLabel}>Active Shifts</Text>
          </View>
          <View style={[styles.statCard, stats.flaggedShifts > 0 && styles.statCardAlert]}>
            <Text style={[styles.statNumber, stats.flaggedShifts > 0 && styles.statNumberAlert]}>
              {stats.flaggedShifts}
            </Text>
            <Text style={styles.statLabel}>Flagged Shifts</Text>
          </View>
          <View style={[styles.statCard, stats.pendingAlerts > 0 && styles.statCardAlert]}>
            <Text style={[styles.statNumber, stats.pendingAlerts > 0 && styles.statNumberAlert]}>
              {stats.pendingAlerts}
            </Text>
            <Text style={styles.statLabel}>Pending Alerts</Text>
          </View>
        </View>
        
        <View style={styles.revenueCard}>
          <Text style={styles.revenueLabel}>Today's Revenue</Text>
          <Text style={styles.revenueValue}>₹{stats.todayRevenue.toFixed(2)}</Text>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Recent Alerts</Text>
        {recentAlerts.length > 0 ? (
          <FlatList
            data={recentAlerts}
            renderItem={renderAlertItem}
            keyExtractor={(item) => item.id}
            scrollEnabled={false}
          />
        ) : (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>No pending alerts</Text>
          </View>
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Flagged Shifts</Text>
        {flaggedShifts.length > 0 ? (
          <FlatList
            data={flaggedShifts}
            renderItem={renderShiftItem}
            keyExtractor={(item) => item.id}
            scrollEnabled={false}
          />
        ) : (
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>No flagged shifts</Text>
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
    backgroundColor: '#FF9800',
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
    color: '#FFE0B2',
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
  statsContainer: {
    padding: 20,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  statCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    width: '48%',
    marginBottom: 10,
    alignItems: 'center',
  },
  statCardAlert: {
    borderLeftWidth: 4,
    borderLeftColor: '#F44336',
  },
  statNumber: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
  },
  statNumberAlert: {
    color: '#F44336',
  },
  statLabel: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
  revenueCard: {
    backgroundColor: '#4CAF50',
    padding: 20,
    borderRadius: 8,
    alignItems: 'center',
  },
  revenueLabel: {
    fontSize: 16,
    color: '#E8F5E8',
    marginBottom: 4,
  },
  revenueValue: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
  },
  section: {
    padding: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 15,
  },
  alertItem: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  alertHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  alertType: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  severityBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  severityText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#fff',
  },
  alertMessage: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
  },
  alertTime: {
    fontSize: 12,
    color: '#999',
  },
  shiftItem: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
    borderLeftWidth: 4,
    borderLeftColor: '#F44336',
  },
  shiftHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  shiftType: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  shiftStatus: {
    fontSize: 14,
    fontWeight: '600',
    color: '#F44336',
  },
  shiftDetail: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  emptyState: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    alignItems: 'center',
  },
  emptyStateText: {
    fontSize: 16,
    color: '#999',
  },
});