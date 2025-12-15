import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Dimensions,
} from 'react-native';
import { StackNavigationProp } from '@react-navigation/stack';
import { OwnerStackParamList } from '../../navigation/OwnerNavigator';
import { ExtendedReportingService as ReportingService } from '../../services/ReportingService';
import { ShiftRepository } from '../../repositories/ShiftRepository';

type AnalyticsNavigationProp = StackNavigationProp<OwnerStackParamList, 'Analytics'>;

interface Props {
  navigation: AnalyticsNavigationProp;
}

interface AnalyticsData {
  revenueGrowth: {
    current: number;
    previous: number;
    percentage: number;
  };
  fuelSalesGrowth: {
    current: number;
    previous: number;
    percentage: number;
  };
  discrepancyTrend: {
    current: number;
    previous: number;
    trend: 'IMPROVING' | 'WORSENING' | 'STABLE';
  };
  shiftPerformance: {
    morning: { count: number; revenue: number; discrepancy: number };
    evening: { count: number; revenue: number; discrepancy: number };
    night: { count: number; revenue: number; discrepancy: number };
  };
  weeklyTrends: {
    week: string;
    revenue: number;
    fuelSold: number;
    discrepancy: number;
  }[];
  topPerformers: {
    operatorId: string;
    operatorName: string;
    totalRevenue: number;
    averageDiscrepancy: number;
    shiftsCompleted: number;
  }[];
}

export const AnalyticsScreen: React.FC<Props> = ({ navigation }) => {
  const [analyticsData, setAnalyticsData] = useState<AnalyticsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedPeriod, setSelectedPeriod] = useState<'week' | 'month' | 'quarter'>('month');

  const reportingService = new ReportingService();
  const shiftRepository = new ShiftRepository();

  useEffect(() => {
    loadAnalyticsData();
  }, [selectedPeriod]);

  const loadAnalyticsData = async () => {
    setIsLoading(true);
    try {
      const now = new Date();
      let currentStart: Date, currentEnd: Date, previousStart: Date, previousEnd: Date;

      // Calculate date ranges based on selected period
      switch (selectedPeriod) {
        case 'week':
          currentEnd = new Date(now);
          currentStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          previousEnd = new Date(currentStart);
          previousStart = new Date(currentStart.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        case 'month':
          currentEnd = new Date(now);
          currentStart = new Date(now.getFullYear(), now.getMonth(), 1);
          previousEnd = new Date(currentStart);
          previousStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
          break;
        case 'quarter':
          const quarter = Math.floor(now.getMonth() / 3);
          currentEnd = new Date(now);
          currentStart = new Date(now.getFullYear(), quarter * 3, 1);
          previousEnd = new Date(currentStart);
          previousStart = new Date(now.getFullYear(), (quarter - 1) * 3, 1);
          break;
      }

      // Get current and previous period data
      const currentReport = await reportingService.generateShiftReport(currentStart, currentEnd);
      const previousReport = await reportingService.generateShiftReport(previousStart, previousEnd);

      const currentShifts = await reportingService.getShiftsByDateRange(currentStart, currentEnd);
      const previousShifts = await reportingService.getShiftsByDateRange(previousStart, previousEnd);

      // Calculate revenue growth
      const currentRevenue = currentReport.total_revenue || 0;
      const previousRevenue = previousReport.total_revenue || 0;
      const revenueGrowthPercentage = previousRevenue > 0 ? 
        ((currentRevenue - previousRevenue) / previousRevenue) * 100 : 0;

      // Calculate fuel sales growth
      const currentFuelSold = currentReport.total_fuel_sold || 0;
      const previousFuelSold = previousReport.total_fuel_sold || 0;
      const fuelGrowthPercentage = previousFuelSold > 0 ? 
        ((currentFuelSold - previousFuelSold) / previousFuelSold) * 100 : 0;

      // Calculate discrepancy trend
      const currentDiscrepancy = calculateAverageDiscrepancy(currentShifts);
      const previousDiscrepancy = calculateAverageDiscrepancy(previousShifts);
      const discrepancyTrend = currentDiscrepancy < previousDiscrepancy ? 'IMPROVING' :
                              currentDiscrepancy > previousDiscrepancy ? 'WORSENING' : 'STABLE';

      // Calculate shift performance by type
      const shiftPerformance = calculateShiftPerformance(currentShifts);

      // Generate weekly trends (last 4 weeks)
      const weeklyTrends = await generateWeeklyTrends();

      // Calculate top performers
      const topPerformers = await calculateTopPerformers(currentShifts);

      setAnalyticsData({
        revenueGrowth: {
          current: currentRevenue,
          previous: previousRevenue,
          percentage: revenueGrowthPercentage,
        },
        fuelSalesGrowth: {
          current: currentFuelSold,
          previous: previousFuelSold,
          percentage: fuelGrowthPercentage,
        },
        discrepancyTrend: {
          current: currentDiscrepancy,
          previous: previousDiscrepancy,
          trend: discrepancyTrend,
        },
        shiftPerformance,
        weeklyTrends,
        topPerformers,
      });
    } catch (error) {
      Alert.alert('Error', 'Failed to load analytics data');
    } finally {
      setIsLoading(false);
    }
  };

  const calculateAverageDiscrepancy = (shifts: any[]): number => {
    const shiftsWithDiscrepancy = shifts.filter(s => 
      s.expected_cash && s.actual_cash
    );
    
    if (shiftsWithDiscrepancy.length === 0) return 0;
    
    const totalDiscrepancy = shiftsWithDiscrepancy.reduce((sum, shift) => {
      const discrepancy = Math.abs(shift.expected_cash - (shift.actual_cash + (shift.cash_used || 0)));
      return sum + discrepancy;
    }, 0);
    
    return totalDiscrepancy / shiftsWithDiscrepancy.length;
  };

  const calculateShiftPerformance = (shifts: any[]) => {
    const performance = {
      morning: { count: 0, revenue: 0, discrepancy: 0 },
      evening: { count: 0, revenue: 0, discrepancy: 0 },
      night: { count: 0, revenue: 0, discrepancy: 0 },
    };

    shifts.forEach(shift => {
      const shiftType = shift.shift_type.toLowerCase() as keyof typeof performance;
      if (performance[shiftType]) {
        performance[shiftType].count++;
        if (shift.fuel_sold && shift.expected_cash) {
          performance[shiftType].revenue += shift.fuel_sold * (shift.expected_cash / shift.fuel_sold);
        }
        if (shift.expected_cash && shift.actual_cash) {
          const discrepancy = Math.abs(shift.expected_cash - (shift.actual_cash + (shift.cash_used || 0)));
          performance[shiftType].discrepancy += discrepancy;
        }
      }
    });

    // Calculate averages
    Object.keys(performance).forEach(key => {
      const shiftType = key as keyof typeof performance;
      if (performance[shiftType].count > 0) {
        performance[shiftType].discrepancy /= performance[shiftType].count;
      }
    });

    return performance;
  };

  const generateWeeklyTrends = async () => {
    const trends = [];
    const now = new Date();
    
    for (let i = 3; i >= 0; i--) {
      const weekEnd = new Date(now.getTime() - i * 7 * 24 * 60 * 60 * 1000);
      const weekStart = new Date(weekEnd.getTime() - 7 * 24 * 60 * 60 * 1000);
      
      const weekShifts = await reportingService.getShiftsByDateRange(weekStart, weekEnd);
      const revenue = weekShifts.reduce((sum, shift) => {
        if (shift.fuel_sold && shift.expected_cash) {
          return sum + (shift.fuel_sold * (shift.expected_cash / shift.fuel_sold));
        }
        return sum;
      }, 0);
      
      const fuelSold = weekShifts.reduce((sum, shift) => sum + (shift.fuel_sold || 0), 0);
      const discrepancy = calculateAverageDiscrepancy(weekShifts);
      
      trends.push({
        week: `Week ${4 - i}`,
        revenue,
        fuelSold,
        discrepancy,
      });
    }
    
    return trends;
  };

  const calculateTopPerformers = async (shifts: any[]) => {
    const operatorPerformance = new Map();
    
    shifts.forEach(shift => {
      if (!operatorPerformance.has(shift.operator_id)) {
        operatorPerformance.set(shift.operator_id, {
          operatorId: shift.operator_id,
          operatorName: `Operator ${shift.operator_id.slice(-4)}`, // Mock name
          totalRevenue: 0,
          totalDiscrepancy: 0,
          shiftsCompleted: 0,
        });
      }
      
      const operator = operatorPerformance.get(shift.operator_id);
      operator.shiftsCompleted++;
      
      if (shift.fuel_sold && shift.expected_cash) {
        operator.totalRevenue += shift.fuel_sold * (shift.expected_cash / shift.fuel_sold);
      }
      
      if (shift.expected_cash && shift.actual_cash) {
        const discrepancy = Math.abs(shift.expected_cash - (shift.actual_cash + (shift.cash_used || 0)));
        operator.totalDiscrepancy += discrepancy;
      }
    });
    
    // Calculate averages and sort by performance
    const performers = Array.from(operatorPerformance.values())
      .map(operator => ({
        ...operator,
        averageDiscrepancy: operator.shiftsCompleted > 0 ? 
          operator.totalDiscrepancy / operator.shiftsCompleted : 0,
      }))
      .sort((a, b) => b.totalRevenue - a.totalRevenue)
      .slice(0, 5); // Top 5 performers
    
    return performers;
  };

  const getTrendColor = (percentage: number) => {
    if (percentage > 0) return '#4CAF50';
    if (percentage < 0) return '#F44336';
    return '#FF9800';
  };

  const getTrendIcon = (percentage: number) => {
    if (percentage > 0) return '↗️';
    if (percentage < 0) return '↘️';
    return '➡️';
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <Text>Loading analytics...</Text>
      </View>
    );
  }

  if (!analyticsData) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorText}>Failed to load analytics data</Text>
        <TouchableOpacity style={styles.retryButton} onPress={loadAnalyticsData}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container}>
      <View style={styles.content}>
        <View style={styles.periodSelector}>
          <TouchableOpacity
            style={[styles.periodButton, selectedPeriod === 'week' && styles.periodButtonActive]}
            onPress={() => setSelectedPeriod('week')}
          >
            <Text style={[styles.periodButtonText, selectedPeriod === 'week' && styles.periodButtonTextActive]}>
              Week
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.periodButton, selectedPeriod === 'month' && styles.periodButtonActive]}
            onPress={() => setSelectedPeriod('month')}
          >
            <Text style={[styles.periodButtonText, selectedPeriod === 'month' && styles.periodButtonTextActive]}>
              Month
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.periodButton, selectedPeriod === 'quarter' && styles.periodButtonActive]}
            onPress={() => setSelectedPeriod('quarter')}
          >
            <Text style={[styles.periodButtonText, selectedPeriod === 'quarter' && styles.periodButtonTextActive]}>
              Quarter
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.growthSection}>
          <Text style={styles.sectionTitle}>Growth Metrics</Text>
          <View style={styles.growthGrid}>
            <View style={styles.growthCard}>
              <Text style={styles.growthLabel}>Revenue Growth</Text>
              <Text style={[styles.growthValue, { color: getTrendColor(analyticsData.revenueGrowth.percentage) }]}>
                {getTrendIcon(analyticsData.revenueGrowth.percentage)} {analyticsData.revenueGrowth.percentage.toFixed(1)}%
              </Text>
              <Text style={styles.growthDetail}>
                ₹{analyticsData.revenueGrowth.current.toFixed(0)} vs ₹{analyticsData.revenueGrowth.previous.toFixed(0)}
              </Text>
            </View>
            
            <View style={styles.growthCard}>
              <Text style={styles.growthLabel}>Fuel Sales Growth</Text>
              <Text style={[styles.growthValue, { color: getTrendColor(analyticsData.fuelSalesGrowth.percentage) }]}>
                {getTrendIcon(analyticsData.fuelSalesGrowth.percentage)} {analyticsData.fuelSalesGrowth.percentage.toFixed(1)}%
              </Text>
              <Text style={styles.growthDetail}>
                {analyticsData.fuelSalesGrowth.current.toFixed(0)}L vs {analyticsData.fuelSalesGrowth.previous.toFixed(0)}L
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.discrepancySection}>
          <Text style={styles.sectionTitle}>Discrepancy Analysis</Text>
          <View style={styles.discrepancyCard}>
            <View style={styles.discrepancyHeader}>
              <Text style={styles.discrepancyLabel}>Average Discrepancy</Text>
              <View style={[
                styles.trendBadge,
                analyticsData.discrepancyTrend.trend === 'IMPROVING' ? styles.trendImproving :
                analyticsData.discrepancyTrend.trend === 'WORSENING' ? styles.trendWorsening :
                styles.trendStable
              ]}>
                <Text style={styles.trendText}>{analyticsData.discrepancyTrend.trend}</Text>
              </View>
            </View>
            <Text style={styles.discrepancyValue}>
              ₹{analyticsData.discrepancyTrend.current.toFixed(2)}
            </Text>
            <Text style={styles.discrepancyDetail}>
              Previous: ₹{analyticsData.discrepancyTrend.previous.toFixed(2)}
            </Text>
          </View>
        </View>

        <View style={styles.shiftPerformanceSection}>
          <Text style={styles.sectionTitle}>Shift Performance</Text>
          <View style={styles.shiftPerformanceGrid}>
            {Object.entries(analyticsData.shiftPerformance).map(([shiftType, data]) => (
              <View key={shiftType} style={styles.shiftPerformanceCard}>
                <Text style={styles.shiftTypeLabel}>{shiftType.toUpperCase()}</Text>
                <Text style={styles.shiftCount}>{data.count} shifts</Text>
                <Text style={styles.shiftRevenue}>₹{data.revenue.toFixed(0)}</Text>
                <Text style={styles.shiftDiscrepancy}>
                  Avg. Disc: ₹{data.discrepancy.toFixed(0)}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.trendsSection}>
          <Text style={styles.sectionTitle}>Weekly Trends</Text>
          <View style={styles.trendsChart}>
            {analyticsData.weeklyTrends.map((week, index) => (
              <View key={index} style={styles.trendWeek}>
                <Text style={styles.weekLabel}>{week.week}</Text>
                <View style={styles.trendBars}>
                  <View style={[styles.trendBar, { height: Math.max(20, (week.revenue / 10000) * 60) }]}>
                    <Text style={styles.trendBarLabel}>₹{(week.revenue / 1000).toFixed(0)}k</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.performersSection}>
          <Text style={styles.sectionTitle}>Top Performers</Text>
          {analyticsData.topPerformers.map((performer, index) => (
            <View key={performer.operatorId} style={styles.performerCard}>
              <View style={styles.performerRank}>
                <Text style={styles.rankNumber}>#{index + 1}</Text>
              </View>
              <View style={styles.performerInfo}>
                <Text style={styles.performerName}>{performer.operatorName}</Text>
                <Text style={styles.performerStats}>
                  {performer.shiftsCompleted} shifts • ₹{performer.totalRevenue.toFixed(0)} revenue
                </Text>
                <Text style={styles.performerDiscrepancy}>
                  Avg. Discrepancy: ₹{performer.averageDiscrepancy.toFixed(0)}
                </Text>
              </View>
            </View>
          ))}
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
  content: {
    padding: 20,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  errorText: {
    fontSize: 18,
    color: '#F44336',
    marginBottom: 20,
  },
  retryButton: {
    backgroundColor: '#4CAF50',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  periodSelector: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 4,
    marginBottom: 20,
  },
  periodButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 6,
  },
  periodButtonActive: {
    backgroundColor: '#4CAF50',
  },
  periodButtonText: {
    fontSize: 14,
    color: '#666',
  },
  periodButtonTextActive: {
    color: '#fff',
    fontWeight: '600',
  },
  growthSection: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 15,
  },
  growthGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  growthCard: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    width: '48%',
    alignItems: 'center',
  },
  growthLabel: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
    textAlign: 'center',
  },
  growthValue: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  growthDetail: {
    fontSize: 12,
    color: '#999',
    textAlign: 'center',
  },
  discrepancySection: {
    marginBottom: 20,
  },
  discrepancyCard: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
  },
  discrepancyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  discrepancyLabel: {
    fontSize: 16,
    color: '#666',
  },
  trendBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  trendImproving: {
    backgroundColor: '#4CAF50',
  },
  trendWorsening: {
    backgroundColor: '#F44336',
  },
  trendStable: {
    backgroundColor: '#FF9800',
  },
  trendText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#fff',
  },
  discrepancyValue: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  discrepancyDetail: {
    fontSize: 14,
    color: '#999',
  },
  shiftPerformanceSection: {
    marginBottom: 20,
  },
  shiftPerformanceGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  shiftPerformanceCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    width: '31%',
    alignItems: 'center',
  },
  shiftTypeLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#4CAF50',
    marginBottom: 8,
  },
  shiftCount: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  shiftRevenue: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  shiftDiscrepancy: {
    fontSize: 12,
    color: '#999',
  },
  trendsSection: {
    marginBottom: 20,
  },
  trendsChart: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 120,
  },
  trendWeek: {
    alignItems: 'center',
    flex: 1,
  },
  weekLabel: {
    fontSize: 12,
    color: '#666',
    marginBottom: 10,
  },
  trendBars: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  trendBar: {
    backgroundColor: '#4CAF50',
    width: 30,
    borderRadius: 4,
    justifyContent: 'flex-end',
    paddingBottom: 4,
  },
  trendBarLabel: {
    fontSize: 10,
    color: '#fff',
    textAlign: 'center',
    fontWeight: 'bold',
  },
  performersSection: {
    marginBottom: 20,
  },
  performerCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  performerRank: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#4CAF50',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15,
  },
  rankNumber: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#fff',
  },
  performerInfo: {
    flex: 1,
  },
  performerName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  performerStats: {
    fontSize: 14,
    color: '#666',
    marginBottom: 2,
  },
  performerDiscrepancy: {
    fontSize: 12,
    color: '#999',
  },
});