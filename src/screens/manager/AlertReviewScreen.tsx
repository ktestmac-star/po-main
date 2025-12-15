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
import { DiscrepancyAlert, ManagerAnalysis, Shift } from '../../types';
import { AlertService } from '../../services/AlertService';
import { ShiftRepository } from '../../repositories/ShiftRepository';

type AlertReviewNavigationProp = StackNavigationProp<ManagerStackParamList, 'AlertReview'>;
type AlertReviewRouteProp = RouteProp<ManagerStackParamList, 'AlertReview'>;

interface Props {
  navigation: AlertReviewNavigationProp;
  route: AlertReviewRouteProp;
}

export const AlertReviewScreen: React.FC<Props> = ({ navigation, route }) => {
  const { alertId } = route.params;
  
  const [alert, setAlert] = useState<DiscrepancyAlert | null>(null);
  const [shift, setShift] = useState<Shift | null>(null);
  const [analysis, setAnalysis] = useState<ManagerAnalysis | null>(null);
  const [managerNotes, setManagerNotes] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isResolving, setIsResolving] = useState(false);

  const alertService = new AlertService();
  const shiftRepository = new ShiftRepository();

  useEffect(() => {
    loadAlertData();
  }, [alertId]);

  const loadAlertData = async () => {
    try {
      const alertData = await alertService.getAlertById(alertId);
      if (!alertData) {
        Alert.alert('Error', 'Alert not found');
        navigation.goBack();
        return;
      }
      setAlert(alertData);

      // Load related shift data
      const shiftData = await shiftRepository.findById(alertData.shift_id);
      setShift(shiftData);

      // Generate manager analysis
      const analysisData = await alertService.generateManagerAnalysis(alertId);
      setAnalysis(analysisData);
    } catch (error) {
      Alert.alert('Error', 'Failed to load alert data');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResolveAlert = async () => {
    if (!managerNotes.trim()) {
      Alert.alert('Missing Information', 'Please provide manager notes before resolving');
      return;
    }

    setIsResolving(true);
    try {
      await alertService.resolveAlert(alertId, managerNotes.trim());
      
      Alert.alert(
        'Success',
        'Alert resolved successfully',
        [
          {
            text: 'OK',
            onPress: () => navigation.goBack(),
          },
        ]
      );
    } catch (error) {
      Alert.alert('Error', 'Failed to resolve alert');
    } finally {
      setIsResolving(false);
    }
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'HIGH': return '#F44336';
      case 'MEDIUM': return '#FF9800';
      case 'LOW': return '#FFC107';
      default: return '#666';
    }
  };

  const getRiskColor = (risk: string) => {
    switch (risk) {
      case 'HIGH': return '#F44336';
      case 'MEDIUM': return '#FF9800';
      case 'LOW': return '#4CAF50';
      default: return '#666';
    }
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <Text>Loading alert details...</Text>
      </View>
    );
  }

  if (!alert || !shift) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorText}>Alert or shift data not found</Text>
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
    <ScrollView style={styles.container}>
      <View style={styles.content}>
        <View style={styles.alertHeader}>
          <View style={styles.alertTitleRow}>
            <Text style={styles.alertType}>{alert.type} Alert</Text>
            <View style={[styles.severityBadge, { backgroundColor: getSeverityColor(alert.severity) }]}>
              <Text style={styles.severityText}>{alert.severity}</Text>
            </View>
          </View>
          <Text style={styles.alertTime}>
            Created: {alert.created_at.toLocaleString()}
          </Text>
        </View>

        <View style={styles.alertMessage}>
          <Text style={styles.messageTitle}>Alert Message</Text>
          <Text style={styles.messageText}>{alert.message}</Text>
        </View>

        <View style={styles.shiftDetails}>
          <Text style={styles.sectionTitle}>Shift Details</Text>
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
          {shift.fuel_sold && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Fuel Sold:</Text>
              <Text style={styles.detailValue}>{shift.fuel_sold.toFixed(2)} L</Text>
            </View>
          )}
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
        </View>

        {analysis && (
          <View style={styles.analysisSection}>
            <Text style={styles.sectionTitle}>Manager Analysis</Text>
            
            <View style={styles.analysisCard}>
              <Text style={styles.analysisTitle}>Variance Analysis</Text>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Variance Amount:</Text>
                <Text style={styles.detailValue}>₹{analysis.variance_amount.toFixed(2)}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Variance Percentage:</Text>
                <Text style={styles.detailValue}>{analysis.variance_percentage.toFixed(1)}%</Text>
              </View>
            </View>

            <View style={styles.analysisCard}>
              <Text style={styles.analysisTitle}>Historical Comparison</Text>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Average Discrepancy (30 days):</Text>
                <Text style={styles.detailValue}>
                  ₹{analysis.historical_comparison.average_discrepancy.toFixed(2)}
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Frequency (30 days):</Text>
                <Text style={styles.detailValue}>
                  {analysis.historical_comparison.frequency_last_30_days} times
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Trend:</Text>
                <Text style={[
                  styles.detailValue,
                  analysis.historical_comparison.trend === 'IMPROVING' ? styles.trendImproving :
                  analysis.historical_comparison.trend === 'WORSENING' ? styles.trendWorsening :
                  styles.trendStable
                ]}>
                  {analysis.historical_comparison.trend}
                </Text>
              </View>
            </View>

            <View style={styles.analysisCard}>
              <Text style={styles.analysisTitle}>Risk Assessment</Text>
              <View style={[styles.riskBadge, { backgroundColor: getRiskColor(analysis.risk_assessment) }]}>
                <Text style={styles.riskText}>{analysis.risk_assessment} RISK</Text>
              </View>
            </View>

            <View style={styles.analysisCard}>
              <Text style={styles.analysisTitle}>Recommended Actions</Text>
              {analysis.recommended_actions.map((action, index) => (
                <Text key={index} style={styles.actionItem}>
                  • {action}
                </Text>
              ))}
            </View>
          </View>
        )}

        <View style={styles.notesSection}>
          <Text style={styles.sectionTitle}>Manager Notes</Text>
          <TextInput
            style={styles.notesInput}
            value={managerNotes}
            onChangeText={setManagerNotes}
            placeholder="Enter your analysis and resolution notes..."
            multiline
            numberOfLines={6}
            textAlignVertical="top"
            editable={!isResolving}
          />
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.resolveButton, isResolving && styles.resolveButtonDisabled]}
            onPress={handleResolveAlert}
            disabled={isResolving}
          >
            <Text style={styles.resolveButtonText}>
              {isResolving ? 'Resolving...' : 'Resolve Alert'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.cancelButton}
            onPress={() => navigation.goBack()}
            disabled={isResolving}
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
  alertHeader: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  alertTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  alertType: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  severityBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 15,
  },
  severityText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#fff',
  },
  alertTime: {
    fontSize: 14,
    color: '#666',
  },
  alertMessage: {
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 8,
    marginBottom: 20,
  },
  messageTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 8,
  },
  messageText: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
  shiftDetails: {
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
  analysisSection: {
    marginBottom: 20,
  },
  analysisCard: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
  },
  analysisTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 10,
  },
  riskBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 15,
  },
  riskText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#fff',
  },
  actionItem: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
    lineHeight: 18,
  },
  trendImproving: {
    color: '#4CAF50',
  },
  trendWorsening: {
    color: '#F44336',
  },
  trendStable: {
    color: '#FF9800',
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
  resolveButton: {
    backgroundColor: '#4CAF50',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
  },
  resolveButtonDisabled: {
    backgroundColor: '#ccc',
  },
  resolveButtonText: {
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