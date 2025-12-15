import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { StackNavigationProp } from '@react-navigation/stack';
import { RouteProp } from '@react-navigation/native';
import { OperatorStackParamList } from '../../navigation/OperatorNavigator';
import { Shift, Dispenser } from '../../types';
import { CashReconciliationService, CashEntryData } from '../../services/CashReconciliationService';
import { ShiftRepository } from '../../repositories/ShiftRepository';
import { DispenserRepository } from '../../repositories/DispenserRepository';

type CashReconciliationNavigationProp = StackNavigationProp<OperatorStackParamList, 'CashReconciliation'>;
type CashReconciliationRouteProp = RouteProp<OperatorStackParamList, 'CashReconciliation'>;

interface Props {
  navigation: CashReconciliationNavigationProp;
  route: CashReconciliationRouteProp;
}

export const CashReconciliationScreen: React.FC<Props> = ({ navigation, route }) => {
  const { shiftId } = route.params;
  
  const [shift, setShift] = useState<Shift | null>(null);
  const [dispenser, setDispenser] = useState<Dispenser | null>(null);
  const [actualCash, setActualCash] = useState('');
  const [digitalPayments, setDigitalPayments] = useState('');
  const [cashUsed, setCashUsed] = useState('');
  const [cashUsageReason, setCashUsageReason] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(true);

  const shiftRepository = new ShiftRepository();
  const dispenserRepository = new DispenserRepository();
  const cashService = new CashReconciliationService(shiftRepository, dispenserRepository);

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
    } catch (error) {
      Alert.alert('Error', 'Failed to load shift data');
    } finally {
      setIsLoadingData(false);
    }
  };

  const calculateDiscrepancy = (): number => {
    if (!shift || shift.fuel_sold === undefined || !dispenser) return 0;
    
    const expectedCash = shift.fuel_sold * dispenser.current_price;
    const actualCashValue = parseFloat(actualCash) || 0;
    const cashUsedValue = parseFloat(cashUsed) || 0;
    
    return expectedCash - (actualCashValue + cashUsedValue);
  };

  const handleSubmit = async () => {
    const actualCashValue = parseFloat(actualCash);
    const digitalPaymentsValue = parseFloat(digitalPayments) || 0;
    const cashUsedValue = parseFloat(cashUsed) || 0;
    
    if (isNaN(actualCashValue) || actualCashValue < 0) {
      Alert.alert('Invalid Input', 'Please enter a valid actual cash amount');
      return;
    }

    if (digitalPaymentsValue < 0) {
      Alert.alert('Invalid Input', 'Digital payments cannot be negative');
      return;
    }

    if (cashUsedValue < 0) {
      Alert.alert('Invalid Input', 'Cash used cannot be negative');
      return;
    }

    if (cashUsedValue > 0 && !cashUsageReason.trim()) {
      Alert.alert('Missing Information', 'Please provide a reason for cash usage');
      return;
    }

    const cashData: CashEntryData = {
      actual_cash: actualCashValue,
      digital_payments: digitalPaymentsValue,
      cash_used: cashUsedValue > 0 ? cashUsedValue : undefined,
      cash_usage_reason: cashUsedValue > 0 ? cashUsageReason.trim() : undefined,
    };

    setIsLoading(true);
    try {
      const result = await cashService.recordCashEntry(shiftId, cashData);

      if (result.success) {
        const hasDiscrepancies = result.discrepancies && result.discrepancies.length > 0;
        
        Alert.alert(
          'Success',
          hasDiscrepancies 
            ? 'Cash reconciliation completed. Discrepancies detected - shift flagged for manager review.'
            : 'Cash reconciliation completed successfully.',
          [
            {
              text: 'OK',
              onPress: () => navigation.goBack(),
            },
          ]
        );
      } else {
        Alert.alert('Error', result.error || 'Failed to record cash reconciliation');
      }
    } catch (error) {
      Alert.alert('Error', 'An unexpected error occurred');
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoadingData) {
    return (
      <View style={styles.loadingContainer}>
        <Text>Loading shift data...</Text>
      </View>
    );
  }

  if (!shift || !dispenser || shift.fuel_sold === undefined) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorText}>
          Shift data incomplete. Please ensure closing stock is recorded first.
        </Text>
        <TouchableOpacity 
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Text style={styles.backButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const expectedCash = shift.fuel_sold * dispenser.current_price;
  const discrepancy = calculateDiscrepancy();

  return (
    <KeyboardAvoidingView 
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView style={styles.scrollContainer}>
        <View style={styles.content}>
          <View style={styles.shiftInfo}>
            <Text style={styles.shiftTitle}>
              {dispenser.dispenser_code} - {dispenser.fuel_type}
            </Text>
            <Text style={styles.shiftDetail}>
              Shift: {shift.shift_type}
            </Text>
            <Text style={styles.shiftDetail}>
              Fuel Sold: {shift.fuel_sold.toFixed(2)} L
            </Text>
          </View>

          <View style={styles.expectedCashCard}>
            <Text style={styles.expectedCashLabel}>Expected Cash:</Text>
            <Text style={styles.expectedCashValue}>
              ₹{expectedCash.toFixed(2)}
            </Text>
            <Text style={styles.calculationDetail}>
              {shift.fuel_sold.toFixed(2)} L × ₹{dispenser.current_price.toFixed(2)}/L
            </Text>
          </View>

          <View style={styles.form}>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>Actual Cash Collected (₹) *</Text>
              <TextInput
                style={styles.input}
                value={actualCash}
                onChangeText={setActualCash}
                placeholder="Enter actual cash amount"
                keyboardType="numeric"
                editable={!isLoading}
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Digital Payments (₹)</Text>
              <TextInput
                style={styles.input}
                value={digitalPayments}
                onChangeText={setDigitalPayments}
                placeholder="Enter digital payment amount"
                keyboardType="numeric"
                editable={!isLoading}
              />
              <Text style={styles.helpText}>
                UPI, Card payments, etc.
              </Text>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label}>Cash Used (₹)</Text>
              <TextInput
                style={styles.input}
                value={cashUsed}
                onChangeText={setCashUsed}
                placeholder="Enter cash used amount"
                keyboardType="numeric"
                editable={!isLoading}
              />
            </View>

            {parseFloat(cashUsed) > 0 && (
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Reason for Cash Usage *</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  value={cashUsageReason}
                  onChangeText={setCashUsageReason}
                  placeholder="Enter reason for using cash"
                  multiline
                  numberOfLines={3}
                  editable={!isLoading}
                />
              </View>
            )}
          </View>

          {actualCash && (
            <View style={[
              styles.discrepancyCard,
              discrepancy === 0 ? styles.discrepancyCardGreen : 
              Math.abs(discrepancy) > 100 ? styles.discrepancyCardRed : 
              styles.discrepancyCardYellow
            ]}>
              <Text style={styles.discrepancyTitle}>Reconciliation Summary</Text>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Expected Cash:</Text>
                <Text style={styles.summaryValue}>₹{expectedCash.toFixed(2)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Actual Cash:</Text>
                <Text style={styles.summaryValue}>₹{(parseFloat(actualCash) || 0).toFixed(2)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Digital Payments:</Text>
                <Text style={styles.summaryValue}>₹{(parseFloat(digitalPayments) || 0).toFixed(2)}</Text>
              </View>
              {parseFloat(cashUsed) > 0 && (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Cash Used:</Text>
                  <Text style={styles.summaryValue}>₹{(parseFloat(cashUsed) || 0).toFixed(2)}</Text>
                </View>
              )}
              <View style={[styles.summaryRow, styles.discrepancyRow]}>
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
            </View>
          )}

          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.submitButton, isLoading && styles.submitButtonDisabled]}
              onPress={handleSubmit}
              disabled={isLoading}
            >
              <Text style={styles.submitButtonText}>
                {isLoading ? 'Recording...' : 'Complete Cash Reconciliation'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => navigation.goBack()}
              disabled={isLoading}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  scrollContainer: {
    flex: 1,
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
    fontSize: 16,
    color: '#F44336',
    marginBottom: 20,
    textAlign: 'center',
  },
  backButton: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  backButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  shiftInfo: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
    borderLeftWidth: 4,
    borderLeftColor: '#2196F3',
  },
  shiftTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 8,
  },
  shiftDetail: {
    fontSize: 16,
    color: '#666',
    marginBottom: 4,
  },
  expectedCashCard: {
    backgroundColor: '#E8F5E8',
    padding: 15,
    borderRadius: 8,
    marginBottom: 20,
    borderLeftWidth: 4,
    borderLeftColor: '#4CAF50',
    alignItems: 'center',
  },
  expectedCashLabel: {
    fontSize: 14,
    color: '#2E7D32',
    marginBottom: 4,
  },
  expectedCashValue: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2E7D32',
    marginBottom: 4,
  },
  calculationDetail: {
    fontSize: 12,
    color: '#4CAF50',
  },
  form: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
  },
  inputGroup: {
    marginBottom: 20,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    paddingHorizontal: 15,
    paddingVertical: 12,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  helpText: {
    fontSize: 14,
    color: '#666',
    fontStyle: 'italic',
    marginTop: 4,
  },
  discrepancyCard: {
    padding: 15,
    borderRadius: 8,
    marginBottom: 20,
    borderLeftWidth: 4,
  },
  discrepancyCardGreen: {
    backgroundColor: '#E8F5E8',
    borderLeftColor: '#4CAF50',
  },
  discrepancyCardYellow: {
    backgroundColor: '#FFF8E1',
    borderLeftColor: '#FFC107',
  },
  discrepancyCardRed: {
    backgroundColor: '#FFEBEE',
    borderLeftColor: '#F44336',
  },
  discrepancyTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 10,
    color: '#333',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  summaryLabel: {
    fontSize: 14,
    color: '#666',
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },
  discrepancyRow: {
    borderTopWidth: 1,
    borderTopColor: '#ddd',
    paddingTop: 8,
    marginTop: 8,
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
    color: '#F44336', // Red for shortage
  },
  discrepancyNegative: {
    color: '#FF9800', // Orange for excess
  },
  discrepancyZero: {
    color: '#4CAF50', // Green for perfect match
  },
  actions: {
    gap: 15,
  },
  submitButton: {
    backgroundColor: '#4CAF50',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  submitButtonDisabled: {
    backgroundColor: '#ccc',
  },
  submitButtonText: {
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