import { 
  ErrorHandlingUtils, 
  AppError, 
  ErrorType, 
  NetworkOperationResult,
  RetryConfig,
  ErrorConfigs 
} from '../utils/ErrorHandlingUtils';
import { ConnectivityService } from './ConnectivityService';
import { OfflineQueueService } from './OfflineQueueService';

export interface NetworkRequest {
  id: string;
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  headers?: Record<string, string>;
  body?: any;
  timeout?: number;
}

export interface NetworkResponse<T = any> {
  status: number;
  statusText: string;
  data: T;
  headers: Record<string, string>;
}

export interface QueuedOperation {
  id: string;
  operation: () => Promise<any>;
  operationName: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  maxRetries: number;
  createdAt: Date;
}

export class NetworkRetryService {
  private static instance: NetworkRetryService;
  private connectivityService: ConnectivityService;
  private offlineQueueService: OfflineQueueService;
  private pendingOperations: Map<string, QueuedOperation> = new Map();
  private isProcessingQueue = false;

  private constructor() {
    this.connectivityService = ConnectivityService.getInstance();
    this.offlineQueueService = OfflineQueueService.getInstance();
    
    // Listen for connectivity changes
    this.connectivityService.onConnectivityChange((isConnected) => {
      if (isConnected) {
        this.processPendingOperations();
      }
    });
  }

  public static getInstance(): NetworkRetryService {
    if (!NetworkRetryService.instance) {
      NetworkRetryService.instance = new NetworkRetryService();
    }
    return NetworkRetryService.instance;
  }

  /**
   * Execute a network request with retry logic and offline handling
   */
  async executeRequest<T>(
    request: NetworkRequest,
    operationName: string,
    config?: Partial<RetryConfig>
  ): Promise<NetworkOperationResult<T>> {
    // Check connectivity first
    const isConnected = await this.connectivityService.isConnected();
    
    if (!isConnected) {
      return this.handleOfflineRequest<T>(request, operationName);
    }

    // Execute with retry logic
    return ErrorHandlingUtils.executeWithRetry(
      () => this.performNetworkRequest<T>(request),
      operationName,
      config
    );
  }

  /**
   * Execute a business operation with comprehensive error handling
   */
  async executeOperation<T>(
    operation: () => Promise<T>,
    operationName: string,
    config?: Partial<RetryConfig>,
    fallbackValue?: T
  ): Promise<NetworkOperationResult<T>> {
    try {
      // Check connectivity for network-dependent operations
      const isConnected = await this.connectivityService.isConnected();
      
      if (!isConnected && this.isNetworkDependentOperation(operationName)) {
        // Queue operation for later execution
        const queuedOp: QueuedOperation = {
          id: this.generateOperationId(),
          operation,
          operationName,
          priority: this.getOperationPriority(operationName),
          maxRetries: config?.maxAttempts || 3,
          createdAt: new Date()
        };
        
        this.pendingOperations.set(queuedOp.id, queuedOp);
        
        // Try to provide fallback value or cached data
        if (fallbackValue !== undefined) {
          return {
            success: true,
            data: fallbackValue,
            attempts: 0
          };
        }
        
        // Return offline error
        const offlineError = ErrorHandlingUtils.createError(
          ErrorType.OFFLINE,
          'OFFLINE_OPERATION',
          'Operation queued for when connection is restored',
          'You are currently offline. This operation will be completed when connection is restored.',
          { operationId: queuedOp.id }
        );
        
        return {
          success: false,
          error: offlineError,
          attempts: 0
        };
      }

      // Execute with retry logic
      return await ErrorHandlingUtils.executeWithRetry(
        operation,
        operationName,
        config
      );
      
    } catch (error) {
      const appError = error instanceof Error 
        ? ErrorHandlingUtils.createError(
            ErrorType.SYSTEM,
            'OPERATION_FAILED',
            error.message,
            `Failed to ${operationName}. Please try again.`,
            error
          )
        : error as AppError;
        
      return {
        success: false,
        error: appError,
        attempts: 1
      };
    }
  }

  /**
   * Execute stock management operations with specific error handling
   */
  async executeStockOperation<T>(
    operation: () => Promise<T>,
    operationName: string
  ): Promise<NetworkOperationResult<T>> {
    return this.executeOperation(
      operation,
      operationName,
      ErrorConfigs.stockEntry
    );
  }

  /**
   * Execute cash reconciliation operations with specific error handling
   */
  async executeCashOperation<T>(
    operation: () => Promise<T>,
    operationName: string
  ): Promise<NetworkOperationResult<T>> {
    return this.executeOperation(
      operation,
      operationName,
      ErrorConfigs.cashReconciliation
    );
  }

  /**
   * Execute authentication operations (no retry for security)
   */
  async executeAuthOperation<T>(
    operation: () => Promise<T>,
    operationName: string
  ): Promise<NetworkOperationResult<T>> {
    return this.executeOperation(
      operation,
      operationName,
      ErrorConfigs.authentication
    );
  }

  /**
   * Execute report generation operations with extended timeout
   */
  async executeReportOperation<T>(
    operation: () => Promise<T>,
    operationName: string
  ): Promise<NetworkOperationResult<T>> {
    return this.executeOperation(
      operation,
      operationName,
      ErrorConfigs.reportGeneration
    );
  }

  /**
   * Execute data synchronization operations with aggressive retry
   */
  async executeSyncOperation<T>(
    operation: () => Promise<T>,
    operationName: string
  ): Promise<NetworkOperationResult<T>> {
    return this.executeOperation(
      operation,
      operationName,
      ErrorConfigs.dataSync
    );
  }

  /**
   * Get pending operations count
   */
  getPendingOperationsCount(): number {
    return this.pendingOperations.size;
  }

  /**
   * Get pending operations by priority
   */
  getPendingOperations(): QueuedOperation[] {
    return Array.from(this.pendingOperations.values())
      .sort((a, b) => {
        // Sort by priority, then by creation time
        const priorityOrder = { HIGH: 3, MEDIUM: 2, LOW: 1 };
        const priorityDiff = priorityOrder[b.priority] - priorityOrder[a.priority];
        if (priorityDiff !== 0) return priorityDiff;
        return a.createdAt.getTime() - b.createdAt.getTime();
      });
  }

  /**
   * Cancel a pending operation
   */
  cancelPendingOperation(operationId: string): boolean {
    return this.pendingOperations.delete(operationId);
  }

  /**
   * Clear all pending operations
   */
  clearPendingOperations(): void {
    this.pendingOperations.clear();
  }

  /**
   * Process pending operations when connectivity is restored
   */
  private async processPendingOperations(): Promise<void> {
    if (this.isProcessingQueue || this.pendingOperations.size === 0) {
      return;
    }

    this.isProcessingQueue = true;
    
    try {
      const operations = this.getPendingOperations();
      
      for (const queuedOp of operations) {
        try {
          // Check if still connected
          const isConnected = await this.connectivityService.isConnected();
          if (!isConnected) {
            break; // Stop processing if connection lost
          }

          // Execute the operation
          await queuedOp.operation();
          
          // Remove from pending operations on success
          this.pendingOperations.delete(queuedOp.id);
          
        } catch (error) {
          console.error(`Failed to execute pending operation ${queuedOp.id}:`, error);
          
          // Reduce retry count
          queuedOp.maxRetries--;
          
          if (queuedOp.maxRetries <= 0) {
            // Remove operation if no retries left
            this.pendingOperations.delete(queuedOp.id);
            console.warn(`Giving up on operation ${queuedOp.id} after max retries`);
          }
        }
      }
    } finally {
      this.isProcessingQueue = false;
    }
  }

  /**
   * Handle offline requests by queuing them
   */
  private async handleOfflineRequest<T>(
    request: NetworkRequest,
    operationName: string
  ): Promise<NetworkOperationResult<T>> {
    // Queue the request for later execution
    await this.offlineQueueService.enqueue({
      id: request.id,
      type: 'NETWORK_REQUEST',
      data: request,
      timestamp: new Date(),
      retryCount: 0
    });

    const offlineError = ErrorHandlingUtils.createError(
      ErrorType.OFFLINE,
      'OFFLINE_REQUEST',
      'Request queued for when connection is restored',
      'You are currently offline. This request will be sent when connection is restored.'
    );

    return {
      success: false,
      error: offlineError,
      attempts: 0
    };
  }

  /**
   * Perform the actual network request
   */
  private async performNetworkRequest<T>(request: NetworkRequest): Promise<T> {
    const controller = new AbortController();
    const timeoutId = request.timeout 
      ? setTimeout(() => controller.abort(), request.timeout)
      : null;

    try {
      const response = await fetch(request.url, {
        method: request.method,
        headers: {
          'Content-Type': 'application/json',
          ...request.headers
        },
        body: request.body ? JSON.stringify(request.body) : undefined,
        signal: controller.signal
      });

      if (timeoutId) {
        clearTimeout(timeoutId);
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      return data;
      
    } catch (error) {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      
      if (error.name === 'AbortError') {
        throw new Error('Request timeout');
      }
      
      throw error;
    }
  }

  /**
   * Determine if operation is network dependent
   */
  private isNetworkDependentOperation(operationName: string): boolean {
    const networkOperations = [
      'sync',
      'upload',
      'download',
      'authenticate',
      'report generation',
      'data export'
    ];
    
    return networkOperations.some(op => 
      operationName.toLowerCase().includes(op.toLowerCase())
    );
  }

  /**
   * Get operation priority based on operation name
   */
  private getOperationPriority(operationName: string): 'LOW' | 'MEDIUM' | 'HIGH' {
    if (operationName.includes('auth') || operationName.includes('critical')) {
      return 'HIGH';
    }
    if (operationName.includes('stock') || operationName.includes('cash')) {
      return 'MEDIUM';
    }
    return 'LOW';
  }

  /**
   * Generate unique operation ID
   */
  private generateOperationId(): string {
    return `op_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

// Export singleton instance
export const networkRetryService = NetworkRetryService.getInstance();