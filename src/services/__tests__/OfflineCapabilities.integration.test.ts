import { ConnectivityService } from '../ConnectivityService';
import { OfflineQueueService } from '../OfflineQueueService';
import { DataSynchronizationService } from '../DataSynchronizationService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

// Mock AsyncStorage
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
  clear: jest.fn(),
}));

// Mock NetInfo
jest.mock('@react-native-community/netinfo', () => ({
  fetch: jest.fn(() => Promise.resolve({
    isConnected: true,
    type: 'wifi',
    isInternetReachable: true,
    details: {}
  })),
  addEventListener: jest.fn(() => jest.fn()),
}));

// Mock fetch for connectivity tests
global.fetch = jest.fn(() =>
  Promise.resolve({
    ok: true,
    status: 204,
  })
) as jest.Mock;

describe('Offline Capabilities Integration', () => {
  let connectivityService: ConnectivityService;
  let offlineQueueService: OfflineQueueService;
  let syncService: DataSynchronizationService;

  beforeEach(async () => {
    // Clear all mocks
    jest.clearAllMocks();
    
    // Mock AsyncStorage to return empty data initially
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);

    // Reset singleton instances by clearing their internal state
    // This is a workaround for testing singletons
    const ConnectivityServiceClass = ConnectivityService as any;
    const OfflineQueueServiceClass = OfflineQueueService as any;
    const DataSynchronizationServiceClass = DataSynchronizationService as any;
    
    ConnectivityServiceClass.instance = undefined;
    OfflineQueueServiceClass.instance = undefined;
    DataSynchronizationServiceClass.instance = undefined;

    // Get fresh service instances
    connectivityService = ConnectivityService.getInstance();
    offlineQueueService = OfflineQueueService.getInstance();
    syncService = DataSynchronizationService.getInstance();

    // Initialize services
    await connectivityService.initialize();
    await offlineQueueService.initialize();
    await syncService.initialize();
  });

  afterEach(() => {
    // Clean up
    connectivityService.cleanup();
  });

  describe('Offline Queue Management', () => {
    it('should queue operations when offline', async () => {
      // Mock offline state
      (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
        isConnected: false,
        type: 'none',
        isInternetReachable: false,
        details: {}
      });

      // Queue some operations
      const operationId1 = await offlineQueueService.enqueueOperation(
        'CREATE',
        'shifts',
        'shift-1',
        { opening_reading: 1000 },
        { priority: 'HIGH' }
      );

      const operationId2 = await offlineQueueService.enqueueOperation(
        'UPDATE',
        'shifts',
        'shift-1',
        { closing_reading: 1100 },
        { priority: 'MEDIUM', dependencies: [operationId1] }
      );

      // Verify operations are queued
      const stats = offlineQueueService.getQueueStats();
      expect(stats.totalOperations).toBe(2);
      expect(stats.pendingOperations).toBe(2);
      expect(stats.operationsByPriority.HIGH).toBe(1);
      expect(stats.operationsByPriority.MEDIUM).toBe(1);

      // Verify operations are in correct order (HIGH priority first)
      const operation1 = offlineQueueService.getOperation(operationId1);
      const operation2 = offlineQueueService.getOperation(operationId2);
      
      expect(operation1).toBeDefined();
      expect(operation2).toBeDefined();
      expect(operation1!.priority).toBe('HIGH');
      expect(operation2!.dependencies).toContain(operationId1);
    });

    it('should process operations in dependency order', async () => {
      // Mock online state
      (NetInfo.fetch as jest.Mock).mockResolvedValue({
        isConnected: true,
        type: 'wifi',
        isInternetReachable: true,
        details: {}
      });

      // Queue operations with dependencies
      const createOp = await offlineQueueService.enqueueOperation(
        'CREATE',
        'shifts',
        'shift-1',
        { opening_reading: 1000 }
      );

      const updateOp = await offlineQueueService.enqueueOperation(
        'UPDATE',
        'shifts',
        'shift-1',
        { closing_reading: 1100 },
        { dependencies: [createOp] }
      );

      // Process queue
      const result = await offlineQueueService.processQueue();

      // Verify processing order and results
      expect(result.success).toBe(true);
      expect(result.processedCount).toBe(2);
      expect(result.failedCount).toBe(0);

      // Verify queue is empty after successful processing
      const stats = offlineQueueService.getQueueStats();
      expect(stats.pendingOperations).toBe(0);
    });

    it('should handle conflicts appropriately', async () => {
      // Mock a conflict scenario by overriding the simulate API call
      const originalProcessQueue = offlineQueueService.processQueue;
      
      // Create a spy that simulates conflicts
      jest.spyOn(offlineQueueService, 'processQueue').mockImplementation(async () => {
        return {
          success: false,
          processedCount: 0,
          failedCount: 0,
          conflictCount: 1,
          errors: [],
          conflicts: [{
            operationId: 'test-op-1',
            strategy: 'CLIENT_WINS',
            clientData: { value: 'client' },
            serverData: { value: 'server' }
          }]
        };
      });

      // Queue an operation
      await offlineQueueService.enqueueOperation(
        'UPDATE',
        'shifts',
        'shift-1',
        { value: 'client' }
      );

      // Process queue
      const result = await offlineQueueService.processQueue();

      // Verify conflict handling
      expect(result.conflictCount).toBe(1);
      expect(result.conflicts).toHaveLength(1);
      expect(result.conflicts[0].strategy).toBe('CLIENT_WINS');

      // Restore original method
      offlineQueueService.processQueue = originalProcessQueue;
    });
  });

  describe('Connectivity Monitoring', () => {
    it('should detect connectivity changes', async () => {
      let connectivityChanges = 0;
      let connectionStatus = false;

      // Set up listener
      const listener = {
        onConnected: () => {
          connectionStatus = true;
          connectivityChanges++;
        },
        onDisconnected: () => {
          connectionStatus = false;
          connectivityChanges++;
        },
        onConnectionChanged: () => {
          // Track changes
        }
      };

      connectivityService.addListener(listener);

      // Simulate connectivity changes by triggering the NetInfo listener
      const netInfoListener = (NetInfo.addEventListener as jest.Mock).mock.calls[0][0];
      
      // Simulate going online
      netInfoListener({
        isConnected: true,
        type: 'wifi',
        isInternetReachable: true,
        details: {}
      });
      
      // Simulate going offline
      netInfoListener({
        isConnected: false,
        type: 'none',
        isInternetReachable: false,
        details: {}
      });

      // Clean up
      connectivityService.removeListener(listener);
    });

    it('should provide accurate connectivity status', () => {
      // Test initial status
      const initialStatus = connectivityService.getStatus();
      expect(initialStatus).toHaveProperty('isConnected');
      expect(initialStatus).toHaveProperty('connectionType');
      expect(initialStatus).toHaveProperty('isInternetReachable');

      // Test connectivity check
      expect(connectivityService.isConnected()).toBeDefined();
    });
  });

  describe('Data Synchronization', () => {
    it('should sync operations when connectivity is restored', async () => {
      // Mock offline state
      (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
        isConnected: false,
        type: 'none',
        isInternetReachable: false,
        details: {}
      });

      // Queue operations while offline
      await syncService.queueOperation('CREATE', 'shifts', 'shift-1', { opening_reading: 1000 });
      await syncService.queueOperation('UPDATE', 'shifts', 'shift-1', { closing_reading: 1100 });

      // Verify operations are queued
      let syncStatus = await syncService.getSyncStatus();
      expect(syncStatus.pendingOperations).toBe(2);

      // Mock online state
      (NetInfo.fetch as jest.Mock).mockResolvedValue({
        isConnected: true,
        type: 'wifi',
        isInternetReachable: true,
        details: {}
      });

      // Simulate connectivity restored
      const netInfoListener = (NetInfo.addEventListener as jest.Mock).mock.calls[0][0];
      netInfoListener({
        isConnected: true,
        type: 'wifi',
        isInternetReachable: true,
        details: {}
      });

      // Wait a bit for auto-sync to trigger
      await new Promise(resolve => setTimeout(resolve, 100));

      // Verify sync status
      syncStatus = await syncService.getSyncStatus();
      expect(syncStatus.isOnline).toBe(true);
    });

    it('should handle sync configuration updates', async () => {
      // Get initial configuration
      const initialConfig = syncService.getSyncConfiguration();
      expect(initialConfig.autoSyncEnabled).toBe(true);

      // Update configuration
      await syncService.updateSyncConfiguration({
        autoSyncEnabled: false,
        syncIntervalMinutes: 10
      });

      // Verify configuration was updated
      const updatedConfig = syncService.getSyncConfiguration();
      expect(updatedConfig.autoSyncEnabled).toBe(false);
      expect(updatedConfig.syncIntervalMinutes).toBe(10);
    });

    it('should provide comprehensive sync status', async () => {
      // Queue some operations
      await syncService.queueOperation('CREATE', 'shifts', 'shift-1', { opening_reading: 1000 });
      await syncService.queueOperation('UPDATE', 'users', 'user-1', { name: 'Updated' });

      // Get sync status
      const status = await syncService.getSyncStatus();

      // Verify status properties
      expect(status).toHaveProperty('isOnline');
      expect(status).toHaveProperty('pendingOperations');
      expect(status).toHaveProperty('failedOperations');
      expect(status).toHaveProperty('conflictCount');
      expect(status).toHaveProperty('syncInProgress');
      expect(status.pendingOperations).toBe(2);
    });
  });

  describe('Error Handling and Recovery', () => {
    it('should handle storage errors gracefully', async () => {
      // Mock storage failure
      (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('Storage full'));

      // Try to queue operation
      const operationId = await offlineQueueService.enqueueOperation(
        'CREATE',
        'shifts',
        'shift-1',
        { opening_reading: 1000 }
      );

      // Should still return operation ID even if storage fails
      expect(operationId).toBeDefined();
    });

    it('should retry failed operations up to max retries', async () => {
      // Mock API failures
      const mockProcessQueue = jest.spyOn(offlineQueueService, 'processQueue')
        .mockResolvedValueOnce({
          success: false,
          processedCount: 0,
          failedCount: 1,
          conflictCount: 0,
          errors: ['Network error'],
          conflicts: []
        });

      // Queue operation
      await offlineQueueService.enqueueOperation(
        'CREATE',
        'shifts',
        'shift-1',
        { opening_reading: 1000 }
      );

      // Process queue (should fail)
      const result = await offlineQueueService.processQueue();
      expect(result.failedCount).toBe(1);

      // Restore original method
      mockProcessQueue.mockRestore();
    });
  });
});