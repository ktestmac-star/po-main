import AsyncStorage from '@react-native-async-storage/async-storage';
import { DatabaseService } from './DatabaseService';
import { ConnectivityService } from './ConnectivityService';

export interface QueuedOperation {
  id: string;
  operation: 'CREATE' | 'UPDATE' | 'DELETE';
  entityType: 'users' | 'petrol_pumps' | 'dispensers' | 'shifts' | 'audit_logs';
  entityId: string;
  data?: any;
  timestamp: Date;
  retryCount: number;
  maxRetries: number;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  dependencies?: string[]; // IDs of operations this depends on
  lastError?: string;
  conflictResolution?: 'CLIENT_WINS' | 'SERVER_WINS' | 'MERGE' | 'MANUAL';
}

export interface ConflictResolution {
  operationId: string;
  strategy: 'CLIENT_WINS' | 'SERVER_WINS' | 'MERGE' | 'MANUAL';
  clientData: any;
  serverData: any;
  resolvedData?: any;
  resolvedBy?: string;
  resolvedAt?: Date;
}

export interface QueueStats {
  totalOperations: number;
  pendingOperations: number;
  failedOperations: number;
  completedOperations: number;
  operationsByType: Record<string, number>;
  operationsByPriority: Record<string, number>;
  oldestOperation?: Date;
  newestOperation?: Date;
}

export interface ProcessingResult {
  success: boolean;
  processedCount: number;
  failedCount: number;
  conflictCount: number;
  errors: string[];
  conflicts: ConflictResolution[];
}

export class OfflineQueueService {
  private static instance: OfflineQueueService;
  private dbService: DatabaseService;
  private connectivityService: ConnectivityService;
  private queue: QueuedOperation[] = [];
  private completedOperations: QueuedOperation[] = [];
  private conflicts: ConflictResolution[] = [];
  private isProcessing: boolean = false;
  private readonly queueStorageKey = 'offline_queue';
  private readonly completedStorageKey = 'completed_operations';
  private readonly conflictsStorageKey = 'operation_conflicts';
  private readonly maxCompletedOperations = 1000;
  private readonly maxQueueSize = 10000;

  private constructor() {
    this.dbService = DatabaseService.getInstance();
    this.connectivityService = ConnectivityService.getInstance();
  }

  public static getInstance(): OfflineQueueService {
    if (!OfflineQueueService.instance) {
      OfflineQueueService.instance = new OfflineQueueService();
    }
    return OfflineQueueService.instance;
  }

  /**
   * Initialize the offline queue service
   */
  public async initialize(): Promise<void> {
    await this.loadQueue();
    await this.loadCompletedOperations();
    await this.loadConflicts();

    // Set up connectivity listener
    this.connectivityService.addListener({
      onConnected: () => {
        this.processQueue();
      },
      onDisconnected: () => {
        // Queue will continue to accumulate operations
      },
      onConnectionChanged: () => {
        // Handle connection changes if needed
      }
    });

    console.log('OfflineQueueService initialized');
  }

  /**
   * Add operation to the queue
   */
  public async enqueueOperation(
    operation: 'CREATE' | 'UPDATE' | 'DELETE',
    entityType: 'users' | 'petrol_pumps' | 'dispensers' | 'shifts' | 'audit_logs',
    entityId: string,
    data?: any,
    options?: {
      priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
      maxRetries?: number;
      dependencies?: string[];
      conflictResolution?: 'CLIENT_WINS' | 'SERVER_WINS' | 'MERGE' | 'MANUAL';
    }
  ): Promise<string> {
    // Check queue size limit
    if (this.queue.length >= this.maxQueueSize) {
      throw new Error('Queue is full. Cannot add more operations.');
    }

    const operationId = `${entityType}_${entityId}_${operation}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    const queuedOperation: QueuedOperation = {
      id: operationId,
      operation,
      entityType,
      entityId,
      data,
      timestamp: new Date(),
      retryCount: 0,
      maxRetries: options?.maxRetries || 3,
      priority: options?.priority || 'MEDIUM',
      dependencies: options?.dependencies || [],
      conflictResolution: options?.conflictResolution || 'CLIENT_WINS'
    };

    // Insert operation in priority order
    this.insertOperationByPriority(queuedOperation);
    
    await this.saveQueue();

    // Try to process immediately if connected
    if (this.connectivityService.isConnected() && !this.isProcessing) {
      setImmediate(() => this.processQueue());
    }

    return operationId;
  }

  /**
   * Remove operation from queue
   */
  public async dequeueOperation(operationId: string): Promise<boolean> {
    const index = this.queue.findIndex(op => op.id === operationId);
    if (index === -1) {
      return false;
    }

    this.queue.splice(index, 1);
    await this.saveQueue();
    return true;
  }

  /**
   * Get operation by ID
   */
  public getOperation(operationId: string): QueuedOperation | undefined {
    return this.queue.find(op => op.id === operationId);
  }

  /**
   * Get all operations for an entity
   */
  public getOperationsForEntity(entityType: string, entityId: string): QueuedOperation[] {
    return this.queue.filter(op => op.entityType === entityType && op.entityId === entityId);
  }

  /**
   * Process the entire queue
   */
  public async processQueue(): Promise<ProcessingResult> {
    if (this.isProcessing) {
      return {
        success: false,
        processedCount: 0,
        failedCount: 0,
        conflictCount: 0,
        errors: ['Queue processing already in progress'],
        conflicts: []
      };
    }

    if (!this.connectivityService.isConnected()) {
      return {
        success: false,
        processedCount: 0,
        failedCount: 0,
        conflictCount: 0,
        errors: ['Device is offline'],
        conflicts: []
      };
    }

    this.isProcessing = true;
    let processedCount = 0;
    let failedCount = 0;
    let conflictCount = 0;
    const errors: string[] = [];
    const conflicts: ConflictResolution[] = [];

    try {
      // Process operations in dependency order
      const sortedOperations = this.sortOperationsByDependencies();
      
      for (const operation of sortedOperations) {
        try {
          const result = await this.processOperation(operation);
          
          if (result.success) {
            // Move to completed operations
            this.moveToCompleted(operation);
            processedCount++;
          } else if (result.conflict) {
            // Handle conflict
            conflicts.push(result.conflict);
            conflictCount++;
            
            if (result.conflict.strategy === 'MANUAL') {
              // Keep in queue for manual resolution
              operation.lastError = 'Conflict requires manual resolution';
            } else {
              // Auto-resolve conflict
              await this.resolveConflict(result.conflict);
              this.moveToCompleted(operation);
              processedCount++;
            }
          } else {
            // Operation failed
            operation.retryCount++;
            operation.lastError = result.error;
            
            if (operation.retryCount >= operation.maxRetries) {
              // Move to failed operations
              this.moveToCompleted(operation);
              errors.push(`Operation ${operation.id} failed after ${operation.maxRetries} retries: ${result.error}`);
            }
            failedCount++;
          }
        } catch (error) {
          operation.retryCount++;
          operation.lastError = error instanceof Error ? error.message : String(error);
          
          if (operation.retryCount >= operation.maxRetries) {
            this.moveToCompleted(operation);
            errors.push(`Operation ${operation.id} failed with exception: ${operation.lastError}`);
          }
          failedCount++;
        }
      }

      // Save updated queue and conflicts
      await this.saveQueue();
      await this.saveConflicts();
      await this.saveCompletedOperations();

      return {
        success: errors.length === 0 && conflicts.length === 0,
        processedCount,
        failedCount,
        conflictCount,
        errors,
        conflicts
      };
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Get queue statistics
   */
  public getQueueStats(): QueueStats {
    const operationsByType: Record<string, number> = {};
    const operationsByPriority: Record<string, number> = {};
    let oldestOperation: Date | undefined;
    let newestOperation: Date | undefined;

    this.queue.forEach(op => {
      // Count by type
      operationsByType[op.entityType] = (operationsByType[op.entityType] || 0) + 1;
      
      // Count by priority
      operationsByPriority[op.priority] = (operationsByPriority[op.priority] || 0) + 1;
      
      // Track oldest and newest
      if (!oldestOperation || op.timestamp < oldestOperation) {
        oldestOperation = op.timestamp;
      }
      if (!newestOperation || op.timestamp > newestOperation) {
        newestOperation = op.timestamp;
      }
    });

    const pendingOperations = this.queue.filter(op => op.retryCount < op.maxRetries).length;
    const failedOperations = this.queue.filter(op => op.retryCount >= op.maxRetries).length;

    return {
      totalOperations: this.queue.length,
      pendingOperations,
      failedOperations,
      completedOperations: this.completedOperations.length,
      operationsByType,
      operationsByPriority,
      oldestOperation,
      newestOperation
    };
  }

  /**
   * Clear completed operations
   */
  public async clearCompletedOperations(): Promise<void> {
    this.completedOperations = [];
    await this.saveCompletedOperations();
  }

  /**
   * Clear failed operations
   */
  public async clearFailedOperations(): Promise<void> {
    this.queue = this.queue.filter(op => op.retryCount < op.maxRetries);
    await this.saveQueue();
  }

  /**
   * Get pending conflicts
   */
  public getPendingConflicts(): ConflictResolution[] {
    return this.conflicts.filter(c => !c.resolvedData);
  }

  /**
   * Resolve a conflict manually
   */
  public async resolveConflictManually(
    conflictId: string,
    resolvedData: any,
    resolvedBy: string
  ): Promise<boolean> {
    const conflict = this.conflicts.find(c => c.operationId === conflictId);
    if (!conflict) {
      return false;
    }

    conflict.resolvedData = resolvedData;
    conflict.resolvedBy = resolvedBy;
    conflict.resolvedAt = new Date();

    await this.saveConflicts();
    return true;
  }

  /**
   * Process a single operation
   */
  private async processOperation(operation: QueuedOperation): Promise<{
    success: boolean;
    error?: string;
    conflict?: ConflictResolution;
  }> {
    try {
      // Simulate API call - replace with actual HTTP client
      const result = await this.simulateApiCall(operation);
      
      if (result.conflict) {
        return {
          success: false,
          conflict: {
            operationId: operation.id,
            strategy: operation.conflictResolution || 'CLIENT_WINS',
            clientData: operation.data,
            serverData: result.serverData
          }
        };
      }

      return { success: result.success, error: result.error };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * Simulate API call (replace with actual implementation)
   */
  private async simulateApiCall(operation: QueuedOperation): Promise<{
    success: boolean;
    error?: string;
    conflict?: boolean;
    serverData?: any;
  }> {
    // Simulate network delay
    await new Promise(resolve => setTimeout(resolve, 100 + Math.random() * 200));
    
    // Simulate occasional conflicts (5% chance)
    if (Math.random() < 0.05) {
      return {
        success: false,
        conflict: true,
        serverData: { ...operation.data, modified_by_server: true }
      };
    }
    
    // Simulate occasional failures (10% chance)
    if (Math.random() < 0.1) {
      return {
        success: false,
        error: 'Simulated server error'
      };
    }
    
    return { success: true };
  }

  /**
   * Resolve conflict automatically based on strategy
   */
  private async resolveConflict(conflict: ConflictResolution): Promise<void> {
    switch (conflict.strategy) {
      case 'CLIENT_WINS':
        conflict.resolvedData = conflict.clientData;
        break;
      case 'SERVER_WINS':
        conflict.resolvedData = conflict.serverData;
        break;
      case 'MERGE':
        conflict.resolvedData = this.mergeData(conflict.clientData, conflict.serverData);
        break;
      default:
        // Manual resolution required
        return;
    }

    conflict.resolvedAt = new Date();
    this.conflicts.push(conflict);
  }

  /**
   * Merge client and server data (simple merge strategy)
   */
  private mergeData(clientData: any, serverData: any): any {
    if (!clientData || !serverData) {
      return clientData || serverData;
    }

    // Simple merge: client data takes precedence for most fields,
    // but preserve server timestamps and IDs
    return {
      ...serverData,
      ...clientData,
      id: serverData.id,
      created_at: serverData.created_at,
      updated_at: new Date().toISOString()
    };
  }

  /**
   * Insert operation in queue based on priority
   */
  private insertOperationByPriority(operation: QueuedOperation): void {
    const priorityOrder = { 'CRITICAL': 0, 'HIGH': 1, 'MEDIUM': 2, 'LOW': 3 };
    const operationPriority = priorityOrder[operation.priority];

    let insertIndex = this.queue.length;
    for (let i = 0; i < this.queue.length; i++) {
      const queuePriority = priorityOrder[this.queue[i].priority];
      if (operationPriority < queuePriority) {
        insertIndex = i;
        break;
      }
    }

    this.queue.splice(insertIndex, 0, operation);
  }

  /**
   * Sort operations by dependencies
   */
  private sortOperationsByDependencies(): QueuedOperation[] {
    const sorted: QueuedOperation[] = [];
    const remaining = [...this.queue];
    const processed = new Set<string>();

    while (remaining.length > 0) {
      let foundIndependent = false;

      for (let i = remaining.length - 1; i >= 0; i--) {
        const operation = remaining[i];
        const hasUnresolvedDependencies = operation.dependencies?.some(
          dep => !processed.has(dep)
        );

        if (!hasUnresolvedDependencies) {
          sorted.push(operation);
          processed.add(operation.id);
          remaining.splice(i, 1);
          foundIndependent = true;
        }
      }

      // If no independent operations found, break circular dependencies
      if (!foundIndependent && remaining.length > 0) {
        const operation = remaining.shift()!;
        sorted.push(operation);
        processed.add(operation.id);
      }
    }

    return sorted;
  }

  /**
   * Move operation to completed list
   */
  private moveToCompleted(operation: QueuedOperation): void {
    const index = this.queue.findIndex(op => op.id === operation.id);
    if (index !== -1) {
      this.queue.splice(index, 1);
      this.completedOperations.push(operation);

      // Limit completed operations size
      if (this.completedOperations.length > this.maxCompletedOperations) {
        this.completedOperations = this.completedOperations.slice(-this.maxCompletedOperations);
      }
    }
  }

  /**
   * Load queue from storage
   */
  private async loadQueue(): Promise<void> {
    try {
      const queueData = await AsyncStorage.getItem(this.queueStorageKey);
      if (queueData) {
        const parsed = JSON.parse(queueData);
        this.queue = parsed.map((op: any) => ({
          ...op,
          timestamp: new Date(op.timestamp)
        }));
      }
    } catch (error) {
      console.error('Failed to load queue:', error);
      this.queue = [];
    }
  }

  /**
   * Save queue to storage
   */
  private async saveQueue(): Promise<void> {
    try {
      await AsyncStorage.setItem(this.queueStorageKey, JSON.stringify(this.queue));
    } catch (error) {
      console.error('Failed to save queue:', error);
    }
  }

  /**
   * Load completed operations from storage
   */
  private async loadCompletedOperations(): Promise<void> {
    try {
      const data = await AsyncStorage.getItem(this.completedStorageKey);
      if (data) {
        const parsed = JSON.parse(data);
        this.completedOperations = parsed.map((op: any) => ({
          ...op,
          timestamp: new Date(op.timestamp)
        }));
      }
    } catch (error) {
      console.error('Failed to load completed operations:', error);
      this.completedOperations = [];
    }
  }

  /**
   * Save completed operations to storage
   */
  private async saveCompletedOperations(): Promise<void> {
    try {
      await AsyncStorage.setItem(this.completedStorageKey, JSON.stringify(this.completedOperations));
    } catch (error) {
      console.error('Failed to save completed operations:', error);
    }
  }

  /**
   * Load conflicts from storage
   */
  private async loadConflicts(): Promise<void> {
    try {
      const data = await AsyncStorage.getItem(this.conflictsStorageKey);
      if (data) {
        const parsed = JSON.parse(data);
        this.conflicts = parsed.map((conflict: any) => ({
          ...conflict,
          resolvedAt: conflict.resolvedAt ? new Date(conflict.resolvedAt) : undefined
        }));
      }
    } catch (error) {
      console.error('Failed to load conflicts:', error);
      this.conflicts = [];
    }
  }

  /**
   * Save conflicts to storage
   */
  private async saveConflicts(): Promise<void> {
    try {
      await AsyncStorage.setItem(this.conflictsStorageKey, JSON.stringify(this.conflicts));
    } catch (error) {
      console.error('Failed to save conflicts:', error);
    }
  }

  /**
   * Compact the queue by removing old completed operations and resolved conflicts
   */
  public async compactQueue(): Promise<void> {
    try {
      // Remove old completed operations (keep only last 500)
      if (this.completedOperations.length > 500) {
        this.completedOperations = this.completedOperations.slice(-500);
        await this.saveCompletedOperations();
      }

      // Remove resolved conflicts older than 30 days
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      
      const originalConflictCount = this.conflicts.length;
      this.conflicts = this.conflicts.filter(conflict => {
        if (conflict.resolvedAt && conflict.resolvedAt < thirtyDaysAgo) {
          return false;
        }
        return true;
      });

      if (this.conflicts.length !== originalConflictCount) {
        await this.saveConflicts();
      }

      // Remove failed operations that have exceeded max retries and are older than 7 days
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      
      const originalQueueLength = this.queue.length;
      this.queue = this.queue.filter(operation => {
        if (operation.retryCount >= operation.maxRetries && operation.timestamp < sevenDaysAgo) {
          return false;
        }
        return true;
      });

      if (this.queue.length !== originalQueueLength) {
        await this.saveQueue();
      }

      console.log('Queue compaction completed');
    } catch (error) {
      console.error('Queue compaction failed:', error);
      throw error;
    }
  }
}