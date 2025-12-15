import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
} from 'react-native';
import { StackNavigationProp } from '@react-navigation/stack';
import { RouteProp } from '@react-navigation/native';
import { ManagerStackParamList } from '../../navigation/ManagerNavigator';
import { Shift, Dispenser, ShiftStatus, DiscrepancyAlert } from '../../types';
import { ShiftRepository } from '../../repositories/ShiftRepository';
import { DispenserRepository } from '../../repositories/DispenserRepository';
import { AlertService } from '../../services/AlertService';

type ShiftReviewNavigationProp = StackNavigationProp<ManagerStackParamList, 'ShiftReview'>;
type ShiftReviewRouteProp = RouteProp<ManagerStackParamList, 'ShiftReview'>;

interface Props {
  navigation: ShiftReviewNavigationProp;
  route: ShiftReviewRouteProp;
}

export const ShiftReviewScreen: React.FC<Props> = ({ navigation, route }) => {
  const { shiftId } = route.params;
  
  const [shift, setShift] = useState<Shift | null>(null);
  const [dispenser, setDispenser] = useState<Dispenser | null>(null);
  const [relatedAlerts, setRelatedAlerts] = useState<DiscrepancyAlert[]>([]);
  const [managerNotes, setManagerNotes] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isApproving, setIsApproving] = useState(false);

  const shiftRepository = new ShiftRepository();
  const dispenserRepository = new DispenserRepository();
  const alertService = new AlertService();

  useEffect(() => {
    loadShiftData();
  }, [shiftId]);

  const loadShiftData = async () => {
    try {
      const shiftData = await shiftRepository.findById(shiftId);
      if (!shiftData) {
        Alert.alert('Error', 'Shift not found');
        navigation.goBack();
        return;
      }
      setShift(shiftData);

      const dispenserData = await dispenserRepository.findById(shiftData.dispenser_id);
      setDispenser(dispenserData);

      // Load related alerts
      const alerts = await alertService.getAlertsByShiftId(shiftId);
      setRelatedAlerts(alerts);
    } catch (error) {
      Alert.alert('Error', 'Failed to load shift data');
    } finally {
      setIsLoading(false);
    }
  };

  const handleApproveShift = async () => {
    if (!managerNotes.trim()) {
      Alert.alert('Missing Information', 'Please provide manager notes before approving');
      return;
    }

    setIsApproving(true);
    try {
      // Update shift status to completed with manager notes
      await shiftRepository.addManagerNotes(shiftId, managerNotes.trim());
      await shiftRepository.updateStatus(shiftId, ShiftStatus.COMPLETED);
      
      // Resolve any related alerts
      for (const alert of relatedAlerts.filter(a => !a.resolved)) {
        await alertService.resolveAlert(alert.id, `Approved by manager: ${managerNotes.trim()}`);
      }
      
      Alert.alert(
        'Success',
        'Shift approved successfully',
        [
          {
            text: 'OK',
            onPress: () => navigation.goBack(),
          },
        ]
      );
    } catch (error) {
      Alert.alert('Error', 'Failed to approve shift');
    } finally {
      setIsApproving(false);
    }
  };

  const calculateDiscrepancy = (): number => {
    if (!shift || !shift.expected_cash || !shift.actual_cash) return 0;
    return shift.expected_cash - (shift.actual_cash + (shift.cash_used || 0));
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'HIGH': return '#F44336';
      case 'MEDIUM': return '#FF9800';
      case 'LOW': return '#FFC107';
      default: return '#666';
    }
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <Text>Loading shift details...</Text>
      </View>
    );
  }

  if (!shift || !dispenser) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorText}>Shift or dispenser data not found</Text>
        <TouchableOpacity 
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Text style={styles.backButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const discrepancy = calculateDiscrepancy();

  return (
    <ScrollView style={styles.container}>
      <View style={styles.content}>
        <View style={styles.shiftHeader}>
          <Text style={styles.shiftTitle}>
            {dispenser.dispenser_code} - {dispenser.fuel_type}
          </Text>
          <View style={[
            styles.statusBadge,
            shift.status === ShiftStatus.FLAGGED ? styles.statusFlagged :
            shift.status === ShiftStatus.COMPLETED ? styles.statusCompleted :
            styles.statusActive
          ]}>
            <Text style={styles.statusText}>{shift.status}</Text>
          </View>
        </View>

        <View style={styles.shiftDetails}>
          <Text style={styles.sectionTitle}>Shift Information</Text>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Shift Type:</Text>
            <Text style={styles.detailValue}>{shift.shift_type}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Start Time:</Text>
            <Text style={styles.detailValue}>{shift.start_time.toLocaleString()}</Text>
          </View>
          {shift.end_time && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>End Time:</Text>
              <Text style={styles.detailValue}>{shift.end_time.toLocaleString()}</Text>
            </View>
          )}
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Opening Reading:</Text>
            <Text style={styles.detailValue}>{shift.opening_reading.toFixed(2)} L</Text>
          </View>
          {shift.closing_reading && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Closing Reading:</Text>
              <Text style={styles.detailValue}>{shift.closing_reading.toFixed(2)} L</Text>
            </View>
          )}
          {shift.fuel_sold && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Fuel Sold:</Text>
              <Text style={styles.detailValue}>{shift.fuel_sold.toFixed(2)} L</Text>
            </View>
          )}
        </View>

        <View style={styles.cashDetails}>
          <Text style={styles.sectionTitle}>Cash Reconciliation</Text>
          {shift.expected_cash && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Expected Cash:</Text>
              <Text style={styles.detailValue}>₹{shift.expected_cash.toFixed(2)}</Text>
            </View>
          )}
          {shift.actual_cash && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Actual Cash:</Text>
              <Text style={styles.detailValue}>₹{shift.actual_cash.toFixed(2)}</Text>
            </View>
          )}
          {shift.digital_payments && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Digital Payments:</Text>
              <Text style={styles.detailValue}>₹{shift.digital_payments.toFixed(2)}</Text>
            </View>
          )}
          {shift.cash_used && shift.cash_used > 0 && (
            <>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Cash Used:</Text>
                <Text style={styles.detailValue}>₹{shift.cash_used.toFixed(2)}</Text>
              </View>
              {shift.cash_usage_reason && (
                <View style={styles.reasonRow}>
                  <Text style={styles.detailLabel}>Reason:</Text>
                  <Text style={styles.reasonText}>{shift.cash_usage_reason}</Text>
                </View>
              )}
            </>
          )}
          
          {shift.expected_cash && shift.actual_cash && (
            <View style={[styles.discrepancyRow, discrepancy !== 0 && styles.discrepancyHighlight]}>
              <Text style={styles.discrepancyLabel}>Discrepancy:</Text>
              <Text style={[
                styles.discrepancyValue,
                discrepancy > 0 ? styles.discrepancyPositive : 
                discrepancy < 0 ? styles.discrepancyNegative : 
                styles.discrepancyZero
              ]}>
                ₹{discrepancy.toFixed(2)}
              </Text>
            </View>
          )}
        </View>

        {relatedAlerts.length > 0 && (
          <View style={styles.alertsSection}>
            <Text style={styles.sectionTitle}>Related Alerts</Text>
            {relatedAlerts.map((alert) => (
              <View key={alert.id} style={styles.alertItem}>
                <View style={styles.alertHeader}>
                  <Text style={styles.alertType}>{alert.type}</Text>
                  <View style={[styles.severityBadge, { backgroundColor: getSeverityColor(alert.severity) }]}>
                    <Text style={styles.severityText}>{alert.severity}</Text>
                  </View>
                </View>
                <Text style={styles.alertMessage}>{alert.message}</Text>
                <Text style={styles.alertTime}>
                  {alert.created_at.toLocaleString()}
                </Text>
                {alert.resolved && (
                  <Text style={styles.resolvedText}>✓ Resolved</Text>
                )}
              </View>
            ))}
          </View>
        )}

        <View style={styles.notesSection}>
          <Text style={styles.sectionTitle}>Manager Review Notes</Text>
          <TextInput
            style={styles.notesInput}
            value={managerNotes}
            onChangeText={setManagerNotes}
            placeholder="Enter your review notes and approval comments..."
            multiline
            numberOfLines={6}
            textAlignVertical="top"
            editable={!isApproving}
          />
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.approveButton, isApproving && styles.approveButtonDisabled]}
            onPress={handleApproveShift}
            disabled={isApproving}
          >
            <Text style={styles.approveButtonText}>
              {isApproving ? 'Approving...' : 'Approve Shift'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.cancelButton}
            onPress={() => navigation.goBack()}
            disabled={isApproving}
          >
            <Text style={styles.cancelButtonText}>Back to Dashboard</Text>
          </TouchableOpacity>
        </View>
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
  backButton: {
    backgroundColor: '#FF9800',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  backButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  shiftHeader: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  shiftTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    flex: 1,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 15,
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
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
  },
  cashDetails: {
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
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  detailLabel: {
    fontSize: 14,
    color: '#666',
    flex: 1,
  },
  detailValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    flex: 1,
    textAlign: 'right',
  },
  reasonRow: {
    marginBottom: 8,
  },
  reasonText: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
    fontStyle: 'italic',
  },
  discrepancyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#eee',
  },
  discrepancyHighlight: {
    backgroundColor: '#FFF3E0',
    marginHorizontal: -10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 4,
  },
  discrepancyLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
  },
  discrepancyValue: {
    fontSize: 16,
    fontWeight: 'bold',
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
  alertsSection: {
    marginBottom: 20,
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
  resolvedText: {
    fontSize: 12,
    color: '#4CAF50',
    fontWeight: '600',
    marginTop: 4,
  },
  notesSection: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
  },
  notesInput: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    paddingHorizontal: 15,
    paddingVertical: 12,
    fontSize: 14,
    backgroundColor: '#fff',
    height: 120,
  },
  actions: {
    gap: 15,
  },
  approveButton: {
    backgroundColor: '#4CAF50',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  approveButtonDisabled: {
    backgroundColor: '#ccc',
  },
  approveButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  cancelButton: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#ddd',
  },
  cancelButtonText: {
    color: '#666',
    fontSize: 16,
    fontWeight: '600',
  },
});