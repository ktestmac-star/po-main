import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Animated, TouchableOpacity } from 'react-native';
import { ConnectivityService, ConnectivityStatus } from '../services/ConnectivityService';
import { DataSynchronizationService, SyncStatus } from '../services/DataSynchronizationService';

interface ConnectivityIndicatorProps {
  showDetails?: boolean;
  onPress?: () => void;
  style?: any;
}

export const ConnectivityIndicator: React.FC<ConnectivityIndicatorProps> = ({
  showDetails = false,
  onPress,
  style
}) => {
  const [connectivityStatus, setConnectivityStatus] = useState<ConnectivityStatus>({
    isConnected: false,
    connectionType: 'unknown',
    isInternetReachable: false
  });
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    isOnline: false,
    pendingOperations: 0,
    failedOperations: 0,
    conflictCount: 0,
    syncInProgress: false
  });
  const [fadeAnim] = useState(new Animated.Value(1));

  useEffect(() => {
    const connectivityService = ConnectivityService.getInstance();
    const syncService = DataSynchronizationService.getInstance();

    // Initial status
    setConnectivityStatus(connectivityService.getStatus());
    syncService.getSyncStatus().then(setSyncStatus);

    // Set up listeners
    const connectivityListener = {
      onConnected: () => {
        setConnectivityStatus(connectivityService.getStatus());
        syncService.getSyncStatus().then(setSyncStatus);
        animateStatusChange();
      },
      onDisconnected: () => {
        setConnectivityStatus(connectivityService.getStatus());
        syncService.getSyncStatus().then(setSyncStatus);
        animateStatusChange();
      },
      onConnectionChanged: (status: ConnectivityStatus) => {
        setConnectivityStatus(status);
        syncService.getSyncStatus().then(setSyncStatus);
      }
    };

    connectivityService.addListener(connectivityListener);

    // Update sync status periodically
    const syncStatusInterval = setInterval(async () => {
      const status = await syncService.getSyncStatus();
      setSyncStatus(status);
    }, 5000);

    return () => {
      connectivityService.removeListener(connectivityListener);
      clearInterval(syncStatusInterval);
    };
  }, []);

  const animateStatusChange = () => {
    Animated.sequence([
      Animated.timing(fadeAnim, {
        toValue: 0.3,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const getStatusColor = (): string => {
    if (!connectivityStatus.isConnected) return '#FF6B6B'; // Red for offline
    if (syncStatus.failedOperations > 0) return '#FFB347'; // Orange for sync issues
    if (syncStatus.pendingOperations > 0) return '#87CEEB'; // Light blue for pending sync
    if (syncStatus.conflictCount > 0) return '#DDA0DD'; // Purple for conflicts
    return '#90EE90'; // Green for all good
  };

  const getStatusText = (): string => {
    if (!connectivityStatus.isConnected) return 'Offline';
    if (syncStatus.syncInProgress) return 'Syncing...';
    if (syncStatus.failedOperations > 0) return 'Sync Issues';
    if (syncStatus.conflictCount > 0) return 'Conflicts';
    if (syncStatus.pendingOperations > 0) return 'Pending Sync';
    return 'Online';
  };

  const getDetailText = (): string => {
    const details: string[] = [];
    
    if (!connectivityStatus.isConnected) {
      details.push('No internet connection');
    } else {
      details.push(`${connectivityStatus.connectionType.toUpperCase()} connection`);
      if (connectivityStatus.strength) {
        details.push(`Signal: ${Math.round(connectivityStatus.strength)}%`);
      }
    }

    if (syncStatus.pendingOperations > 0) {
      details.push(`${syncStatus.pendingOperations} pending operations`);
    }

    if (syncStatus.failedOperations > 0) {
      details.push(`${syncStatus.failedOperations} failed operations`);
    }

    if (syncStatus.conflictCount > 0) {
      details.push(`${syncStatus.conflictCount} conflicts need resolution`);
    }

    if (syncStatus.lastSyncTime) {
      const timeSinceSync = Date.now() - syncStatus.lastSyncTime.getTime();
      const minutesAgo = Math.floor(timeSinceSync / (1000 * 60));
      if (minutesAgo < 60) {
        details.push(`Last sync: ${minutesAgo}m ago`);
      } else {
        const hoursAgo = Math.floor(minutesAgo / 60);
        details.push(`Last sync: ${hoursAgo}h ago`);
      }
    }

    return details.join(' • ');
  };

  const handlePress = () => {
    if (onPress) {
      onPress();
    }
  };

  const Component = onPress ? TouchableOpacity : View;

  return (
    <Animated.View style={[styles.container, style, { opacity: fadeAnim }]}>
      <Component
        style={[
          styles.indicator,
          { backgroundColor: getStatusColor() },
          onPress && styles.pressable
        ]}
        onPress={onPress ? handlePress : undefined}
        activeOpacity={onPress ? 0.7 : 1}
      >
        <View style={styles.statusDot} />
        <Text style={styles.statusText}>{getStatusText()}</Text>
        
        {showDetails && (
          <Text style={styles.detailText} numberOfLines={2}>
            {getDetailText()}
          </Text>
        )}
      </Component>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
  },
  indicator: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    minWidth: 80,
  },
  pressable: {
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    marginRight: 6,
  },
  statusText: {
    color: '#333',
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  detailText: {
    color: '#555',
    fontSize: 10,
    marginTop: 2,
    textAlign: 'center',
  },
});

export default ConnectivityIndicator;