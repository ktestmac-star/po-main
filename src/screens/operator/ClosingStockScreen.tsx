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
import { StockManagementService } from '../../services/StockManagementService';
import { ShiftRepository } from '../../repositories/ShiftRepository';
import { DispenserRepository } from '../../repositories/DispenserRepository';

type ClosingStockNavigationProp = StackNavigationProp<OperatorStackParamList, 'ClosingStock'>;
type ClosingStockRouteProp = RouteProp<OperatorStackParamList, 'ClosingStock'>;

interface Props {
  navigation: ClosingStockNavigationProp;
  route: ClosingStockRouteProp;
}

export const ClosingStockScreen: React.FC<Props> = ({ navigation, route }) => {
  const { shiftId } = route.params;
  
  const [shift, setShift] = useState<Shift | null>(null);
  const [dispenser, setDispenser] = useState<Dispenser | null>(null);
  const [closingReading, setClosingReading] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(true);

  const shiftRepository = new ShiftRepository();
  const dispenserRepository = new DispenserRepository();
  const stockService = new StockManagementService(shiftRepository, dispenserRepository);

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

  const calculateFuelSold = (opening: number, closing: number): number => {
    return closing - opening;
  };

  const calculateExpectedCash = (fuelSold: number, price: number): number => {
    return fuelSold * price;
  };

  const handleSubmit = async () => {
    const reading = parseFloat(closingReading);
    
    if (isNaN(reading) || reading < 0) {
      Alert.alert('Invalid Input', 'Please enter a valid positive number');
      return;
    }

    if (!shift || shift.opening_reading === undefined) {
      Alert.alert('Error', 'Opening reading not found');
      return;
    }

    if (reading < shift.opening_reading) {
      Alert.alert(
        'Invalid Reading', 
        `Closing reading (${reading}) must be greater than or equal to opening reading (${shift.opening_reading})`
      );
      return;
    }

    setIsLoading(true);
    try {
      const result = await stockService.recordClosingStock(shiftId, reading);

      if (result.success) {
        Alert.alert(
          'Success',
          'Closing stock recorded successfully',
          [
            {
              text: 'OK',
              onPress: () => navigation.goBack(),
            },
          ]
        );
      } else {
        Alert.alert('Error', result.error || 'Failed to record closing stock');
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

  if (!shift || !dispenser) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorText}>Shift or dispenser not found</Text>
        <TouchableOpacity 
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Text style={styles.backButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const fuelSoldPreview = closingReading ? 
    calculateFuelSold(shift.opening_reading, parseFloat(closingReading) || 0) : 0;
  
  const expectedCashPreview = fuelSoldPreview > 0 ? 
    calculateExpectedCash(fuelSoldPreview, dispenser.current_price) : 0;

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
              Started: {shift.start_time.toLocaleString()}
            </Text>
          </View>

          <View style={styles.openingReadingCard}>
            <Text style={styles.openingReadingLabel}>Opening Reading:</Text>
            <Text style={styles.openingReadingValue}>
              {shift.opening_reading.toFixed(2)} L
            </Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.label}>Closing Stock Reading (Liters)</Text>
            <TextInput
              style={styles.input}
              value={closingReading}
              onChangeText={setClosingReading}
              placeholder="Enter closing reading"
              keyboardType="numeric"
              editable={!isLoading}
            />
            
            <Text style={styles.helpText}>
              Enter the current meter reading from the dispenser
            </Text>

            <Text style={styles.validationText}>
              Reading must be ≥ {shift.opening_reading.toFixed(2)} L
            </Text>
          </View>

          {closingReading && parseFloat(closingReading) >= shift.opening_reading && (
            <View style={styles.calculationCard}>
              <Text style={styles.calculationTitle}>Calculation Preview</Text>
              <View style={styles.calculationRow}>
                <Text style={styles.calculationLabel}>Fuel Sold:</Text>
                <Text style={styles.calculationValue}>
                  {fuelSoldPreview.toFixed(2)} L
                </Text>
              </View>
              <View style={styles.calculationRow}>
                <Text style={styles.calculationLabel}>Price per Liter:</Text>
                <Text style={styles.calculationValue}>
                  ₹{dispenser.current_price.toFixed(2)}
                </Text>
              </View>
              <View style={styles.calculationRow}>
                <Text style={styles.calculationLabel}>Expected Cash:</Text>
                <Text style={styles.calculationValueHighlight}>
                  ₹{expectedCashPreview.toFixed(2)}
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
                {isLoading ? 'Recording...' : 'Record Closing Stock'}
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
    fontSize: 18,
    color: '#F44336',
    marginBottom: 20,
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
  openingReadingCard: {
    backgroundColor: '#E8F5E8',
    padding: 15,
    borderRadius: 8,
    marginBottom: 20,
    borderLeftWidth: 4,
    borderLeftColor: '#4CAF50',
  },
  openingReadingLabel: {
    fontSize: 14,
    color: '#2E7D32',
    marginBottom: 4,
  },
  openingReadingValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2E7D32',
  },
  form: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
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
    fontSize: 18,
    backgroundColor: '#fff',
    marginBottom: 10,
  },
  helpText: {
    fontSize: 14,
    color: '#666',
    fontStyle: 'italic',
  },
  validationText: {
    fontSize: 14,
    color: '#FF9800',
    marginTop: 8,
    fontWeight: '600',
  },
  calculationCard: {
    backgroundColor: '#FFF3E0',
    padding: 15,
    borderRadius: 8,
    marginBottom: 20,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  calculationTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#E65100',
    marginBottom: 10,
  },
  calculationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  calculationLabel: {
    fontSize: 14,
    color: '#BF360C',
  },
  calculationValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#BF360C',
  },
  calculationValueHighlight: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#E65100',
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