import { BaseRepository } from './BaseRepository';
import { DiscrepancyAlert, ValidationResult } from '../types';

export class AlertRepository extends BaseRepository<DiscrepancyAlert> {
  private alerts: Map<string, DiscrepancyAlert> = new Map();

  constructor() {
    super('alerts');
  }

  protected mapRowToEntity(row: any): DiscrepancyAlert {
    return {
      id: row.id,
      shift_id: row.shift_id,
      type: row.type as 'CASH' | 'STOCK' | 'TIMING',
      severity: row.severity as 'LOW' | 'MEDIUM' | 'HIGH',
      message: row.message,
      threshold_exceeded: row.threshold_exceeded,
      created_at: new Date(row.created_at),
      resolved: this.parseBoolean(row.resolved),
      resolved_by: row.resolved_by,
      resolved_at: row.resolved_at ? new Date(row.resolved_at) : undefined,
      manager_notes: row.manager_notes
    };
  }

  protected mapEntityToRow(entity: DiscrepancyAlert): any {
    return {
      id: entity.id,
      shift_id: entity.shift_id,
      type: entity.type,
      severity: entity.severity,
      message: entity.message,
      threshold_exceeded: entity.threshold_exceeded,
      created_at: this.formatDate(entity.created_at),
      resolved: this.formatBoolean(entity.resolved),
      resolved_by: entity.resolved_by,
      resolved_at: this.formatDate(entity.resolved_at),
      manager_notes: entity.manager_notes
    };
  }

  protected getColumnNames(): string[] {
    return [
      'id', 'shift_id', 'type', 'severity', 'message', 'threshold_exceeded',
      'created_at', 'resolved', 'resolved_by', 'resolved_at', 'manager_notes'
    ];
  }

  async findById(id: string): Promise<DiscrepancyAlert | null> {
    return this.alerts.get(id) || null;
  }

  async findAll(): Promise<DiscrepancyAlert[]> {
    return Array.from(this.alerts.values());
  }

  async create(alert: DiscrepancyAlert): Promise<DiscrepancyAlert> {
    this.validateEntity(alert, this.validateAlert);
    
    const newAlert = {
      ...alert,
      id: alert.id || this.generateId(),
      created_at: new Date()
    };
    
    this.alerts.set(newAlert.id, newAlert);
    return newAlert;
  }

  async update(id: string, alertData: Partial<DiscrepancyAlert>): Promise<DiscrepancyAlert> {
    const existingAlert = this.alerts.get(id);
    if (!existingAlert) {
      throw new Error('Alert not found');
    }

    const updatedAlert = {
      ...existingAlert,
      ...alertData,
      id // Ensure ID cannot be changed
    };

    this.validateEntity(updatedAlert, this.validateAlert);
    this.alerts.set(id, updatedAlert);
    return updatedAlert;
  }

  async delete(id: string): Promise<boolean> {
    return this.alerts.delete(id);
  }

  /**
   * Find alerts by shift ID
   */
  async findByShiftId(shiftId: string): Promise<DiscrepancyAlert[]> {
    return Array.from(this.alerts.values()).filter(alert => alert.shift_id === shiftId);
  }

  /**
   * Find unresolved alerts
   */
  async findUnresolved(): Promise<DiscrepancyAlert[]> {
    return Array.from(this.alerts.values()).filter(alert => !alert.resolved);
  }

  /**
   * Find alerts by type and severity
   */
  async findByTypeAndSeverity(
    type?: 'CASH' | 'STOCK' | 'TIMING',
    severity?: 'LOW' | 'MEDIUM' | 'HIGH'
  ): Promise<DiscrepancyAlert[]> {
    return Array.from(this.alerts.values()).filter(alert => {
      const typeMatch = !type || alert.type === type;
      const severityMatch = !severity || alert.severity === severity;
      return typeMatch && severityMatch;
    });
  }

  /**
   * Mark alert as resolved
   */
  async resolveAlert(
    alertId: string, 
    resolvedBy: string, 
    managerNotes?: string
  ): Promise<DiscrepancyAlert> {
    const alert = this.alerts.get(alertId);
    if (!alert) {
      throw new Error('Alert not found');
    }

    const resolvedAlert = {
      ...alert,
      resolved: true,
      resolved_by: resolvedBy,
      resolved_at: new Date(),
      manager_notes: managerNotes
    };

    this.alerts.set(alertId, resolvedAlert);
    return resolvedAlert;
  }

  private validateAlert(alert: DiscrepancyAlert): ValidationResult {
    const errors: string[] = [];

    if (!alert.shift_id || alert.shift_id.trim().length === 0) {
      errors.push('Shift ID is required');
    }

    if (!['CASH', 'STOCK', 'TIMING'].includes(alert.type)) {
      errors.push('Alert type must be CASH, STOCK, or TIMING');
    }

    if (!['LOW', 'MEDIUM', 'HIGH'].includes(alert.severity)) {
      errors.push('Alert severity must be LOW, MEDIUM, or HIGH');
    }

    if (!alert.message || alert.message.trim().length === 0) {
      errors.push('Alert message is required');
    }

    if (!Number.isFinite(alert.threshold_exceeded) || alert.threshold_exceeded < 0) {
      errors.push('Threshold exceeded must be a valid non-negative number');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }
}