import { BaseRepository } from './BaseRepository';
import { AuditLog } from '@/models/AuditLog';
import { AuditLog as IAuditLog } from '@/types';

export class AuditLogRepository extends BaseRepository<AuditLog> {
  constructor() {
    super('audit_logs');
  }

  protected mapRowToEntity(row: any): AuditLog {
    return new AuditLog({
      id: row.id,
      user_id: row.user_id,
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      old_values: row.old_values ? JSON.parse(row.old_values) : undefined,
      new_values: row.new_values ? JSON.parse(row.new_values) : undefined,
      timestamp: new Date(row.timestamp),
      ip_address: row.ip_address
    });
  }

  protected mapEntityToRow(entity: AuditLog): any {
    return {
      id: entity.id,
      user_id: entity.user_id,
      action: entity.action,
      entity_type: entity.entity_type,
      entity_id: entity.entity_id,
      old_values: entity.old_values ? JSON.stringify(entity.old_values) : null,
      new_values: entity.new_values ? JSON.stringify(entity.new_values) : null,
      timestamp: this.formatDate(entity.timestamp),
      ip_address: entity.ip_address
    };
  }

  protected getColumnNames(): string[] {
    return [
      'id', 'user_id', 'action', 'entity_type', 'entity_id',
      'old_values', 'new_values', 'timestamp', 'ip_address'
    ];
  }

  async findById(id: string): Promise<AuditLog | null> {
    return this.executeSelectSingleQuery(
      'SELECT * FROM audit_logs WHERE id = ?',
      [id]
    );
  }

  async findAll(): Promise<AuditLog[]> {
    return this.executeSelectQuery(
      'SELECT * FROM audit_logs ORDER BY timestamp DESC'
    );
  }

  async findByUserId(userId: string): Promise<AuditLog[]> {
    return this.executeSelectQuery(
      'SELECT * FROM audit_logs WHERE user_id = ? ORDER BY timestamp DESC',
      [userId]
    );
  }

  async findByEntityType(entityType: string): Promise<AuditLog[]> {
    return this.executeSelectQuery(
      'SELECT * FROM audit_logs WHERE entity_type = ? ORDER BY timestamp DESC',
      [entityType]
    );
  }

  async findByEntityId(entityId: string): Promise<AuditLog[]> {
    return this.executeSelectQuery(
      'SELECT * FROM audit_logs WHERE entity_id = ? ORDER BY timestamp DESC',
      [entityId]
    );
  }

  async findByAction(action: string): Promise<AuditLog[]> {
    return this.executeSelectQuery(
      'SELECT * FROM audit_logs WHERE action = ? ORDER BY timestamp DESC',
      [action]
    );
  }

  async findByDateRange(startDate: Date, endDate: Date): Promise<AuditLog[]> {
    return this.executeSelectQuery(
      'SELECT * FROM audit_logs WHERE timestamp >= ? AND timestamp <= ? ORDER BY timestamp DESC',
      [this.formatDate(startDate), this.formatDate(endDate)]
    );
  }

  async findByUserAndDateRange(userId: string, startDate: Date, endDate: Date): Promise<AuditLog[]> {
    return this.executeSelectQuery(
      'SELECT * FROM audit_logs WHERE user_id = ? AND timestamp >= ? AND timestamp <= ? ORDER BY timestamp DESC',
      [userId, this.formatDate(startDate), this.formatDate(endDate)]
    );
  }

  async findByEntityAndAction(entityType: string, action: string): Promise<AuditLog[]> {
    return this.executeSelectQuery(
      'SELECT * FROM audit_logs WHERE entity_type = ? AND action = ? ORDER BY timestamp DESC',
      [entityType, action]
    );
  }

  async create(auditLogData: IAuditLog): Promise<AuditLog> {
    // Validate the audit log data
    this.validateEntity(auditLogData, AuditLog.validate);

    // Generate ID if not provided
    const id = auditLogData.id || this.generateId();
    
    const auditLogWithDefaults: IAuditLog = {
      ...auditLogData,
      id,
      timestamp: auditLogData.timestamp || new Date()
    };

    const auditLog = new AuditLog(auditLogWithDefaults);
    await this.executeInsertQuery(auditLog);
    
    return auditLog;
  }

  async update(id: string, auditLogData: Partial<IAuditLog>): Promise<AuditLog> {
    const existingAuditLog = await this.findById(id);
    if (!existingAuditLog) {
      throw new Error(`Audit log with ID ${id} not found`);
    }

    // Audit logs should generally be immutable, but allow limited updates
    const updatedData: IAuditLog = {
      ...existingAuditLog,
      ...auditLogData,
      id, // Ensure ID doesn't change
      timestamp: existingAuditLog.timestamp // Preserve original timestamp
    };

    // Validate the updated data
    this.validateEntity(updatedData, AuditLog.validate);

    const updatedAuditLog = new AuditLog(updatedData);
    await this.executeUpdateQuery(id, updatedAuditLog);
    
    return updatedAuditLog;
  }

  async delete(id: string): Promise<boolean> {
    // Generally, audit logs should not be deleted for compliance reasons
    // This method is implemented for completeness but should be used with caution
    return this.executeDeleteQuery(id);
  }

  async logAction(
    userId: string,
    action: string,
    entityType: string,
    entityId: string,
    oldValues?: Record<string, any>,
    newValues?: Record<string, any>,
    ipAddress?: string
  ): Promise<AuditLog> {
    const auditLog = AuditLog.create(
      userId,
      action,
      entityType,
      entityId,
      oldValues,
      newValues,
      ipAddress
    );

    return this.create(auditLog);
  }

  async getActivitySummary(startDate: Date, endDate: Date): Promise<{
    totalActions: number;
    actionsByType: Record<string, number>;
    actionsByUser: Record<string, number>;
    actionsByEntity: Record<string, number>;
  }> {
    const logs = await this.findByDateRange(startDate, endDate);
    
    const summary = {
      totalActions: logs.length,
      actionsByType: {} as Record<string, number>,
      actionsByUser: {} as Record<string, number>,
      actionsByEntity: {} as Record<string, number>
    };

    logs.forEach(log => {
      // Count by action type
      summary.actionsByType[log.action] = (summary.actionsByType[log.action] || 0) + 1;
      
      // Count by user
      summary.actionsByUser[log.user_id] = (summary.actionsByUser[log.user_id] || 0) + 1;
      
      // Count by entity type
      summary.actionsByEntity[log.entity_type] = (summary.actionsByEntity[log.entity_type] || 0) + 1;
    });

    return summary;
  }

  async findRecentActivity(limit: number = 50): Promise<AuditLog[]> {
    return this.executeSelectQuery(
      'SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT ?',
      [limit]
    );
  }

  async findSuspiciousActivity(timeWindow: number = 3600000): Promise<AuditLog[]> {
    // Find activities that might be suspicious (multiple actions by same user in short time)
    const recentTime = new Date(Date.now() - timeWindow);
    
    return this.executeSelectQuery(
      `SELECT * FROM audit_logs 
       WHERE timestamp >= ? 
       AND user_id IN (
         SELECT user_id FROM audit_logs 
         WHERE timestamp >= ? 
         GROUP BY user_id 
         HAVING COUNT(*) > 10
       )
       ORDER BY timestamp DESC`,
      [this.formatDate(recentTime), this.formatDate(recentTime)]
    );
  }
}