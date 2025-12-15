import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  TextInput,
  FlatList,
} from 'react-native';
import { StackNavigationProp } from '@react-navigation/stack';
import { OwnerStackParamList } from '../../navigation/OwnerNavigator';
import { ExtendedReportingService as ReportingService, ShiftReport, ReportFilter } from '../../services/ReportingService';

type ReportsNavigationProp = StackNavigationProp<OwnerStackParamList, 'Reports'>;

interface Props {
  navigation: ReportsNavigationProp;
}

interface ReportData {
  shifts: any[];
  summary: {
    total_shifts: number;
    total_fuel_sold: number;
    total_revenue: number;
    average_discrepancy: number;
    flagged_shifts: number;
  };
}

export const ReportsScreen: React.FC<Props> = ({ navigation }) => {
  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [dateRange, setDateRange] = useState({
    startDate: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0], // 7 days ago
    endDate: new Date().toISOString().split('T')[0], // Today
  });
  const [selectedFilter, setSelectedFilter] = useState<'all' | 'flagged' | 'completed'>('all');

  const reportingService = new ReportingService();

  useEffect(() => {
    generateReport();
  }, []);

  const generateReport = async () => {
    setIsLoading(true);
    try {
      const startDate = new Date(dateRange.startDate);
      const endDate = new Date(dateRange.endDate);
      endDate.setHours(23, 59, 59, 999); // End of day

      const filter: ReportFilter = {
        start_date: startDate,
        end_date: endDate,
        status: selectedFilter === 'all' ? undefined : 
                selectedFilter === 'flagged' ? 'FLAGGED' : 'COMPLETED',
      };

      const report = await reportingService.generateShiftReport(startDate, endDate, filter);
      const shifts = await reportingService.getShiftsByDateRange(startDate, endDate, filter);

      // Calculate summary metrics
      const totalShifts = shifts.length;
      const totalFuelSold = shifts.reduce((sum, shift) => sum + (shift.fuel_sold || 0), 0);
      const totalRevenue = shifts.reduce((sum, shift) => {
        if (shift.fuel_sold && shift.expected_cash) {
          return sum + (shift.fuel_sold * (shift.expected_cash / shift.fuel_sold));
        }
        return sum;
      }, 0);
      
      const shiftsWithDiscrepancy = shifts.filter(s => 
        s.expected_cash && s.actual_cash
      );
      
      const totalDiscrepancy = shiftsWithDiscrepancy.reduce((sum, shift) => {
        const discrepancy = Math.abs(shift.expected_cash! - (shift.actual_cash! + (shift.cash_used || 0)));
        return sum + discrepancy;
      }, 0);
      
      const averageDiscrepancy = shiftsWithDiscrepancy.length > 0 ? 
        totalDiscrepancy / shiftsWithDiscrepancy.length : 0;
      
      const flaggedShifts = shifts.filter(s => s.status === 'FLAGGED').length;

      setReportData({
        shifts,
        summary: {
          total_shifts: totalShifts,
          total_fuel_sold: totalFuelSold,
          total_revenue: totalRevenue,
          average_discrepancy: averageDiscrepancy,
          flagged_shifts: flaggedShifts,
        },
      });
    } catch (error) {
      Alert.alert('Error', 'Failed to generate report');
    } finally {
      setIsLoading(false);
    }
  };

  const handleExportReport = async (format: 'excel' | 'pdf') => {
    try {
      const startDate = new Date(dateRange.startDate);
      const endDate = new Date(dateRange.endDate);
      
      if (format === 'excel') {
        await reportingService.exportToExcelByDateRange(startDate, endDate);
        Alert.alert('Success', 'Report exported to Excel successfully');
      } else {
        await reportingService.exportToPDFByDateRange(startDate, endDate);
        Alert.alert('Success', 'Report exported to PDF successfully');
      }
    } catch (error) {
      Alert.alert('Error', `Failed to export report to ${format.toUpperCase()}`);
    }
  };

  const renderShiftItem = ({ item }: { item: any }) => {
    const discrepancy = item.expected_cash && item.actual_cash ? 
      item.expected_cash - (item.actual_cash + (item.cash_used || 0)) : 0;

    return (
      <View style={styles.shiftItem}>
        <View style={styles.shiftHeader}>
          <Text style={styles.shiftDate}>
            {new Date(item.start_time).toLocaleDateString()}
          </Text>
          <View style={[
            styles.statusBadge,
            item.status === 'FLAGGED' ? styles.statusFlagged :
            item.status === 'COMPLETED' ? styles.statusCompleted :
            styles.statusActive
          ]}>
            <Text style={styles.statusText}>{item.status}</Text>
          </View>
        </View>
        
        <View style={styles.shiftDetails}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Shift Type:</Text>
            <Text style={styles.detailValue}>{item.shift_type}</Text>
          </View>
          
          {item.fuel_sold && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Fuel Sold:</Text>
              <Text style={styles.detailValue}>{item.fuel_sold.toFixed(2)} L</Text>
            </View>
          )}
          
          {item.expected_cash && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Expected Cash:</Text>
              <Text style={styles.detailValue}>₹{item.expected_cash.toFixed(2)}</Text>
            </View>
          )}
          
          {item.actual_cash && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Actual Cash:</Text>
              <Text style={styles.detailValue}>₹{item.actual_cash.toFixed(2)}</Text>
            </View>
          )}
          
          {item.expected_cash && item.actual_cash && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Discrepancy:</Text>
              <Text style={[
                styles.detailValue,
                discrepancy > 0 ? styles.discrepancyPositive : 
                discrepancy < 0 ? styles.discrepancyNegative : 
                styles.discrepancyZero
              ]}>
                ₹{discrepancy.toFixed(2)}
              </Text>
            </View>
          )}
        </View>
      </View>
    );
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.content}>
        <View style={styles.filtersSection}>
          <Text style={styles.sectionTitle}>Report Filters</Text>
          
          <View style={styles.dateFilters}>
            <View style={styles.dateInputGroup}>
              <Text style={styles.inputLabel}>Start Date</Text>
              <TextInput
                style={styles.dateInput}
                value={dateRange.startDate}
                onChangeText={(text) => setDateRange(prev => ({ ...prev, startDate: text }))}
                placeholder="YYYY-MM-DD"
              />
            </View>
            
            <View style={styles.dateInputGroup}>
              <Text style={styles.inputLabel}>End Date</Text>
              <TextInput
                style={styles.dateInput}
                value={dateRange.endDate}
                onChangeText={(text) => setDateRange(prev => ({ ...prev, endDate: text }))}
                placeholder="YYYY-MM-DD"
              />
            </View>
          </View>

          <View style={styles.statusFilters}>
            <TouchableOpacity
              style={[styles.filterButton, selectedFilter === 'all' && styles.filterButtonActive]}
              onPress={() => setSelectedFilter('all')}
            >
              <Text style={[styles.filterButtonText, selectedFilter === 'all' && styles.filterButtonTextActive]}>
                All Shifts
              </Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={[styles.filterButton, selectedFilter === 'completed' && styles.filterButtonActive]}
              onPress={() => setSelectedFilter('completed')}
            >
              <Text style={[styles.filterButtonText, selectedFilter === 'completed' && styles.filterButtonTextActive]}>
                Completed
              </Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={[styles.filterButton, selectedFilter === 'flagged' && styles.filterButtonActive]}
              onPress={() => setSelectedFilter('flagged')}
            >
              <Text style={[styles.filterButtonText, selectedFilter === 'flagged' && styles.filterButtonTextActive]}>
                Flagged
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[styles.generateButton, isLoading && styles.generateButtonDisabled]}
            onPress={generateReport}
            disabled={isLoading}
          >
            <Text style={styles.generateButtonText}>
              {isLoading ? 'Generating...' : 'Generate Report'}
            </Text>
          </TouchableOpacity>
        </View>

        {reportData && (
          <>
            <View style={styles.summarySection}>
              <Text style={styles.sectionTitle}>Report Summary</Text>
              <View style={styles.summaryGrid}>
                <View style={styles.summaryCard}>
                  <Text style={styles.summaryNumber}>{reportData.summary.total_shifts}</Text>
                  <Text style={styles.summaryLabel}>Total Shifts</Text>
                </View>
                <View style={styles.summaryCard}>
                  <Text style={styles.summaryNumber}>{reportData.summary.total_fuel_sold.toFixed(0)}L</Text>
                  <Text style={styles.summaryLabel}>Fuel Sold</Text>
                </View>
                <View style={styles.summaryCard}>
                  <Text style={styles.summaryNumber}>₹{reportData.summary.total_revenue.toFixed(0)}</Text>
                  <Text style={styles.summaryLabel}>Revenue</Text>
                </View>
                <View style={styles.summaryCard}>
                  <Text style={styles.summaryNumber}>₹{reportData.summary.average_discrepancy.toFixed(0)}</Text>
                  <Text style={styles.summaryLabel}>Avg. Discrepancy</Text>
                </View>
              </View>
            </View>

            <View style={styles.exportSection}>
              <Text style={styles.sectionTitle}>Export Options</Text>
              <View style={styles.exportButtons}>
                <TouchableOpacity
                  style={styles.exportButton}
                  onPress={() => handleExportReport('excel')}
                >
                  <Text style={styles.exportButtonText}>📊 Export to Excel</Text>
                </TouchableOpacity>
                
                <TouchableOpacity
                  style={styles.exportButton}
                  onPress={() => handleExportReport('pdf')}
                >
                  <Text style={styles.exportButtonText}>📄 Export to PDF</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.shiftsSection}>
              <Text style={styles.sectionTitle}>
                Shift Details ({reportData.shifts.length} shifts)
              </Text>
              <FlatList
                data={reportData.shifts}
                renderItem={renderShiftItem}
                keyExtractor={(item) => item.id}
                scrollEnabled={false}
                showsVerticalScrollIndicator={false}
              />
            </View>
          </>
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
  content: {
    padding: 20,
  },
  filtersSection: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 15,
  },
  dateFilters: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 15,
  },
  dateInputGroup: {
    flex: 1,
    marginHorizontal: 5,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 5,
  },
  dateInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  statusFilters: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  filterButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ddd',
    marginHorizontal: 2,
    alignItems: 'center',
  },
  filterButtonActive: {
    backgroundColor: '#4CAF50',
    borderColor: '#4CAF50',
  },
  filterButtonText: {
    fontSize: 14,
    color: '#666',
  },
  filterButtonTextActive: {
    color: '#fff',
    fontWeight: '600',
  },
  generateButton: {
    backgroundColor: '#2196F3',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  generateButtonDisabled: {
    backgroundColor: '#ccc',
  },
  generateButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  summarySection: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  summaryCard: {
    width: '48%',
    backgroundColor: '#f8f9fa',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
    alignItems: 'center',
  },
  summaryNumber: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#4CAF50',
    marginBottom: 4,
  },
  summaryLabel: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
  },
  exportSection: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
  },
  exportButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  exportButton: {
    flex: 1,
    backgroundColor: '#FF9800',
    padding: 15,
    borderRadius: 8,
    marginHorizontal: 5,
    alignItems: 'center',
  },
  exportButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  shiftsSection: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
  },
  shiftItem: {
    backgroundColor: '#f8f9fa',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
    borderLeftWidth: 4,
    borderLeftColor: '#4CAF50',
  },
  shiftHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  shiftDate: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusFlagged: {
    backgroundColor: '#F44336',
  },
  statusCompleted: {
    backgroundColor: '#4CAF50',
  },
  statusActive: {
    backgroundColor: '#2196F3',
  },
  statusText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#fff',
  },
  shiftDetails: {
    gap: 5,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  detailLabel: {
    fontSize: 14,
    color: '#666',
  },
  detailValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },
  discrepancyPositive: {
    color: '#F44336',
  },
  discrepancyNegative: {
    color: '#FF9800',
  },
  discrepancyZero: {
    color: '#4CAF50',
  },
});