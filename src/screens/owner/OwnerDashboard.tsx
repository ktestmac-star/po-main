import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  RefreshControl,
  Dimensions,
} from 'react-native';
import { StackNavigationProp } from '@react-navigation/stack';
import { OwnerStackParamList } from '../../navigation/OwnerNavigator';
import { useAuth } from '../../hooks/useAuth';
import { ShiftStatus } from '../../types';
import { ExtendedReportingService as ReportingService } from '../../services/ReportingService';
import { ShiftRepository } from '../../repositories/ShiftRepository';
import { AlertService } from '../../services/AlertService';

type OwnerDashboardNavigationProp = StackNavigationProp<OwnerStackParamList, 'Dashboard'>;

interface Props {
  navigation: OwnerDashboardNavigationProp;
}

interface DashboardMetrics {
  todayRevenue: number;
  weekRevenue: number;
  monthRevenue: number;
  todayFuelSold: number;
  weekFuelSold: number;
  monthFuelSold: number;
  activeShifts: number;
  completedShifts: number;
  flaggedShifts: number;
  pendingAlerts: number;
  averageDiscrepancy: number;
  profitMargin: number;
}

export const OwnerDashboard: React.FC<Props> = ({ navigation }) => {
  const { user, logout } = useAuth();
  const [metrics, setMetrics] = useState<DashboardMetrics>({
    todayRevenue: 0,
    weekRevenue: 0,
    monthRevenue: 0,
    todayFuelSold: 0,
    weekFuelSold: 0,
    monthFuelSold: 0,
    activeShifts: 0,
    completedShifts: 0,
    flaggedShifts: 0,
    pendingAlerts: 0,
    averageDiscrepancy: 0,
    profitMargin: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const reportingService = new ReportingService();
  const shiftRepository = new ShiftRepository();
  const alertService = new AlertService();

  useEffect(() => {
    loadDashboardMetrics();
  }, []);

  const loadDashboardMetrics = async () => {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      
      const weekStart = new Date(today);
      weekStart.setDate(today.getDate() - 7);
      
      const monthStart = new Date(today);
      monthStart.setMonth(today.getMonth() - 1);

      // Get revenue data
      const todayReport = await reportingService.generateShiftReport(today, new Date());
      const weekReport = await reportingService.generateShiftReport(weekStart, new Date());
      const monthReport = await reportingService.generateShiftReport(monthStart, new Date());

      // Get shift counts
      const activeShifts = await shiftRepository.findByStatus(ShiftStatus.ACTIVE);
      const completedShifts = await shiftRepository.findByDateRange(today, new Date());
      const flaggedShifts = await shiftRepository.findByStatus(ShiftStatus.FLAGGED);

      // Get alerts
      const pendingAlerts = await alertService.getUnresolvedAlerts();

      // Calculate metrics
      const todayRevenue = todayReport.total_revenue || 0;
      const weekRevenue = weekReport.total_revenue || 0;
      const monthRevenue = monthReport.total_revenue || 0;

      const todayFuelSold = todayReport.total_fuel_sold || 0;
      const weekFuelSold = weekReport.total_fuel_sold || 0;
      const monthFuelSold = monthReport.total_fuel_sold || 0;

      // Calculate average discrepancy
      const recentShifts = completedShifts.filter(s => 
        s.status === ShiftStatus.COMPLETED && 
        s.expected_cash && 
        s.actual_cash
      );
      
      const totalDiscrepancy = recentShifts.reduce((sum, shift) => {
        const discrepancy = Math.abs(shift.expected_cash! - (shift.actual_cash! + (shift.cash_used || 0)));
        return sum + discrepancy;
      }, 0);
      
      const averageDiscrepancy = recentShifts.length > 0 ? totalDiscrepancy / recentShifts.length : 0;

      // Calculate profit margin (simplified - would need cost data in real implementation)
      const profitMargin = todayRevenue > 0 ? ((todayRevenue * 0.15) / todayRevenue) * 100 : 0; // Assuming 15% margin

      setMetrics({
        todayRevenue,
        weekRevenue,
        monthRevenue,
        todayFuelSold,
        weekFuelSold,
        monthFuelSold,
        activeShifts: activeShifts.length,
        completedShifts: completedShifts.filter(s => s.status === ShiftStatus.COMPLETED).length,
        flaggedShifts: flaggedShifts.length,
        pendingAlerts: pendingAlerts.length,
        averageDiscrepancy,
        profitMargin,
      });
    } catch (error) {
      Alert.alert('Error', 'Failed to load dashboard metrics');
    } finally {
      setIsLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadDashboardMetrics();
    setRefreshing(false);
  };

  const handleViewReports = () => {
    navigation.navigate('Reports');
  };

  const handleViewAnalytics = () => {
    navigation.navigate('Analytics');
  };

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
        <Text style={styles.roleText}>Owner Dashboard</Text>
        <TouchableOpacity style={styles.logoutButton} onPress={logout}>
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.revenueSection}>
        <Text style={styles.sectionTitle}>Revenue Overview</Text>
        <View style={styles.revenueGrid}>
          <View style={styles.revenueCard}>
            <Text style={styles.revenueLabel}>Today</Text>
            <Text style={styles.revenueValue}>₹{metrics.todayRevenue.toFixed(0)}</Text>
            <Text style={styles.fuelSold}>{metrics.todayFuelSold.toFixed(0)} L</Text>
          </View>
          <View style={styles.revenueCard}>
            <Text style={styles.revenueLabel}>This Week</Text>
            <Text style={styles.revenueValue}>₹{metrics.weekRevenue.toFixed(0)}</Text>
            <Text style={styles.fuelSold}>{metrics.weekFuelSold.toFixed(0)} L</Text>
          </View>
          <View style={styles.revenueCard}>
            <Text style={styles.revenueLabel}>This Month</Text>
            <Text style={styles.revenueValue}>₹{metrics.monthRevenue.toFixed(0)}</Text>
            <Text style={styles.fuelSold}>{metrics.monthFuelSold.toFixed(0)} L</Text>
          </View>
        </View>
      </View>

      <View style={styles.operationsSection}>
        <Text style={styles.sectionTitle}>Operations Status</Text>
        <View style={styles.operationsGrid}>
          <View style={styles.operationCard}>
            <Text style={styles.operationNumber}>{metrics.activeShifts}</Text>
            <Text style={styles.operationLabel}>Active Shifts</Text>
          </View>
          <View style={styles.operationCard}>
            <Text style={styles.operationNumber}>{metrics.completedShifts}</Text>
            <Text style={styles.operationLabel}>Completed Today</Text>
          </View>
          <View style={[styles.operationCard, metrics.flaggedShifts > 0 && styles.operationCardAlert]}>
            <Text style={[styles.operationNumber, metrics.flaggedShifts > 0 && styles.operationNumberAlert]}>
              {metrics.flaggedShifts}
            </Text>
            <Text style={styles.operationLabel}>Flagged Shifts</Text>
          </View>
          <View style={[styles.operationCard, metrics.pendingAlerts > 0 && styles.operationCardAlert]}>
            <Text style={[styles.operationNumber, metrics.pendingAlerts > 0 && styles.operationNumberAlert]}>
              {metrics.pendingAlerts}
            </Text>
            <Text style={styles.operationLabel}>Pending Alerts</Text>
          </View>
        </View>
      </View>

      <View style={styles.performanceSection}>
        <Text style={styles.sectionTitle}>Performance Indicators</Text>
        <View style={styles.performanceGrid}>
          <View style={styles.performanceCard}>
            <Text style={styles.performanceLabel}>Avg. Discrepancy</Text>
            <Text style={[
              styles.performanceValue,
              metrics.averageDiscrepancy > 100 ? styles.performanceValueBad :
              metrics.averageDiscrepancy > 50 ? styles.performanceValueWarning :
              styles.performanceValueGood
            ]}>
              ₹{metrics.averageDiscrepancy.toFixed(0)}
            </Text>
          </View>
          <View style={styles.performanceCard}>
            <Text style={styles.performanceLabel}>Profit Margin</Text>
            <Text style={[
              styles.performanceValue,
              metrics.profitMargin < 10 ? styles.performanceValueBad :
              metrics.profitMargin < 15 ? styles.performanceValueWarning :
              styles.performanceValueGood
            ]}>
              {metrics.profitMargin.toFixed(1)}%
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.actionsSection}>
        <Text style={styles.sectionTitle}>Quick Actions</Text>
        <TouchableOpacity style={styles.actionButton} onPress={handleViewReports}>
          <Text style={styles.actionButtonText}>📊 View Detailed Reports</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.actionButton} onPress={handleViewAnalytics}>
          <Text style={styles.actionButtonText}>📈 Analytics & Trends</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.summarySection}>
        <Text style={styles.sectionTitle}>Business Summary</Text>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryText}>
            Today's operations show {metrics.completedShifts} completed shifts with 
            ₹{metrics.todayRevenue.toFixed(0)} in revenue from {metrics.todayFuelSold.toFixed(0)}L of fuel sold.
          </Text>
          {metrics.flaggedShifts > 0 && (
            <Text style={styles.alertText}>
              ⚠️ {metrics.flaggedShifts} shifts require manager attention.
            </Text>
          )}
          {metrics.pendingAlerts > 0 && (
            <Text style={styles.alertText}>
              🔔 {metrics.pendingAlerts} alerts pending resolution.
            </Text>
          )}
        </View>
      </View>
    </ScrollView>
  );
};

const { width } = Dimensions.get('window');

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
    backgroundColor: '#4CAF50',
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
    color: '#C8E6C9',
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
  revenueSection: {
    padding: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 15,
  },
  revenueGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  revenueCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    width: (width - 60) / 3,
    alignItems: 'center',
    borderLeftWidth: 4,
    borderLeftColor: '#4CAF50',
  },
  revenueLabel: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
  },
  revenueValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#4CAF50',
    marginBottom: 4,
  },
  fuelSold: {
    fontSize: 12,
    color: '#999',
  },
  operationsSection: {
    padding: 20,
  },
  operationsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  operationCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    width: '48%',
    marginBottom: 10,
    alignItems: 'center',
  },
  operationCardAlert: {
    borderLeftWidth: 4,
    borderLeftColor: '#F44336',
  },
  operationNumber: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
  },
  operationNumberAlert: {
    color: '#F44336',
  },
  operationLabel: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
    textAlign: 'center',
  },
  performanceSection: {
    padding: 20,
  },
  performanceGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  performanceCard: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    width: '48%',
    alignItems: 'center',
  },
  performanceLabel: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
    textAlign: 'center',
  },
  performanceValue: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  performanceValueGood: {
    color: '#4CAF50',
  },
  performanceValueWarning: {
    color: '#FF9800',
  },
  performanceValueBad: {
    color: '#F44336',
  },
  actionsSection: {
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
  summarySection: {
    padding: 20,
  },
  summaryCard: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
  },
  summaryText: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
    marginBottom: 10,
  },
  alertText: {
    fontSize: 14,
    color: '#F44336',
    fontWeight: '600',
    marginBottom: 5,
  },
});