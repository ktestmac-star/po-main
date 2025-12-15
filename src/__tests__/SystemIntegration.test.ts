import { ApplicationService } from '../services/ApplicationService';
import { UserRole, ShiftType, FuelType } from '../types';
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
    executeSql: jest.fn(() => Promise.resolve([{ 
      rows: { 
        raw: () => [], 
        item: (index: number) => ({ count: 0, page_count: 100, page_size: 4096 }),
        length: 0
      } 
    }])),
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

describe('Complete System Integration Tests', () => {
  let appService: ApplicationService;

  beforeEach(async () => {
    // Clear all mocks
    jest.clearAllMocks();
    
    // Mock AsyncStorage to return empty data initially
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);

    // Reset singleton instances
    const ApplicationServiceClass = ApplicationService as any;
    ApplicationServiceClass.instance = undefined;

    // Get fresh application service instance
    appService = ApplicationService.getInstance();
    await appService.initialize();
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

  describe('Complete Shift Workflow', () => {
    it('should handle complete shift workflow from login to completion', async () => {
      // Step 1: Authenticate operator
      const authService = appService.getAuthService();
      const authResult = await authService.authenticate({
        username: 'operator1',
        password: 'testpass123'
      });

      expect(authResult.success).toBe(true);
      expect(authResult.user?.role).toBe(UserRole.OPERATOR);

      // Step 2: Create dispenser and pump (would normally be done by admin)
      const dispenserRepo = appService.getDispenserRepository();
      const pumpRepo = appService.getPumpRepository();
      
      const pump = {
        id: 'pump-1',
        name: 'Main Pump',
        location: 'Test Location',
        owner_id: 'owner-1',
        created_at: new Date(),
        updated_at: new Date()
      };

      const dispenser = {
        id: 'dispenser-1',
        dispenser_code: 'D001',
        fuel_type: FuelType.PETROL,
        petrol_pump_id: 'pump-1',
        current_price: 95.50,
        is_active: true,
        created_at: new Date(),
        updated_at: new Date()
      };

      // Step 3: Start shift with opening stock
      const stockService = appService.getStockService();
      const openingResult = await stockService.createShiftWithOpeningStock(
        'dispenser-1',
        authResult.user!.id,
        ShiftType.MORNING,
        1000.0
      );

      expect(openingResult.success).toBe(true);

      // Step 4: Record closing stock
      const closingResult = await stockService.recordClosingStock(
        openingResult.shift!.id,
        1150.0
      );

      expect(closingResult.success).toBe(true);
      expect(closingResult.shift!.fuel_sold).toBe(150.0);

      // Step 5: Record cash reconciliation
      const cashService = appService.getCashService();
      const cashResult = await cashService.recordCashEntry(
        openingResult.shift!.id,
        {
          actual_cash: 14000.0,
          digital_payments: 325.0,
          cash_used: 50.0,
          cash_usage_reason: 'Change for customer'
        }
      );

      expect(cashResult.success).toBe(true);

      // Step 6: Check for alerts (should be none for this normal scenario)
      const alertService = appService.getAlertService();
      const alerts = await alertService.getUnresolvedAlerts();
      expect(alerts.length).toBe(0);

      // Step 7: Generate report
      const reportingService = appService.getReportingService();
      const report = await reportingService.generateReport();
      
      expect(report.shifts.length).toBeGreaterThan(0);
      expect(report.totalFuelSold).toBe(150.0);
    });

    it('should handle discrepancy detection and alerting', async () => {
      // Authenticate
      const authService = appService.getAuthService();
      await authService.authenticate({
        username: 'operator1',
        password: 'testpass123'
      });

      // Start shift
      const stockService = appService.getStockService();
      const openingResult = await stockService.createShiftWithOpeningStock(
        'dispenser-1',
        'operator-1',
        ShiftType.MORNING,
        1000.0
      );

      // Record closing stock
      await stockService.recordClosingStock(
        openingResult.shift!.id,
        1150.0
      );

      // Record cash with significant discrepancy
      const cashService = appService.getCashService();
      const cashResult = await cashService.recordCashEntry(
        openingResult.shift!.id,
        {
          actual_cash: 12000.0, // Significantly less than expected 14325
          digital_payments: 0.0,
          cash_used: 0.0,
          cash_usage_reason: ''
        }
      );

      expect(cashResult.success).toBe(true);

      // Check that alert was generated
      const alertService = appService.getAlertService();
      const alerts = await alertService.getUnresolvedAlerts();
      expect(alerts.length).toBeGreaterThan(0);
      
      const discrepancyAlert = alerts.find((alert: any) => 
        alert.type === 'CASH'
      );
      expect(discrepancyAlert).toBeDefined();
    });
  });

  describe('Manager Review Workflow', () => {
    it('should handle manager review of flagged shifts', async () => {
      // First create a flagged shift (from previous test scenario)
      const authService = appService.getAuthService();
      await authService.authenticate({
        username: 'operator1',
        password: 'testpass123'
      });

      const stockService = appService.getStockService();
      const openingResult = await stockService.createShiftWithOpeningStock(
        'dispenser-1',
        'operator-1',
        ShiftType.MORNING,
        1000.0
      );

      await stockService.recordClosingStock(
        openingResult.shift!.id,
        1150.0
      );

      const cashService = appService.getCashService();
      await cashService.recordCashEntry(
        openingResult.shift!.id,
        {
          actual_cash: 12000.0,
          digital_payments: 0.0,
          cash_used: 0.0,
          cash_usage_reason: ''
        }
      );

      // Now authenticate as manager
      await authService.authenticate({
        username: 'manager1',
        password: 'testpass123'
      });

      // Get unresolved alerts for review
      const alertService = appService.getAlertService();
      const alerts = await alertService.getUnresolvedAlerts();
      expect(alerts.length).toBeGreaterThan(0);

      // Review the alert
      const alert = alerts[0];
      await alertService.resolveAlert(
        alert.id,
        'Discrepancy explained by customer refund'
      );

      // Verify alert is resolved
      const resolvedAlerts = await alertService.getUnresolvedAlerts();
      expect(resolvedAlerts.length).toBe(0);
    });
  });

  describe('Owner Reporting Workflow', () => {
    it('should generate comprehensive reports for owner', async () => {
      // Authenticate as owner
      const authService = appService.getAuthService();
      await authService.authenticate({
        username: 'owner1',
        password: 'testpass123'
      });

      const reportingService = appService.getReportingService();

      // Generate comprehensive report
      const report = await reportingService.generateReport();
      expect(report).toBeDefined();
      expect(report.shifts).toBeDefined();

      // Get dashboard metrics
      const metrics = await reportingService.getDashboardMetrics();
      expect(metrics).toBeDefined();
      expect(metrics.todayFuelSold).toBeDefined();

      // Test export functionality
      const exportData = await reportingService.generateExports(report);
      expect(exportData.excel).toBeDefined();
      expect(exportData.pdf).toBeDefined();
    });
  });

  describe('Offline Capabilities', () => {
    it('should handle offline operations and sync when online', async () => {
      // Simulate going offline
      (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
        isConnected: false,
        type: 'none',
        isInternetReachable: false,
        details: {}
      });

      const connectivityService = appService.getConnectivityService();
      const offlineService = appService.getOfflineService();

      // Perform operations while offline
      await offlineService.enqueueOperation(
        'CREATE',
        'shifts',
        'offline-shift-1',
        { opening_reading: 2000 }
      );

      await offlineService.enqueueOperation(
        'UPDATE',
        'shifts',
        'offline-shift-1',
        { closing_reading: 2100 }
      );

      // Verify operations are queued
      const stats = offlineService.getQueueStats();
      expect(stats.pendingOperations).toBe(2);

      // Simulate going back online
      (NetInfo.fetch as jest.Mock).mockResolvedValue({
        isConnected: true,
        type: 'wifi',
        isInternetReachable: true,
        details: {}
      });

      // Trigger connectivity change
      const netInfoListener = (NetInfo.addEventListener as jest.Mock).mock.calls[0][0];
      netInfoListener({
        isConnected: true,
        type: 'wifi',
        isInternetReachable: true,
        details: {}
      });

      // Wait for auto-sync
      await new Promise(resolve => setTimeout(resolve, 200));

      // Verify sync status
      const syncService = appService.getSyncService();
      const syncStatus = await syncService.getSyncStatus();
      expect(syncStatus.isOnline).toBe(true);
    });
  });

  describe('System Performance and Security', () => {
    it('should perform system optimization', async () => {
      await expect(appService.optimizePerformance()).resolves.not.toThrow();
      
      const metrics = appService.getPerformanceMetrics();
      expect(metrics).toBeDefined();
      expect(typeof metrics.memoryUsage).toBe('number');
      expect(typeof metrics.databaseSize).toBe('number');
    });

    it('should perform security audit', async () => {
      const audit = await appService.performSecurityAudit();
      
      expect(audit.vulnerabilities).toBeDefined();
      expect(audit.recommendations).toBeDefined();
      expect(audit.riskLevel).toMatch(/low|medium|high/);
      expect(audit.fullReport).toBeDefined();
    });

    it('should handle system health monitoring', async () => {
      const health = await appService.performHealthCheck();
      
      expect(health.database).toMatch(/healthy|warning|error/);
      expect(health.connectivity).toMatch(/online|offline|limited/);
      expect(health.storage).toMatch(/available|low|full/);
      expect(health.performance).toMatch(/optimal|degraded|poor/);
    });
  });

  describe('Configuration Management', () => {
    it('should handle dynamic configuration updates', async () => {
      const configService = appService.getConfigService();
      
      // Update dispenser configuration
      const updateResult = await configService.updateDispenserConfiguration(
        'dispenser-1',
        {
          fuel_type: 'PETROL' as any,
          is_active: true
        }
      );
      
      expect(updateResult).toBeDefined();

      // Update system configuration
      await configService.updateConfiguration(
        'pump-1',
        {
          system_parameters: [
            {
              name: 'sessionTimeoutMinutes',
              value: '45',
              type: 'NUMBER'
            }
          ]
        },
        'admin-1'
      );

      // Verify configuration was applied
      const sessionTimeout = await configService.getSystemParameter('pump-1', 'sessionTimeoutMinutes');
      expect(sessionTimeout?.parameter_value).toBe('45');
    });
  });

  describe('Error Handling and Recovery', () => {
    it('should handle database errors gracefully', async () => {
      // Mock database error
      const dbService = appService.getDatabaseService();
      jest.spyOn(dbService, 'executeQuery').mockRejectedValueOnce(new Error('Database error'));

      // Operations should handle the error gracefully
      const stockService = appService.getStockService();
      const result = await stockService.createShiftWithOpeningStock(
        'dispenser-1',
        'operator-1',
        ShiftType.MORNING,
        1000.0
      );

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('should handle network errors with retry logic', async () => {
      // Mock network failure
      (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

      const syncService = appService.getSyncService();
      
      // Should handle network error gracefully
      await expect(syncService.forceSyncAll()).resolves.not.toThrow();
    });
  });
});