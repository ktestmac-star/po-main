import { 
  DiscrepancyAlert, 
  EscalationRule, 
  NotificationChannel, 
  ManagerAnalysis,
  Shift,
  UserRole 
} from '../types';
import { AlertRepository } from '../repositories/AlertRepository';
import { ShiftRepository } from '../repositories/ShiftRepository';
import { UserRepository } from '../repositories/UserRepository';

export interface AlertServiceConfig {
  escalationDelayMinutes: number;
  notificationChannels: NotificationChannel[];
  escalationRules: EscalationRule[];
}

export interface NotificationResult {
  success: boolean;
  channel: string;
  recipient: string;
  error?: string;
}

export class AlertService {
  private alertRepository: AlertRepository;
  private shiftRepository: ShiftRepository;
  private userRepository: UserRepository;
  private config: AlertServiceConfig;

  constructor(
    alertRepository?: AlertRepository,
    shiftRepository?: ShiftRepository,
    userRepository?: UserRepository,
    config?: AlertServiceConfig
  ) {
    this.alertRepository = alertRepository || new AlertRepository();
    this.shiftRepository = shiftRepository || new ShiftRepository();
    this.userRepository = userRepository || new UserRepository();
    this.config = config || {
      escalationDelayMinutes: 30,
      notificationChannels: [],
      escalationRules: []
    };
  }

  /**
   * Creates and processes a new alert
   */
  async createAlert(
    shiftId: string,
    type: 'CASH' | 'STOCK' | 'TIMING',
    severity: 'LOW' | 'MEDIUM' | 'HIGH',
    message: string,
    thresholdExceeded: number
  ): Promise<DiscrepancyAlert> {
    const alert: DiscrepancyAlert = {
      id: this.generateId(),
      shift_id: shiftId,
      type,
      severity,
      message,
      threshold_exceeded: thresholdExceeded,
      created_at: new Date(),
      resolved: false
    };

    const createdAlert = await this.alertRepository.create(alert);
    
    // Send immediate notifications
    await this.sendNotifications(createdAlert);
    
    // Schedule escalation if needed
    await this.scheduleEscalation(createdAlert);

    return createdAlert;
  }

  /**
   * Sends notifications for an alert
   */
  async sendNotifications(alert: DiscrepancyAlert): Promise<NotificationResult[]> {
    const results: NotificationResult[] = [];
    
    // Get shift information to determine recipients
    const shift = await this.shiftRepository.findById(alert.shift_id);
    if (!shift) {
      throw new Error('Shift not found for alert');
    }

    // Get managers for the petrol pump
    const managers = await this.getManagersForShift(shift);
    
    for (const channel of this.config.notificationChannels) {
      if (!channel.enabled) continue;

      for (const manager of managers) {
        try {
          await this.deliverNotification(channel, manager.id, alert);
          results.push({
            success: true,
            channel: channel.type,
            recipient: manager.username
          });
        } catch (error) {
          results.push({
            success: false,
            channel: channel.type,
            recipient: manager.username,
            error: error instanceof Error ? error.message : 'Unknown error'
          });
        }
      }
    }

    return results;
  }

  /**
   * Generates comprehensive manager analysis for an alert
   */
  async generateManagerAnalysis(alertId: string): Promise<ManagerAnalysis> {
    const alert = await this.alertRepository.findById(alertId);
    if (!alert) {
      throw new Error('Alert not found');
    }

    const shift = await this.shiftRepository.findById(alert.shift_id);
    if (!shift) {
      throw new Error('Shift not found for alert');
    }

    // Calculate variance amounts and percentages
    const varianceAmount = this.calculateVarianceAmount(alert, shift);
    const variancePercentage = alert.threshold_exceeded;

    // Get historical data for comparison
    const historicalData = await this.getHistoricalDiscrepancyData(
      shift.dispenser_id,
      alert.type
    );

    // Generate recommended actions based on alert type and severity
    const recommendedActions = this.generateRecommendedActions(alert, historicalData);

    // Assess risk level
    const riskAssessment = this.assessRisk(alert, historicalData);

    return {
      alert_id: alertId,
      variance_amount: varianceAmount,
      variance_percentage: variancePercentage,
      historical_comparison: {
        average_discrepancy: historicalData.averageDiscrepancy,
        frequency_last_30_days: historicalData.frequencyLast30Days,
        trend: historicalData.trend
      },
      recommended_actions: recommendedActions,
      risk_assessment: riskAssessment
    };
  }

  /**
   * Resolves an alert with manager review
   */
  async resolveAlertWithManager(
    alertId: string,
    managerId: string,
    managerNotes?: string
  ): Promise<DiscrepancyAlert> {
    // Verify manager has permission
    const manager = await this.userRepository.findById(managerId);
    if (!manager || (manager.role !== UserRole.MANAGER && manager.role !== UserRole.OWNER)) {
      throw new Error('Only managers and owners can resolve alerts');
    }

    return await this.alertRepository.resolveAlert(alertId, managerId, managerNotes);
  }

  /**
   * Gets all unresolved alerts for a manager's petrol pump
   */
  async getUnresolvedAlertsForManager(managerId: string): Promise<DiscrepancyAlert[]> {
    const manager = await this.userRepository.findById(managerId);
    if (!manager) {
      throw new Error('Manager not found');
    }

    const allUnresolved = await this.alertRepository.findUnresolved();
    
    // Filter alerts for shifts belonging to manager's petrol pump
    const managerAlerts: DiscrepancyAlert[] = [];
    
    for (const alert of allUnresolved) {
      const shift = await this.shiftRepository.findById(alert.shift_id);
      if (shift) {
        // Check if shift belongs to manager's petrol pump
        const shiftManagers = await this.getManagersForShift(shift);
        if (shiftManagers.some(m => m.id === managerId)) {
          managerAlerts.push(alert);
        }
      }
    }

    return managerAlerts;
  }

  /**
   * Schedules escalation for unresolved alerts
   */
  private async scheduleEscalation(alert: DiscrepancyAlert): Promise<void> {
    const escalationRule = this.config.escalationRules.find(
      rule => rule.alert_type === alert.type && 
              rule.severity === alert.severity && 
              rule.enabled
    );

    if (!escalationRule) {
      return; // No escalation rule defined
    }

    // In a real implementation, this would schedule a background job
    // For now, we'll simulate the escalation logic
    setTimeout(async () => {
      const currentAlert = await this.alertRepository.findById(alert.id);
      if (currentAlert && !currentAlert.resolved) {
        await this.escalateAlert(currentAlert, escalationRule);
      }
    }, escalationRule.escalation_delay_minutes * 60 * 1000);
  }

  /**
   * Escalates an unresolved alert
   */
  private async escalateAlert(
    alert: DiscrepancyAlert, 
    escalationRule: EscalationRule
  ): Promise<void> {
    // Send notifications to escalation recipients
    for (const recipientId of escalationRule.escalation_recipients) {
      const recipient = await this.userRepository.findById(recipientId);
      if (recipient) {
        for (const channel of this.config.notificationChannels) {
          if (channel.enabled) {
            try {
              await this.deliverNotification(channel, recipientId, alert, true);
            } catch (error) {
              console.error(`Failed to escalate alert ${alert.id} to ${recipientId}:`, error);
            }
          }
        }
      }
    }
  }

  /**
   * Delivers a notification through the specified channel
   */
  private async deliverNotification(
    channel: NotificationChannel,
    recipientId: string,
    alert: DiscrepancyAlert,
    isEscalation: boolean = false
  ): Promise<void> {
    const recipient = await this.userRepository.findById(recipientId);
    if (!recipient) {
      throw new Error('Recipient not found');
    }

    const escalationPrefix = isEscalation ? '[ESCALATED] ' : '';
    const notificationMessage = `${escalationPrefix}Alert: ${alert.message}`;

    switch (channel.type) {
      case 'PUSH':
        await this.sendPushNotification(recipient.id, notificationMessage);
        break;
      case 'EMAIL':
        await this.sendEmailNotification(recipient.username, notificationMessage);
        break;
      case 'SMS':
        await this.sendSMSNotification(recipient.mobile_number, notificationMessage);
        break;
      default:
        throw new Error(`Unsupported notification channel: ${channel.type}`);
    }
  }

  /**
   * Gets managers for a given shift
   */
  private async getManagersForShift(shift: Shift) {
    const allUsers = await this.userRepository.findAll();
    return allUsers.filter(user => 
      (user.role === UserRole.MANAGER || user.role === UserRole.OWNER) &&
      user.petrol_pump_id === shift.dispenser_id && // Simplified - in real app would need dispenser->pump mapping
      user.is_active
    );
  }

  /**
   * Calculates variance amount based on alert type
   */
  private calculateVarianceAmount(alert: DiscrepancyAlert, shift: Shift): number {
    switch (alert.type) {
      case 'CASH':
        return shift.expected_cash && shift.actual_cash 
          ? Math.abs(shift.expected_cash - shift.actual_cash)
          : 0;
      case 'STOCK':
        return shift.fuel_sold || 0; // Simplified calculation
      case 'TIMING':
        return 0; // Timing alerts don't have amount variance
      default:
        return 0;
    }
  }

  /**
   * Gets historical discrepancy data for analysis
   */
  private async getHistoricalDiscrepancyData(
    dispenserId: string,
    alertType: 'CASH' | 'STOCK' | 'TIMING'
  ) {
    // In a real implementation, this would query historical data
    // For now, return mock data
    return {
      averageDiscrepancy: 150.0,
      frequencyLast30Days: 3,
      trend: 'STABLE' as const
    };
  }

  /**
   * Generates recommended actions based on alert analysis
   */
  private generateRecommendedActions(
    alert: DiscrepancyAlert,
    historicalData: any
  ): string[] {
    const actions: string[] = [];

    switch (alert.type) {
      case 'CASH':
        actions.push('Verify cash counting procedures with operator');
        actions.push('Check for unreported cash usage or expenses');
        if (alert.severity === 'HIGH') {
          actions.push('Conduct immediate cash audit');
          actions.push('Review security camera footage');
        }
        break;
      case 'STOCK':
        actions.push('Verify meter readings accuracy');
        actions.push('Check for fuel leakage or theft');
        actions.push('Calibrate dispenser if necessary');
        break;
      case 'TIMING':
        actions.push('Contact operator to confirm shift completion');
        actions.push('Review shift scheduling procedures');
        break;
    }

    if (historicalData.frequencyLast30Days > 5) {
      actions.push('Consider additional training for operators');
      actions.push('Review and update operational procedures');
    }

    return actions;
  }

  /**
   * Assesses risk level based on alert and historical data
   */
  private assessRisk(
    alert: DiscrepancyAlert,
    historicalData: any
  ): 'LOW' | 'MEDIUM' | 'HIGH' {
    if (alert.severity === 'HIGH' || historicalData.frequencyLast30Days > 10) {
      return 'HIGH';
    }
    if (alert.severity === 'MEDIUM' || historicalData.frequencyLast30Days > 5) {
      return 'MEDIUM';
    }
    return 'LOW';
  }

  // Mock notification delivery methods (in real implementation, these would integrate with actual services)
  private async sendPushNotification(userId: string, message: string): Promise<void> {
    console.log(`Push notification to ${userId}: ${message}`);
  }

  private async sendEmailNotification(email: string, message: string): Promise<void> {
    console.log(`Email to ${email}: ${message}`);
  }

  private async sendSMSNotification(phoneNumber: string, message: string): Promise<void> {
    console.log(`SMS to ${phoneNumber}: ${message}`);
  }

  /**
   * Gets all unresolved alerts (for dashboard display)
   */
  async getUnresolvedAlerts(): Promise<DiscrepancyAlert[]> {
    return await this.alertRepository.findUnresolved();
  }

  /**
   * Gets alert by ID
   */
  async getAlertById(alertId: string): Promise<DiscrepancyAlert | null> {
    return await this.alertRepository.findById(alertId);
  }

  /**
   * Gets alerts by shift ID
   */
  async getAlertsByShiftId(shiftId: string): Promise<DiscrepancyAlert[]> {
    const allAlerts = await this.alertRepository.findAll();
    return allAlerts.filter(alert => alert.shift_id === shiftId);
  }

  /**
   * Resolves an alert with manager notes (simplified version)
   */
  async resolveAlert(alertId: string, managerNotes: string): Promise<void> {
    await this.alertRepository.resolveAlert(alertId, 'manager', managerNotes);
  }

  private generateId(): string {
    return `alert_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  }
}