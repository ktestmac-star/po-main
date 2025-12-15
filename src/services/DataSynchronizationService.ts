import AsyncStorage from '@react-native-async-storage/async-storage';
import { DatabaseService } from './DatabaseService';
import { ConnectivityService } from './ConnectivityService';
import { OfflineQueueService } from './OfflineQueueService';
import { 
  User, PetrolPump, Dispenser, Shift, AuditLog,
  ApiResponse 
} from '@/types';

export interface SyncStatus {
  isOnline: boolean;
  lastSyncTime?: Date;
  pendingOperations: number;
  failedOperations: number;
  syncInProgress: boolean;
  conflictCount: number;
  lastSyncError?: string;
}

export interface SyncResult {
  success: boolean;
  syncedCount: number;
  failedCount: number;
  conflictCount: number;
  errors: string[];
}

export interface SyncConfiguration {
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
  maxRetries: number;
  batchSize: number;
  conflictResolutionStrategy: 'CLIENT_WINS' | 'SERVER_WINS' | 'MERGE' | 'MANUAL';
}

export class DataSynchronizationService {
  private static instance: DataSynchronizationService;
  private dbService: DatabaseService;
  private connectivityService: ConnectivityService;
  private offlineQueueService: OfflineQueueService;
  private syncInProgress: boolean = false;
  private syncConfiguration: SyncConfiguration;
  private syncInterval?: NodeJS.Timeout;
  private readonly lastSyncKey = 'last_sync_time';
  private readonly syncConfigKey = 'sync_configuration';

  private constructor() {
    this.dbService = DatabaseService.getInstance();
    this.connectivityService = ConnectivityService.getInstance();
    this.offlineQueueService = OfflineQueueService.getInstance();
    
    // Default configuration
    this.syncConfiguration = {
      autoSyncEnabled: true,
      syncIntervalMinutes: 5,
      maxRetries: 3,
      batchSize: 50,
      conflictResolutionStrategy: 'CLIENT_WINS'
    };
  }

  public static getInstance(): DataSynchronizationService {
    if (!DataSynchronizationService.instance) {
      DataSynchronizationService.instance = new DataSynchronizationService();
    }
    return DataSynchronizationService.instance;
  }

  /**
   * Initialize synchronization service
   */
  public async initialize(): Promise<void> {
    await this.loadSyncConfiguration();
    await this.connectivityService.initialize();
    await this.offlineQueueService.initialize();
    
    // Set up connectivity listener
    this.connectivityService.addListener({
      onConnected: () => {
        this.onConnectivityRestored();
      },
      onDisconnected: () => {
        this.onConnectivityLost();
      },
      onConnectionChanged: (status) => {
        // Handle connection quality changes if needed
      }
    });
    
    // Start periodic sync if enabled and online
    if (this.syncConfiguration.autoSyncEnabled && this.connectivityService.isConnected()) {
      this.startPeriodicSync();
    }
  }

  /**
   * Get sync configuration
   */
  public getSyncConfiguration(): SyncConfiguration {
    return { ...this.syncConfiguration };
  }

  /**
   * Update sync configuration
   */
  public async updateSyncConfiguration(config: Partial<SyncConfiguration>): Promise<void> {
    this.syncConfiguration = { ...this.syncConfiguration, ...config };
    await this.saveSyncConfiguration();
    
    // Restart periodic sync if configuration changed
    if (config.autoSyncEnabled !== undefined || config.syncIntervalMinutes !== undefined) {
      this.stopPeriodicSync();
      if (this.syncConfiguration.autoSyncEnabled && this.connectivityService.isConnected()) {
        this.startPeriodicSync();
      }
    }
  }

  /**
   * Queue an operation for synchronization
   */
  public async queueOperation(
    operation: 'CREATE' | 'UPDATE' | 'DELETE',
    entityType: 'users' | 'petrol_pumps' | 'dispensers' | 'shifts' | 'audit_logs',
    entityId: string,
    data?: any,
    options?: {
      priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
      dependencies?: string[];
    }
  ): Promise<string> {
    return await this.offlineQueueService.enqueueOperation(
      operation,
      entityType,
      entityId,
      data,
      {
        priority: options?.priority,
        maxRetries: this.syncConfiguration.maxRetries,
        dependencies: options?.dependencies,
        conflictResolution: this.syncConfiguration.conflictResolutionStrategy
      }
    );
  }

  /**
   * Sync all pending operations
   */
  public async syncPendingOperations(): Promise<SyncResult> {
    if (this.syncInProgress) {
      return {
        success: false,
        syncedCount: 0,
        failedCount: 0,
        conflictCount: 0,
        errors: ['Sync already in progress']
      };
    }

    if (!this.connectivityService.isConnected()) {
      return {
        success: false,
        syncedCount: 0,
        failedCount: 0,
        conflictCount: 0,
        errors: ['Device is offline']
      };
    }

    this.syncInProgress = true;

    try {
      // Process the offline queue
      const result = await this.offlineQueueService.processQueue();
      
      // Update last sync time if any operations were processed
      if (result.processedCount > 0) {
        await AsyncStorage.setItem(this.lastSyncKey, new Date().toISOString());
      }

      return {
        success: result.success,
        syncedCount: result.processedCount,
        failedCount: result.failedCount,
        conflictCount: result.conflictCount,
        errors: result.errors
      };
    } finally {
      this.syncInProgress = false;
    }
  }

  /**
   * Force full synchronization (upload and download)
   */
  public async forceSyncAll(): Promise<SyncResult> {
    const uploadResult = await this.syncPendingOperations();
    const downloadResult = await this.downloadFromServer();
    
    return {
      success: uploadResult.success && downloadResult.success,
      syncedCount: uploadResult.syncedCount + downloadResult.syncedCount,
      failedCount: uploadResult.failedCount + downloadResult.failedCount,
      conflictCount: uploadResult.conflictCount,
      errors: [...uploadResult.errors, ...downloadResult.errors]
    };
  }

  /**
   * Get API endpoint for entity type
   */
  private getApiEndpoint(entityType: string): string {
    const baseUrl = 'https://api.petrolpump.com/v1';
    return `${baseUrl}/${entityType}`;
  }

  /**
   * Download data from server and update local database
   */
  public async downloadFromServer(): Promise<SyncResult> {
    if (!this.connectivityService.isConnected()) {
      return {
        success: false,
        syncedCount: 0,
        failedCount: 0,
        conflictCount: 0,
        errors: ['Device is offline']
      };
    }

    let syncedCount = 0;
    const errors: string[] = [];

    try {
      // Download each entity type
      const entityTypes = ['users', 'petrol_pumps', 'dispensers', 'shifts', 'audit_logs'];
      
      for (const entityType of entityTypes) {
        try {
          const response = await this.simulateApiCall('GET', this.getApiEndpoint(entityType));
          if (response.success && response.data) {
            await this.updateLocalData(entityType, response.data);
            syncedCount++;
          }
        } catch (error) {
          errors.push(`Failed to download ${entityType}: ${error}`);
        }
      }

      return {
        success: errors.length === 0,
        syncedCount,
        failedCount: errors.length,
        conflictCount: 0,
        errors
      };
    } catch (error) {
      return {
        success: false,
        syncedCount,
        failedCount: 1,
        conflictCount: 0,
        errors: [error instanceof Error ? error.message : String(error)]
      };
    }
  }

  /**
   * Simulate API call (replace with actual HTTP client)
   */
  private async simulateApiCall(
    method: string, 
    url: string, 
    data?: any
  ): Promise<ApiResponse<any>> {
    // Simulate network delay
    await new Promise(resolve => setTimeout(resolve, 100 + Math.random() * 200));
    
    // Simulate occasional failures for testing
    if (Math.random() < 0.1) {
      throw new Error('Simulated network error');
    }
    
    return {
      success: true,
      data: data || [],
      message: `${method} ${url} successful`
    };
  }

  /**
   * Update local database with server data
   */
  private async updateLocalData(entityType: string, data: any[]): Promise<void> {
    // This would implement conflict resolution logic
    // For now, we'll just log the operation
    console.log(`Updating local ${entityType} with ${data.length} records`);
    
    // In a real implementation, you would:
    // 1. Compare timestamps to resolve conflicts
    // 2. Update local database with server data
    // 3. Handle merge conflicts appropriately
  }

  /**
   * Get current sync status
   */
  public async getSyncStatus(): Promise<SyncStatus> {
    const lastSyncString = await AsyncStorage.getItem(this.lastSyncKey);
    const lastSyncTime = lastSyncString ? new Date(lastSyncString) : undefined;
    
    const queueStats = this.offlineQueueService.getQueueStats();
    const pendingConflicts = this.offlineQueueService.getPendingConflicts();

    return {
      isOnline: this.connectivityService.isConnected(),
      lastSyncTime,
      pendingOperations: queueStats.pendingOperations,
      failedOperations: queueStats.failedOperations,
      conflictCount: pendingConflicts.length,
      syncInProgress: this.syncInProgress
    };
  }

  /**
   * Clear failed operations from queue
   */
  public async clearFailedOperations(): Promise<void> {
    await this.offlineQueueService.clearFailedOperations();
  }

  /**
   * Get pending conflicts for manual resolution
   */
  public getPendingConflicts() {
    return this.offlineQueueService.getPendingConflicts();
  }

  /**
   * Resolve conflict manually
   */
  public async resolveConflict(
    conflictId: string,
    resolvedData: any,
    resolvedBy: string
  ): Promise<boolean> {
    return await this.offlineQueueService.resolveConflictManually(conflictId, resolvedData, resolvedBy);
  }

  /**
   * Handle connectivity restored
   */
  private async onConnectivityRestored(): Promise<void> {
    console.log('Connectivity restored, starting sync...');
    
    // Start periodic sync if enabled
    if (this.syncConfiguration.autoSyncEnabled) {
      this.startPeriodicSync();
    }
    
    // Trigger immediate sync if there are pending operations
    const queueStats = this.offlineQueueService.getQueueStats();
    if (queueStats.pendingOperations > 0 && !this.syncInProgress) {
      setTimeout(() => this.syncPendingOperations(), 1000); // Small delay to ensure connection is stable
    }
  }

  /**
   * Handle connectivity lost
   */
  private onConnectivityLost(): void {
    console.log('Connectivity lost, stopping periodic sync...');
    this.stopPeriodicSync();
  }

  /**
   * Load sync configuration from storage
   */
  private async loadSyncConfiguration(): Promise<void> {
    try {
      const configData = await AsyncStorage.getItem(this.syncConfigKey);
      if (configData) {
        const parsed = JSON.parse(configData);
        this.syncConfiguration = { ...this.syncConfiguration, ...parsed };
      }
    } catch (error) {
      console.error('Failed to load sync configuration:', error);
    }
  }

  /**
   * Save sync configuration to storage
   */
  private async saveSyncConfiguration(): Promise<void> {
    try {
      await AsyncStorage.setItem(this.syncConfigKey, JSON.stringify(this.syncConfiguration));
    } catch (error) {
      console.error('Failed to save sync configuration:', error);
    }
  }

  /**
   * Start periodic synchronization
   */
  private startPeriodicSync(): void {
    this.stopPeriodicSync(); // Clear any existing interval
    
    const intervalMs = this.syncConfiguration.syncIntervalMinutes * 60 * 1000;
    this.syncInterval = setInterval(async () => {
      if (this.connectivityService.isConnected() && !this.syncInProgress) {
        const queueStats = this.offlineQueueService.getQueueStats();
        if (queueStats.pendingOperations > 0) {
          await this.syncPendingOperations();
        }
      }
    }, intervalMs);
  }

  /**
   * Stop periodic synchronization
   */
  private stopPeriodicSync(): void {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = undefined;
    }
  }
}