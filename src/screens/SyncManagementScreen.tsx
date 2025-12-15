import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  RefreshControl,
  Switch,
  ActivityIndicator,
} from 'react-native';
import { ConnectivityService } from '../services/ConnectivityService';
import { DataSynchronizationService, SyncStatus, SyncConfiguration } from '../services/DataSynchronizationService';
import { OfflineQueueService, QueueStats, ConflictResolution } from '../services/OfflineQueueService';
import ConnectivityIndicator from '../components/ConnectivityIndicator';

export const SyncManagementScreen: React.FC = () => {
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    isOnline: false,
    pendingOperations: 0,
    failedOperations: 0,
    conflictCount: 0,
    syncInProgress: false
  });
  const [queueStats, setQueueStats] = useState<QueueStats>({
    totalOperations: 0,
    pendingOperations: 0,
    failedOperations: 0,
    completedOperations: 0,
    operationsByType: {},
    operationsByPriority: {}
  });
  const [syncConfig, setSyncConfig] = useState<SyncConfiguration>({
    autoSyncEnabled: true,
    syncIntervalMinutes: 5,
    maxRetries: 3,
    batchSize: 50,
    conflictResolutionStrategy: 'CLIENT_WINS'
  });
  const [conflicts, setConflicts] = useState<ConflictResolution[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const syncService = DataSynchronizationService.getInstance();
  const queueService = OfflineQueueService.getInstance();
  const connectivityService = ConnectivityService.getInstance();

  useEffect(() => {
    loadData();
    
    // Set up connectivity listener
    const connectivityListener = {
      onConnected: () => loadData(),
      onDisconnected: () => loadData(),
      onConnectionChanged: () => loadData()
    };

    connectivityService.addListener(connectivityListener);

    // Refresh data periodically
    const interval = setInterval(loadData, 10000);

    return () => {
      connectivityService.removeListener(connectivityListener);
      clearInterval(interval);
    };
  }, []);

  const loadData = async () => {
    try {
      const [status, stats, config, pendingConflicts] = await Promise.all([
        syncService.getSyncStatus(),
        queueService.getQueueStats(),
        syncService.getSyncConfiguration(),
        syncService.getPendingConflicts()
      ]);

      setSyncStatus(status);
      setQueueStats(stats);
      setSyncConfig(config);
      setConflicts(pendingConflicts);
    } catch (error) {
      console.error('Failed to load sync data:', error);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const handleSyncNow = async () => {
    if (syncing || !syncStatus.isOnline) return;

    setSyncing(true);
    try {
      const result = await syncService.syncPendingOperations();
      
      if (result.success) {
        Alert.alert('Sync Complete', `Successfully synced ${result.syncedCount} operations.`);
      } else {
        Alert.alert(
          'Sync Issues',
          `Synced: ${result.syncedCount}, Failed: ${result.failedCount}, Conflicts: ${result.conflictCount}`
        );
      }
      
      await loadData();
    } catch (error) {
      Alert.alert('Sync Error', 'Failed to sync data. Please try again.');
    } finally {
      setSyncing(false);
    }
  };

  const handleForceSyncAll = async () => {
    Alert.alert(
      'Force Full Sync',
      'This will upload all pending changes and download fresh data from the server. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          onPress: async () => {
            setSyncing(true);
            try {
              const result = await syncService.forceSyncAll();
              Alert.alert(
                'Full Sync Complete',
                `Synced: ${result.syncedCount}, Failed: ${result.failedCount}`
              );
              await loadData();
            } catch (error) {
              Alert.alert('Sync Error', 'Failed to perform full sync.');
            } finally {
              setSyncing(false);
            }
          }
        }
      ]
    );
  };

  const handleClearFailedOperations = async () => {
    Alert.alert(
      'Clear Failed Operations',
      'This will remove all failed operations from the queue. They will not be retried. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            await syncService.clearFailedOperations();
            await loadData();
            Alert.alert('Success', 'Failed operations cleared.');
          }
        }
      ]
    );
  };

  const handleToggleAutoSync = async (enabled: boolean) => {
    await syncService.updateSyncConfiguration({ autoSyncEnabled: enabled });
    setSyncConfig(prev => ({ ...prev, autoSyncEnabled: enabled }));
  };

  const handleResolveConflict = (conflict: ConflictResolution) => {
    Alert.alert(
      'Resolve Conflict',
      `Choose how to resolve the conflict for operation ${conflict.operationId}:`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Use Local Data',
          onPress: () => resolveConflict(conflict.operationId, conflict.clientData, 'user')
        },
        {
          text: 'Use Server Data',
          onPress: () => resolveConflict(conflict.operationId, conflict.serverData, 'user')
        }
      ]
    );
  };

  const resolveConflict = async (conflictId: string, resolvedData: any, resolvedBy: string) => {
    try {
      const success = await syncService.resolveConflict(conflictId, resolvedData, resolvedBy);
      if (success) {
        Alert.alert('Success', 'Conflict resolved successfully.');
        await loadData();
      } else {
        Alert.alert('Error', 'Failed to resolve conflict.');
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to resolve conflict.');
    }
  };

  const formatLastSync = (lastSyncTime?: Date): string => {
    if (!lastSyncTime) return 'Never';
    
    const now = new Date();
    const diffMs = now.getTime() - lastSyncTime.getTime();
    const diffMinutes = Math.floor(diffMs / (1000 * 60));
    
    if (diffMinutes < 1) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes}m ago`;
    
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays}d ago`;
  };

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
      }
    >
      {/* Connectivity Status */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Connection Status</Text>
        <ConnectivityIndicator showDetails={true} style={styles.connectivityIndicator} />
      </View>

      {/* Sync Status */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Sync Status</Text>
        <View style={styles.statusGrid}>
          <View style={styles.statusItem}>
            <Text style={styles.statusValue}>{queueStats.pendingOperations}</Text>
            <Text style={styles.statusLabel}>Pending</Text>
          </View>
          <View style={styles.statusItem}>
            <Text style={styles.statusValue}>{queueStats.failedOperations}</Text>
            <Text style={styles.statusLabel}>Failed</Text>
          </View>
          <View style={styles.statusItem}>
            <Text style={styles.statusValue}>{conflicts.length}</Text>
            <Text style={styles.statusLabel}>Conflicts</Text>
          </View>
          <View style={styles.statusItem}>
            <Text style={styles.statusValue}>{queueStats.completedOperations}</Text>
            <Text style={styles.statusLabel}>Completed</Text>
          </View>
        </View>
        
        <View style={styles.syncInfo}>
          <Text style={styles.syncInfoText}>
            Last sync: {formatLastSync(syncStatus.lastSyncTime)}
          </Text>
          {syncStatus.syncInProgress && (
            <View style={styles.syncingIndicator}>
              <ActivityIndicator size="small" color="#007AFF" />
              <Text style={styles.syncingText}>Syncing...</Text>
            </View>
          )}
        </View>
      </View>

      {/* Sync Controls */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Sync Controls</Text>
        
        <View style={styles.controlRow}>
          <Text style={styles.controlLabel}>Auto Sync</Text>
          <Switch
            value={syncConfig.autoSyncEnabled}
            onValueChange={handleToggleAutoSync}
          />
        </View>

        <TouchableOpacity
          style={[styles.button, !syncStatus.isOnline && styles.buttonDisabled]}
          onPress={handleSyncNow}
          disabled={!syncStatus.isOnline || syncing}
        >
          {syncing ? (
            <ActivityIndicator size="small" color="#FFF" />
          ) : (
            <Text style={styles.buttonText}>Sync Now</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, styles.buttonSecondary]}
          onPress={handleForceSyncAll}
          disabled={!syncStatus.isOnline || syncing}
        >
          <Text style={styles.buttonTextSecondary}>Force Full Sync</Text>
        </TouchableOpacity>

        {queueStats.failedOperations > 0 && (
          <TouchableOpacity
            style={[styles.button, styles.buttonDanger]}
            onPress={handleClearFailedOperations}
          >
            <Text style={styles.buttonText}>Clear Failed Operations</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Conflicts */}
      {conflicts.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Conflicts Requiring Resolution</Text>
          {conflicts.map((conflict, index) => (
            <TouchableOpacity
              key={conflict.operationId}
              style={styles.conflictItem}
              onPress={() => handleResolveConflict(conflict)}
            >
              <Text style={styles.conflictTitle}>Operation: {conflict.operationId}</Text>
              <Text style={styles.conflictDescription}>
                Data conflict detected. Tap to resolve.
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Queue Statistics */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Queue Details</Text>
        
        {Object.keys(queueStats.operationsByType).length > 0 && (
          <View style={styles.statsContainer}>
            <Text style={styles.statsTitle}>By Entity Type:</Text>
            {Object.entries(queueStats.operationsByType).map(([type, count]) => (
              <View key={type} style={styles.statsRow}>
                <Text style={styles.statsLabel}>{type}:</Text>
                <Text style={styles.statsValue}>{count}</Text>
              </View>
            ))}
          </View>
        )}

        {Object.keys(queueStats.operationsByPriority).length > 0 && (
          <View style={styles.statsContainer}>
            <Text style={styles.statsTitle}>By Priority:</Text>
            {Object.entries(queueStats.operationsByPriority).map(([priority, count]) => (
              <View key={priority} style={styles.statsRow}>
                <Text style={styles.statsLabel}>{priority}:</Text>
                <Text style={styles.statsValue}>{count}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  section: {
    backgroundColor: '#FFF',
    margin: 16,
    padding: 16,
    borderRadius: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
    color: '#333',
  },
  connectivityIndicator: {
    alignSelf: 'flex-start',
  },
  statusGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  statusItem: {
    alignItems: 'center',
    flex: 1,
  },
  statusValue: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#007AFF',
  },
  statusLabel: {
    fontSize: 12,
    color: '#666',
    marginTop: 4,
  },
  syncInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
  },
  syncInfoText: {
    fontSize: 14,
    color: '#666',
  },
  syncingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  syncingText: {
    fontSize: 14,
    color: '#007AFF',
    marginLeft: 8,
  },
  controlRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  controlLabel: {
    fontSize: 16,
    color: '#333',
  },
  button: {
    backgroundColor: '#007AFF',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 8,
  },
  buttonDisabled: {
    backgroundColor: '#CCC',
  },
  buttonSecondary: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#007AFF',
  },
  buttonDanger: {
    backgroundColor: '#FF3B30',
  },
  buttonText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '600',
  },
  buttonTextSecondary: {
    color: '#007AFF',
    fontSize: 16,
    fontWeight: '600',
  },
  conflictItem: {
    padding: 12,
    backgroundColor: '#FFF3CD',
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#FFC107',
    marginBottom: 8,
  },
  conflictTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#856404',
  },
  conflictDescription: {
    fontSize: 12,
    color: '#856404',
    marginTop: 4,
  },
  statsContainer: {
    marginBottom: 16,
  },
  statsTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  statsLabel: {
    fontSize: 14,
    color: '#666',
  },
  statsValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },
});

export default SyncManagementScreen;