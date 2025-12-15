import { AuthenticationService } from './AuthenticationService';
import { StockManagementService } from './StockManagementService';
import { CashReconciliationService } from './CashReconciliationService';
import { AlertService } from './AlertService';
import { ReportingService } from './ReportingService';
import { ConfigurationService } from './ConfigurationService';
import { DatabaseService } from './DatabaseService';
import { DataSynchronizationService } from './DataSynchronizationService';
import { ConnectivityService } from './ConnectivityService';
import { OfflineQueueService } from './OfflineQueueService';
import { NetworkRetryService } from './NetworkRetryService';

import { UserRepository } from '../repositories/UserRepository';
import { PetrolPumpRepository } from '../repositories/PetrolPumpRepository';
import { DispenserRepository } from '../repositories/DispenserRepository';
import { ShiftRepository } from '../repositories/ShiftRepository';
import { AuditLogRepository } from '../repositories/AuditLogRepository';
import { AlertRepository } from '../repositories/AlertRepository';

import { User, UserRole } from '../types';
import { PerformanceUtils, SecurityUtils } from '../utils';

export interface ApplicationConfig {
  database: {
    name: string;
    version: number;
    enableWAL: boolean;
    cacheSize: number;
  };
  security: {
    sessionTimeoutMinutes: number;
    maxLoginAttempts: number;
    passwordMinLength: number;
    enableBiometric: boolean;
  };
  performance: {
    enableCaching: boolean;
    cacheExpiryMinutes: number;
    batchSize: number;
    enableCompression: boolean;
  };
  sync: {
    autoSyncEnabled: boolean;
    syncIntervalMinutes: number;
    maxRetries: number;
    batchSizeLimit: number;
  };
}

export interface ApplicationStatus {
  isInitialized: boolean;
  isOnline: boolean;
  currentUser: User | null;
  pendingSyncOperations: number;
  lastSyncTime: Date | null;
  systemHealth: {
    database: 'healthy' | 'warning' | 'error';
    connectivity: 'online' | 'offline' | 'limited';
    storage: 'available' | 'low' | 'full';
    performance: 'optimal' | 'degraded' | 'poor';
  };
}

export interface PerformanceMetrics {
  memoryUsage: number;
  databaseSize: number;
  cacheHitRatio: number;
  averageResponseTime: number;
  operationsPerSecond: number;
  errorRate: number;
}

/**
 * Main Application Service that coordinates all system components
 * Provides centralized initialization, configuration, and monitoring
 */
export class ApplicationService {
  private static instance: ApplicationService;
  private isInitialized = false;
  private config: ApplicationConfig;
  private performanceCache = new Map<string, any>();
  private performanceMetrics: PerformanceMetrics;

  // Core Services
  private authService!: AuthenticationService;
  private stockService!: StockManagementService;
  private cashService!: CashReconciliationService;
  private alertService!: AlertService;
  private reportingService!: ReportingService;
  private configService!: ConfigurationService;
  private dbService!: DatabaseService;
  private syncService!: DataSynchronizationService;
  private connectivityService!: ConnectivityService;
  private offlineService!: OfflineQueueService;
  private networkRetryService!: NetworkRetryService;

  // Repositories
  private userRepository!: UserRepository;
  private pumpRepository!: PetrolPumpRepository;
  private dispenserRepository!: DispenserRepository;
  private shiftRepository!: ShiftRepository;
  private auditRepository!: AuditLogRepository;
  private alertRepository!: AlertRepository;

  private constructor() {
    this.config = this.getDefaultConfig();
    this.performanceMetrics = this.initializeMetrics();
    this.initializeServices();
  }

  public static getInstance(): ApplicationService {
    if (!ApplicationService.instance) {
      ApplicationService.instance = new ApplicationService();
    }
    return ApplicationService.instance;
  }

  /**
   * Initialize the entire application system
   */
  public async initialize(config?: Partial<ApplicationConfig>): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      // Update configuration if provided
      if (config) {
        this.config = { ...this.config, ...config };
      }

      // Initialize core database service first
      await this.dbService.initialize();

      // Initialize repositories
      await this.initializeRepositories();

      // Initialize all services in dependency order
      await this.initializeAllServices();

      // Set up performance monitoring
      this.setupPerformanceMonitoring();

      // Set up security monitoring
      this.setupSecurityMonitoring();

      // Set up connectivity monitoring
      this.setupConnectivityMonitoring();

      this.isInitialized = true;
      console.log('Application initialized successfully');
    } catch (error) {
      console.error('Failed to initialize application:', error);
      throw error;
    }
  }

  /**
   * Get current application status
   */
  public async getStatus(): Promise<ApplicationStatus> {
    const syncStatus = await this.syncService.getSyncStatus();
    const connectivityStatus = this.connectivityService.getStatus();
    
    return {
      isInitialized: this.isInitialized,
      isOnline: connectivityStatus.isConnected,
      currentUser: this.authService.getCurrentUser(),
      pendingSyncOperations: syncStatus.pendingOperations,
      lastSyncTime: syncStatus.lastSyncTime || null,
      systemHealth: await this.getSystemHealth()
    };
  }

  /**
   * Get performance metrics
   */
  public getPerformanceMetrics(): PerformanceMetrics {
    return { ...this.performanceMetrics };
  }

  /**
   * Update application configuration
   */
  public async updateConfiguration(config: Partial<ApplicationConfig>): Promise<void> {
    this.config = { ...this.config, ...config };
    
    // Apply configuration changes to services
    if (config.sync) {
      await this.syncService.updateSyncConfiguration(config.sync);
    }
    
    if (config.security) {
      this.authService.updateSecurityConfig(config.security);
    }

    // Clear performance cache to reflect new settings
    this.performanceCache.clear();
  }

  /**
   * Perform system health check
   */
  public async performHealthCheck(): Promise<ApplicationStatus['systemHealth']> {
    return await this.getSystemHealth();
  }

  /**
   * Optimize system performance
   */
  public async optimizePerformance(): Promise<void> {
    const { result } = await PerformanceUtils.measureAsync('system_optimization', async () => {
      // Clear expired cache entries
      this.clearExpiredCache();

      // Optimize database
      await this.dbService.optimize();

      // Compact offline queue
      await this.offlineService.compactQueue();

      // Update performance metrics
      await this.updatePerformanceMetrics();

      return true;
    });

    console.log('Performance optimization completed');
  }

  /**
   * Perform security audit
   */
  public async performSecurityAudit(): Promise<{
    vulnerabilities: string[];
    recommendations: string[];
    riskLevel: 'low' | 'medium' | 'high';
    fullReport?: any;
  }> {
    // Use the comprehensive SecurityUtils for auditing
    const fullAudit = await SecurityUtils.performSecurityAudit(this.config);
    
    // Extract simplified format for backward compatibility
    const vulnerabilities = fullAudit.testResults.flatMap(result => 
      result.vulnerabilities.map(vuln => vuln.description)
    );
    
    const recommendations = fullAudit.testResults.flatMap(result => result.recommendations);
    
    // Determine risk level based on overall risk score
    let riskLevel: 'low' | 'medium' | 'high' = 'low';
    if (fullAudit.overallRiskScore > 60) {
      riskLevel = 'high';
    } else if (fullAudit.overallRiskScore > 30) {
      riskLevel = 'medium';
    }

    return {
      vulnerabilities,
      recommendations,
      riskLevel,
      fullReport: fullAudit
    };
  }

  /**
   * Shutdown the application gracefully
   */
  public async shutdown(): Promise<void> {
    try {
      // Process any pending operations
      await this.offlineService.processQueue();

      // Sync any remaining data
      await this.syncService.forceSyncAll();

      // Close database connections
      await this.dbService.close();

      // Clean up services
      this.connectivityService.cleanup();

      this.isInitialized = false;
      console.log('Application shutdown completed');
    } catch (error) {
      console.error('Error during application shutdown:', error);
      throw error;
    }
  }

  // Service Getters
  public getAuthService(): AuthenticationService { return this.authService; }
  public getStockService(): StockManagementService { return this.stockService; }
  public getCashService(): CashReconciliationService { return this.cashService; }
  public getAlertService(): AlertService { return this.alertService; }
  public getReportingService(): ReportingService { return this.reportingService; }
  public getConfigService(): ConfigurationService { return this.configService; }
  public getDatabaseService(): DatabaseService { return this.dbService; }
  public getSyncService(): DataSynchronizationService { return this.syncService; }
  public getConnectivityService(): ConnectivityService { return this.connectivityService; }
  public getOfflineService(): OfflineQueueService { return this.offlineService; }

  // Repository Getters
  public getUserRepository(): UserRepository { return this.userRepository; }
  public getPumpRepository(): PetrolPumpRepository { return this.pumpRepository; }
  public getDispenserRepository(): DispenserRepository { return this.dispenserRepository; }
  public getShiftRepository(): ShiftRepository { return this.shiftRepository; }
  public getAuditRepository(): AuditLogRepository { return this.auditRepository; }
  public getAlertRepository(): AlertRepository { return this.alertRepository; }

  private getDefaultConfig(): ApplicationConfig {
    return {
      database: {
        name: 'petrol_pump_db',
        version: 1,
        enableWAL: true,
        cacheSize: 2000
      },
      security: {
        sessionTimeoutMinutes: 30,
        maxLoginAttempts: 3,
        passwordMinLength: 8,
        enableBiometric: true
      },
      performance: {
        enableCaching: true,
        cacheExpiryMinutes: 15,
        batchSize: 50,
        enableCompression: true
      },
      sync: {
        autoSyncEnabled: true,
        syncIntervalMinutes: 5,
        maxRetries: 3,
        batchSizeLimit: 100
      }
    };
  }

  private initializeMetrics(): PerformanceMetrics {
    return {
      memoryUsage: 0,
      databaseSize: 0,
      cacheHitRatio: 0,
      averageResponseTime: 0,
      operationsPerSecond: 0,
      errorRate: 0
    };
  }

  private initializeServices(): void {
    // Initialize singleton services
    this.dbService = DatabaseService.getInstance();
    this.connectivityService = ConnectivityService.getInstance();
    this.syncService = DataSynchronizationService.getInstance();
    this.offlineService = OfflineQueueService.getInstance();
    this.authService = AuthenticationService.getInstance();
    this.networkRetryService = NetworkRetryService.getInstance();
  }

  private async initializeRepositories(): Promise<void> {
    this.userRepository = new UserRepository();
    this.pumpRepository = new PetrolPumpRepository();
    this.dispenserRepository = new DispenserRepository();
    this.shiftRepository = new ShiftRepository();
    this.auditRepository = new AuditLogRepository();
    this.alertRepository = new AlertRepository();

    // Repositories don't need explicit initialization in this implementation
    // They are initialized when first used
  }

  private async initializeAllServices(): Promise<void> {
    // Initialize services that depend on repositories
    this.stockService = new StockManagementService(
      this.shiftRepository,
      this.dispenserRepository
    );

    this.cashService = new CashReconciliationService(
      this.shiftRepository,
      this.dispenserRepository,
      { cash_percentage: 5, cash_absolute: 100 }
    );

    this.alertService = new AlertService(
      this.alertRepository,
      this.shiftRepository,
      this.userRepository,
      {
        escalationDelayMinutes: 30,
        notificationChannels: [
          { type: 'PUSH', recipient: 'manager', enabled: true },
          { type: 'EMAIL', recipient: 'manager@example.com', enabled: true }
        ],
        escalationRules: []
      }
    );

    this.reportingService = new ReportingService(
      this.shiftRepository,
      this.dispenserRepository,
      this.pumpRepository
    );

    this.configService = new ConfigurationService(
      this.dispenserRepository,
      this.shiftRepository,
      this.auditRepository
    );

    // Initialize all services
    await Promise.all([
      this.connectivityService.initialize(),
      this.syncService.initialize(),
      this.offlineService.initialize()
    ]);
  }

  private setupPerformanceMonitoring(): void {
    // Set up periodic performance metric updates
    setInterval(async () => {
      await this.updatePerformanceMetrics();
    }, 60000); // Update every minute
  }

  private setupSecurityMonitoring(): void {
    // Monitor authentication events
    this.authService.on('loginAttempt', (event) => {
      if (!event.success) {
        console.warn('Failed login attempt:', event);
      }
    });

    this.authService.on('sessionExpired', (event) => {
      console.info('Session expired:', event);
    });
  }

  private setupConnectivityMonitoring(): void {
    this.connectivityService.addListener({
      onConnected: () => {
        console.info('Connectivity restored');
        // Trigger sync when connectivity is restored
        this.syncService.forceSyncAll().catch(console.error);
      },
      onDisconnected: () => {
        console.warn('Connectivity lost');
      },
      onConnectionChanged: (status) => {
        console.info('Connection changed:', status);
      }
    });
  }

  private async getSystemHealth(): Promise<ApplicationStatus['systemHealth']> {
    const dbHealth = await this.checkDatabaseHealth();
    const connectivityHealth = this.checkConnectivityHealth();
    const storageHealth = await this.checkStorageHealth();
    const performanceHealth = this.checkPerformanceHealth();

    return {
      database: dbHealth,
      connectivity: connectivityHealth,
      storage: storageHealth,
      performance: performanceHealth
    };
  }

  private async checkDatabaseHealth(): Promise<'healthy' | 'warning' | 'error'> {
    try {
      const isHealthy = await this.dbService.healthCheck();
      return isHealthy ? 'healthy' : 'warning';
    } catch (error) {
      return 'error';
    }
  }

  private checkConnectivityHealth(): 'online' | 'offline' | 'limited' {
    const status = this.connectivityService.getStatus();
    if (!status.isConnected) return 'offline';
    if (!status.isInternetReachable) return 'limited';
    return 'online';
  }

  private async checkStorageHealth(): Promise<'available' | 'low' | 'full'> {
    try {
      const dbSize = await this.dbService.getDatabaseSize();
      const maxSize = 100 * 1024 * 1024; // 100MB limit
      
      if (dbSize > maxSize * 0.9) return 'full';
      if (dbSize > maxSize * 0.7) return 'low';
      return 'available';
    } catch (error) {
      return 'available'; // Default to available if we can't check
    }
  }

  private checkPerformanceHealth(): 'optimal' | 'degraded' | 'poor' {
    if (this.performanceMetrics.averageResponseTime > 2000) return 'poor';
    if (this.performanceMetrics.averageResponseTime > 1000) return 'degraded';
    return 'optimal';
  }



  private clearExpiredCache(): void {
    const now = Date.now();
    const expiryTime = this.config.performance.cacheExpiryMinutes * 60 * 1000;

    for (const [key, value] of this.performanceCache.entries()) {
      if (value.timestamp && (now - value.timestamp) > expiryTime) {
        this.performanceCache.delete(key);
      }
    }
  }

  private async updatePerformanceMetrics(): Promise<void> {
    try {
      // Update database size
      this.performanceMetrics.databaseSize = await this.dbService.getDatabaseSize();

      // Update cache hit ratio
      const cacheStats = this.getCacheStats();
      this.performanceMetrics.cacheHitRatio = cacheStats.hitRatio;

      // Update memory usage (simplified)
      this.performanceMetrics.memoryUsage = process.memoryUsage?.()?.heapUsed || 0;

      // Update other metrics based on recent operations
      // This would be implemented based on actual operation tracking
    } catch (error) {
      console.error('Failed to update performance metrics:', error);
    }
  }

  private getCacheStats(): { hitRatio: number; totalRequests: number; hits: number } {
    // This would track actual cache performance
    // For now, return mock data
    return {
      hitRatio: 0.85,
      totalRequests: 1000,
      hits: 850
    };
  }
}

// Export singleton instance
export const applicationService = ApplicationService.getInstance();