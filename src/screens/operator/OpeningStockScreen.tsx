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
import { useAuth } from '../../hooks/useAuth';
import { Dispenser, ShiftType } from '../../types';
import { StockManagementService } from '../../services/StockManagementService';
import { ShiftRepository } from '../../repositories/ShiftRepository';
import { DispenserRepository } from '../../repositories/DispenserRepository';
import { useStockEntryValidation } from '../../hooks/useFormValidation';
import { ErrorDisplay } from '../../components/ErrorDisplay';
import { AppError } from '../../utils/ErrorHandlingUtils';

type OpeningStockNavigationProp = StackNavigationProp<OperatorStackParamList, 'OpeningStock'>;
type OpeningStockRouteProp = RouteProp<OperatorStackParamList, 'OpeningStock'>;

interface Props {
  navigation: OpeningStockNavigationProp;
  route: OpeningStockRouteProp;
}

export const OpeningStockScreen: React.FC<Props> = ({ navigation, route }) => {
  const { dispenserId } = route.params;
  const { user } = useAuth();
  
  const [dispenser, setDispenser] = useState<Dispenser | null>(null);
  const [previousReading, setPreviousReading] = useState<number | null>(null);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [submitError, setSubmitError] = useState<AppError | null>(null);

  // Use form validation hook
  const {
    getFieldProps,
    isValid,
    isSubmitting,
    submitForm,
    errors,
    setSubmitting
  } = useStockEntryValidation({
    openingReading: ''
  });

  const shiftRepository = new ShiftRepository();
  const dispenserRepository = new DispenserRepository();
  const stockService = new StockManagementService(shiftRepository, dispenserRepository);

  useEffect(() => {
    loadDispenserData();
  }, [dispenserId]);

  const loadDispenserData = async () => {
    try {
      const dispenserData = await dispenserRepository.findById(dispenserId);
      setDispenser(dispenserData);

      // Get previous closing reading for validation
      const validationResult = await stockService.validateStockReading(
        dispenserId, 
        0, // dummy value for now
        'opening'
      );
      
      if (validationResult.previousReading !== undefined) {
        setPreviousReading(validationResult.previousReading);
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to load dispenser data');
    } finally {
      setIsLoadingData(false);
    }
  };

  const getCurrentShiftType = (): ShiftType => {
    const hour = new Date().getHours();
    if (hour >= 6 && hour < 14) return ShiftType.MORNING;
    if (hour >= 14 && hour < 22) return ShiftType.EVENING;
    return ShiftType.NIGHT;
  };

  const handleSubmit = async () => {
    setSubmitError(null);
    
    await submitForm(async (values) => {
      const reading = parseFloat(values.openingReading);
      
      // Additional validation for previous reading
      if (previousReading !== null && reading < previousReading) {
        throw new Error(`Opening reading (${reading}) must be greater than or equal to previous closing reading (${previousReading})`);
      }

      const result = await stockService.createShiftWithOpeningStock(
        dispenserId,
        user?.id || '',
        getCurrentShiftType(),
        reading
      );

      if (result.success) {
        Alert.alert(
          'Success',
          result.userMessage || 'Opening stock recorded successfully',
          [
            {
              text: 'OK',
              onPress: () => navigation.goBack(),
            },
          ]
        );
      } else {
        if (result.error) {
          setSubmitError(result.error);
        } else {
          throw new Error('Failed to record opening stock');
        }
      }
    }).catch((error) => {
      if (error instanceof Error) {
        Alert.alert('Error', error.message);
      }
    });
  };

  const handleRetry = () => {
    setSubmitError(null);
    handleSubmit();
  };

  if (isLoadingData) {
    return (
      <View style={styles.loadingContainer}>
        <Text>Loading dispenser data...</Text>
      </View>
    );
  }

  if (!dispenser) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorMessage}>Dispenser not found</Text>
        <TouchableOpacity 
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Text style={styles.backButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView 
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView style={styles.scrollContainer}>
        <View style={styles.content}>
          <View style={styles.dispenserInfo}>
            <Text style={styles.dispenserTitle}>
              {dispenser.dispenser_code} - {dispenser.fuel_type}
            </Text>
            <Text style={styles.shiftInfo}>
              Shift: {getCurrentShiftType()}
            </Text>
            <Text style={styles.timeInfo}>
              Time: {new Date().toLocaleString()}
            </Text>
          </View>

          {previousReading !== null && (
            <View style={styles.previousReadingCard}>
              <Text style={styles.previousReadingLabel}>Previous Closing Reading:</Text>
              <Text style={styles.previousReadingValue}>
                {previousReading.toFixed(2)} L
              </Text>
            </View>
          )}

          <View style={styles.form}>
            <Text style={styles.label}>Opening Stock Reading (Liters)</Text>
            <TextInput
              style={[
                styles.input,
                getFieldProps('openingReading').error ? styles.inputError : null
              ]}
              {...getFieldProps('openingReading')}
              placeholder="Enter opening reading"
              keyboardType="numeric"
              editable={!isSubmitting}
            />
            
            {getFieldProps('openingReading').error && (
              <Text style={styles.errorText}>
                {getFieldProps('openingReading').error}
              </Text>
            )}
            
            <Text style={styles.helpText}>
              Enter the current meter reading from the dispenser
            </Text>

            {previousReading !== null && (
              <Text style={styles.validationText}>
                Reading must be ≥ {previousReading.toFixed(2)} L
              </Text>
            )}
          </View>

          {/* Display form validation errors */}
          {errors.length > 0 && (
            <View style={styles.errorsContainer}>
              {errors.map((error, index) => (
                <Text key={index} style={styles.errorText}>
                  • {error.message}
                </Text>
              ))}
            </View>
          )}

          {/* Display submit error */}
          {submitError && (
            <ErrorDisplay
              error={submitError}
              onRetry={handleRetry}
              onDismiss={() => setSubmitError(null)}
              inline={true}
            />
          )}

          <View style={styles.actions}>
            <TouchableOpacity
              style={[
                styles.submitButton, 
                (isSubmitting || !isValid) && styles.submitButtonDisabled
              ]}
              onPress={handleSubmit}
              disabled={isSubmitting || !isValid}
            >
              <Text style={styles.submitButtonText}>
                {isSubmitting ? 'Recording...' : 'Record Opening Stock'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => navigation.goBack()}
              disabled={isSubmitting}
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
  errorMessage: {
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
  dispenserInfo: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
    borderLeftWidth: 4,
    borderLeftColor: '#2196F3',
  },
  dispenserTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 8,
  },
  shiftInfo: {
    fontSize: 16,
    color: '#666',
    marginBottom: 4,
  },
  timeInfo: {
    fontSize: 14,
    color: '#999',
  },
  previousReadingCard: {
    backgroundColor: '#E8F5E8',
    padding: 15,
    borderRadius: 8,
    marginBottom: 20,
    borderLeftWidth: 4,
    borderLeftColor: '#4CAF50',
  },
  previousReadingLabel: {
    fontSize: 14,
    color: '#2E7D32',
    marginBottom: 4,
  },
  previousReadingValue: {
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
  inputError: {
    borderColor: '#F44336',
    borderWidth: 2,
  },
  errorText: {
    color: '#F44336',
    fontSize: 14,
    marginTop: 4,
    marginBottom: 8,
  },
  errorsContainer: {
    backgroundColor: '#FFEBEE',
    padding: 12,
    borderRadius: 8,
    marginBottom: 20,
    borderLeftWidth: 4,
    borderLeftColor: '#F44336',
  },
});