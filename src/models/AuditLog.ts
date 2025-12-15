import { AuditLog as IAuditLog, ValidationResult } from '@/types';

export class AuditLog implements IAuditLog {
  id: string;
  user_id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  old_values?: Record<string, any>;
  new_values?: Record<string, any>;
  timestamp: Date;
  ip_address?: string;

  constructor(data: IAuditLog) {
    this.id = data.id;
    this.user_id = data.user_id;
    this.action = data.action;
    this.entity_type = data.entity_type;
    this.entity_id = data.entity_id;
    this.old_values = data.old_values;
    this.new_values = data.new_values;
    this.timestamp = data.timestamp;
    this.ip_address = data.ip_address;
  }

  static validate(data: Partial<IAuditLog>): ValidationResult {
    const errors: string[] = [];

    if (!data.user_id || data.user_id.trim().length === 0) {
      errors.push('User ID is required');
    }

    if (!data.action || data.action.trim().length === 0) {
      errors.push('Action is required');
    }

    if (!data.entity_type || data.entity_type.trim().length === 0) {
      errors.push('Entity type is required');
    }

    if (!data.entity_id || data.entity_id.trim().length === 0) {
      errors.push('Entity ID is required');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  static create(
    userId: string,
    action: string,
    entityType: string,
    entityId: string,
    oldValues?: Record<string, any>,
    newValues?: Record<string, any>,
    ipAddress?: string
  ): AuditLog {
    return new AuditLog({
      id: `audit_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      user_id: userId,
      action,
      entity_type: entityType,
      entity_id: entityId,
      old_values: oldValues,
      new_values: newValues,
      timestamp: new Date(),
      ip_address: ipAddress
    });
  }
}