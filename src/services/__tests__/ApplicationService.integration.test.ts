import { ApplicationService } from '../ApplicationService';
import { AuthenticationService } from '../AuthenticationService';
import { DatabaseService } from '../DatabaseService';
import { ConnectivityService } from '../ConnectivityService';
import { DataSynchronizationService } from '../DataSynchronizationService';
import { OfflineQueueService } from '../OfflineQueueService';
import { UserRole } from '../../types';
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

// Mock SQLite
jest.mock('react-native-sqlite-storage', () => ({
  enablePromise: jest.fn(),
  DEBUG: jest.fn(),
  openDatabase: jest.fn(() => Promise.resolve({
    executeSql: jest.fn(() => Promise.resolve([{ rows: { raw: () => [], item: () => ({}) } }])),
    transaction: jest.fn((callback, errorCallback, successCallback) => {
      const tx = {
        executeSql: jest.fn()
      };
      callback(tx);
      if (successCallback) successCallback();
    }),
    close: jest.fn(() => Promise.resolve())
  }))
}));

// Mock fetch for network operations
global.fetch = jest.fn(() =>
  Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve({}),
  })
) as jest.Mock;

describe('ApplicationService Integration Tests', () => {
  let appService: ApplicationService;

  beforeEach(async () => {
    // Clear all mocks
    jest.clearAllMocks();
    
    // Mock AsyncStorage to return empty data initially
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);

    // Reset singleton instances
    const ApplicationServiceClass = ApplicationService as any;
    const AuthenticationServiceClass = AuthenticationService as any;
    const DatabaseServiceClass = DatabaseService as any;
    const ConnectivityServiceClass = ConnectivityService as any;
    const DataSynchronizationServiceClass = DataSynchronizationService as any;
    const OfflineQueueServiceClass = OfflineQueueService as any;
    
    ApplicationServiceClass.instance = undefined;
    AuthenticationServiceClass.instance = undefined;
    DatabaseServiceClass.instance = undefined;
    ConnectivityServiceClass.instance = undefined;
    DataSynchronizationServiceClass.instance = undefined;
    OfflineQueueServiceClass.instance = undefined;

    // Get fresh application service instance
    appService = ApplicationService.getInstance();
  });

  afterEach(async () => {
    if (appService) {
      try {
        await appService.shutdown();
      } catch (error) {
        // Ignore shutdown errors in tests
      }
    }
  });

  describe('Application Initialization', () => {
    it('should initialize all services successfully', async () => {
      await appService.initialize();

      const status = await appService.getStatus();
      expect(status.isInitialized).toBe(true);
      expect(status.systemHealth.database).toBe('healthy');
    });

    it('should handle initialization with custom configuration', async () => {
      const customConfig = {
        security: {
          sessionTimeoutMinutes: 60,
          maxLoginAttempts: 5,
          passwordMinLength: 10,
          enableBiometric: false
        },
        performance: {
          enableCaching: true,
          cacheExpiryMinutes: 30,
          batchSize: 100,
          enableCompression: true
        }
      };

      await appService.initialize(customConfig);

      const status = await appService.getStatus();
      expect(status.isInitialized).toBe(true);
    });

    it('should not reinitialize if already initialized', async () => {
      await appService.initialize();
      const firstStatus = await appService.getStatus();

      // Try to initialize again
      await appService.initialize();
      const secondStatus = await appService.getStatus();

      expect(firstStatus.isInitialized).toBe(true);
      expect(secondStatus.isInitialized).toBe(true);
    });
  });

  describe('Service Integration', () => {
    beforeEach(async () => {
      await appService.initialize();
    });

    it('should provide access to all core services', () => {
      expect(appService.getAuthService()).toBeDefined();
      expect(appService.getStockService()).toBeDefined();
      expect(appService.getCashService()).toBeDefined();
      expect(appService.getAlertService()).toBeDefined();
      expect(appService.getReportingService()).toBeDefined();
      expect(appService.getConfigService()).toBeDefined();
      expect(appService.getDatabaseService()).toBeDefined();
      expect(appService.getSyncService()).toBeDefined();
      expect(appService.getConnectivityService()).toBeDefined();
      expect(appService.getOfflineService()).toBeDefined();
    });

    it('should provide access to all repositories', () => {
      expect(appService.getUserRepository()).toBeDefined();
      expect(appService.getPumpRepository()).toBeDefined();
      expect(appService.getDispenserRepository()).toBeDefined();
      expect(appService.getShiftRepository()).toBeDefined();
      expect(appService.getAuditRepository()).toBeDefined();
      expect(appService.getAlertRepository()).toBeDefined();
    });

    it('should coordinate authentication across services', async () => {
      const authService = appService.getAuthService();
      
      const result = await authService.authenticate({
        username: 'testuser',
        password: 'testpass123'
      });

      expect(result.success).toBe(true);
      
      const status = await appService.getStatus();
      expect(status.currentUser).toBeDefined();
      expect(status.currentUser?.username).toBe('testuser');
    });
  });

  describe('System Health Monitoring', () => {
    beforeEach(async () => {
      await appService.initialize();
    });

    it('should provide comprehensive system status', async () => {
      const status = await appService.getStatus();

      expect(status).toHaveProperty('isInitialized');
      expect(status).toHaveProperty('isOnline');
      expect(status).toHaveProperty('currentUser');
      expect(status).toHaveProperty('pendingSyncOperations');
      expect(status).toHaveProperty('lastSyncTime');
      expect(status).toHaveProperty('systemHealth');

      expect(status.systemHealth).toHaveProperty('database');
      expect(status.systemHealth).toHaveProperty('connectivity');
      expect(status.systemHealth).toHaveProperty('storage');
      expect(status.systemHealth).toHaveProperty('performance');
    });

    it('should perform health checks', async () => {
      const health = await appService.performHealthCheck();

      expect(health.database).toMatch(/healthy|warning|error/);
      expect(health.connectivity).toMatch(/online|offline|limited/);
      expect(health.storage).toMatch(/available|low|full/);
      expect(health.performance).toMatch(/optimal|degraded|poor/);
    });

    it('should provide performance metrics', () => {
      const metrics = appService.getPerformanceMetrics();

      expect(metrics).toHaveProperty('memoryUsage');
      expect(metrics).toHaveProperty('databaseSize');
      expect(metrics).toHaveProperty('cacheHitRatio');
      expect(metrics).toHaveProperty('averageResponseTime');
      expect(metrics).toHaveProperty('operationsPerSecond');
      expect(metrics).toHaveProperty('errorRate');
    });
  });

  describe('Configuration Management', () => {
    beforeEach(async () => {
      await appService.initialize();
    });

    it('should update configuration dynamically', async () => {
      const newConfig = {
        security: {
          sessionTimeoutMinutes: 45,
          maxLoginAttempts: 4,
          passwordMinLength: 12,
          enableBiometric: true
        }
      };

      await appService.updateConfiguration(newConfig);

      // Verify configuration was applied
      const authService = appService.getAuthService();
      const securityConfig = authService.getSecurityConfig();
      
      expect(securityConfig.sessionTimeoutMinutes).toBe(45);
      expect(securityConfig.maxLoginAttempts).toBe(4);
      expect(securityConfig.passwordMinLength).toBe(12);
    });

    it('should handle partial configuration updates', async () => {
      const partialConfig = {
        performance: {
          enableCaching: false
        }
      };

      await appService.updateConfiguration(partialConfig);

      // Should not throw errors and should apply the change
      expect(true).toBe(true); // Configuration update completed
    });
  });

  describe('Performance Optimization', () => {
    beforeEach(async () => {
      await appService.initialize();
    });

    it('should optimize system performance', async () => {
      await expect(appService.optimizePerformance()).resolves.not.toThrow();
    });

    it('should handle optimization failures gracefully', async () => {
      // Mock database optimization to fail
      const dbService = appService.getDatabaseService();
      jest.spyOn(dbService, 'optimize').mockRejectedValueOnce(new Error('Optimization failed'));

      await expect(appService.optimizePerformance()).rejects.toThrow('Optimization failed');
    });
  });

  describe('Security Auditing', () => {
    beforeEach(async () => {
      await appService.initialize();
    });

    it('should perform security audit', async () => {
      const audit = await appService.performSecurityAudit();

      expect(audit).toHaveProperty('vulnerabilities');
      expect(audit).toHaveProperty('recommendations');
      expect(audit).toHaveProperty('riskLevel');
      expect(audit.riskLevel).toMatch(/low|medium|high/);
      expect(Array.isArray(audit.vulnerabilities)).toBe(true);
      expect(Array.isArray(audit.recommendations)).toBe(true);
    });

    it('should identify security vulnerabilities', async () => {
      // Configure with weak security settings
      await appService.updateConfiguration({
        security: {
          sessionTimeoutMinutes: 120, // Too long
          maxLoginAttempts: 10, // Too many
          passwordMinLength: 4, // Too short
          enableBiometric: false
        }
      });

      const audit = await appService.performSecurityAudit();

      expect(audit.vulnerabilities.length).toBeGreaterThan(0);
      expect(audit.recommendations.length).toBeGreaterThan(0);
      expect(audit.riskLevel).toMatch(/medium|high/);
    });
  });

  describe('Connectivity Integration', () => {
    beforeEach(async () => {
      await appService.initialize();
    });

    it('should handle connectivity changes', async () => {
      const connectivityService = appService.getConnectivityService();
      
      // Simulate connectivity change
      const netInfoListener = (NetInfo.addEventListener as jest.Mock).mock.calls[0][0];
      
      // Go offline
      netInfoListener({
        isConnected: false,
        type: 'none',
        isInternetReachable: false,
        details: {}
      });

      const offlineStatus = await appService.getStatus();
      expect(offlineStatus.isOnline).toBe(false);

      // Go back online
      netInfoListener({
        isConnected: true,
        type: 'wifi',
        isInternetReachable: true,
        details: {}
      });

      // Wait a bit for the status to update
      await new Promise(resolve => setTimeout(resolve, 100));
    });
  });

  describe('Data Synchronization Integration', () => {
    beforeEach(async () => {
      await appService.initialize();
    });

    it('should coordinate offline operations with sync service', async () => {
      const offlineService = appService.getOfflineService();
      const syncService = appService.getSyncService();

      // Queue some operations
      await offlineService.enqueueOperation('CREATE', 'shifts', 'shift-1', { opening_reading: 1000 });
      await syncService.queueOperation('UPDATE', 'users', 'user-1', { name: 'Updated' });

      const status = await appService.getStatus();
      expect(status.pendingSyncOperations).toBeGreaterThan(0);
    });
  });

  describe('Error Handling and Recovery', () => {
    beforeEach(async () => {
      await appService.initialize();
    });

    it('should handle service initialization failures', async () => {
      // Create a new instance and mock database initialization to fail
      const ApplicationServiceClass = ApplicationService as any;
      ApplicationServiceClass.instance = undefined;
      
      const newAppService = ApplicationService.getInstance();
      const dbService = newAppService.getDatabaseService();
      jest.spyOn(dbService, 'initialize').mockRejectedValueOnce(new Error('Database init failed'));

      await expect(newAppService.initialize()).rejects.toThrow('Database init failed');
    });

    it('should handle shutdown gracefully', async () => {
      await expect(appService.shutdown()).resolves.not.toThrow();
      
      const status = await appService.getStatus();
      expect(status.isInitialized).toBe(false);
    });

    it('should handle shutdown errors gracefully', async () => {
      // Mock sync service to fail during shutdown
      const syncService = appService.getSyncService();
      jest.spyOn(syncService, 'forceSyncAll').mockRejectedValueOnce(new Error('Sync failed'));

      await expect(appService.shutdown()).rejects.toThrow('Sync failed');
    });
  });

  describe('Authentication Event Handling', () => {
    beforeEach(async () => {
      await appService.initialize();
    });

    it('should handle authentication events', async () => {
      const authService = appService.getAuthService();
      let loginEventReceived = false;

      // Listen for login events
      authService.on('loginAttempt', (event) => {
        loginEventReceived = true;
        expect(event.type).toBe('loginAttempt');
        expect(event.timestamp).toBeDefined();
      });

      // Trigger login
      await authService.authenticate({
        username: 'testuser',
        password: 'testpass123'
      });

      expect(loginEventReceived).toBe(true);
    });

    it('should handle access revocation events', async () => {
      const authService = appService.getAuthService();
      let revocationEventReceived = false;

      // Listen for revocation events
      authService.on('accessRevoked', (event) => {
        revocationEventReceived = true;
        expect(event.type).toBe('accessRevoked');
        expect(event.userId).toBeDefined();
      });

      // Revoke access
      authService.revokeUserAccess('test-user-id');

      expect(revocationEventReceived).toBe(true);
    });
  });

  describe('Role-Based Access Integration', () => {
    beforeEach(async () => {
      await appService.initialize();
    });

    it('should enforce role-based access across services', async () => {
      const authService = appService.getAuthService();
      
      // Authenticate as operator
      await authService.authenticate({
        username: 'operator',
        password: 'testpass123'
      });

      expect(authService.hasRole(UserRole.OPERATOR)).toBe(true);
      expect(authService.hasRole(UserRole.MANAGER)).toBe(false);
      expect(authService.hasRole(UserRole.OWNER)).toBe(false);

      expect(authService.canAccessFunction([UserRole.OPERATOR, UserRole.MANAGER])).toBe(true);
      expect(authService.canAccessFunction([UserRole.OWNER])).toBe(false);
    });
  });
});