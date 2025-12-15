import { ValidationResult } from '@/types';
import { DatabaseService } from '@/services/DatabaseService';
import { DataSynchronizationService } from '@/services/DataSynchronizationService';

export abstract class BaseRepository<T> {
  protected tableName: string;
  protected dbService: DatabaseService;
  protected syncService: DataSynchronizationService;

  constructor(tableName: string) {
    this.tableName = tableName;
    this.dbService = DatabaseService.getInstance();
    this.syncService = DataSynchronizationService.getInstance();
  }

  abstract findById(id: string): Promise<T | null>;
  abstract findAll(): Promise<T[]>;
  abstract create(entity: T): Promise<T>;
  abstract update(id: string, entity: Partial<T>): Promise<T>;
  abstract delete(id: string): Promise<boolean>;

  protected generateId(): string {
    return `${this.tableName}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  protected validateEntity(entity: any, validator: (data: any) => ValidationResult): void {
    const validation = validator(entity);
    if (!validation.isValid) {
      throw new Error(`Validation failed: ${validation.errors.join(', ')}`);
    }
  }

  /**
   * Convert database row to entity object
   */
  protected abstract mapRowToEntity(row: any): T;

  /**
   * Convert entity object to database row
   */
  protected abstract mapEntityToRow(entity: T): any;

  /**
   * Get column names for the table
   */
  protected abstract getColumnNames(): string[];

  /**
   * Execute a SELECT query and map results to entities
   */
  protected async executeSelectQuery(sql: string, params: any[] = []): Promise<T[]> {
    const result = await this.dbService.executeQuery(sql, params);
    const entities: T[] = [];
    
    for (let i = 0; i < result.rows.length; i++) {
      const row = result.rows.item(i);
      entities.push(this.mapRowToEntity(row));
    }
    
    return entities;
  }

  /**
   * Execute a SELECT query and return single entity
   */
  protected async executeSelectSingleQuery(sql: string, params: any[] = []): Promise<T | null> {
    const entities = await this.executeSelectQuery(sql, params);
    return entities.length > 0 ? entities[0] : null;
  }

  /**
   * Execute INSERT query and queue for synchronization
   */
  protected async executeInsertQuery(entity: T): Promise<T> {
    const row = this.mapEntityToRow(entity);
    const columns = this.getColumnNames();
    const placeholders = columns.map(() => '?').join(', ');
    const values = columns.map(col => row[col]);

    const sql = `INSERT INTO ${this.tableName} (${columns.join(', ')}) VALUES (${placeholders})`;
    
    await this.dbService.executeQuery(sql, values);
    
    // Queue for synchronization
    await this.syncService.queueOperation('CREATE', this.tableName as any, row.id, row);
    
    return entity;
  }

  /**
   * Execute UPDATE query and queue for synchronization
   */
  protected async executeUpdateQuery(id: string, updates: Partial<T>): Promise<void> {
    const row = this.mapEntityToRow(updates as T);
    const columns = Object.keys(row).filter(col => col !== 'id');
    const setClause = columns.map(col => `${col} = ?`).join(', ');
    const values = columns.map(col => row[col]);
    values.push(id);

    const sql = `UPDATE ${this.tableName} SET ${setClause} WHERE id = ?`;
    
    await this.dbService.executeQuery(sql, values);
    
    // Queue for synchronization
    await this.syncService.queueOperation('UPDATE', this.tableName as any, id, row);
  }

  /**
   * Execute DELETE query and queue for synchronization
   */
  protected async executeDeleteQuery(id: string): Promise<boolean> {
    const sql = `DELETE FROM ${this.tableName} WHERE id = ?`;
    const result = await this.dbService.executeQuery(sql, [id]);
    
    const deleted = result.rowsAffected > 0;
    
    if (deleted) {
      // Queue for synchronization
      await this.syncService.queueOperation('DELETE', this.tableName as any, id);
    }
    
    return deleted;
  }

  /**
   * Convert date strings from database to Date objects
   */
  protected parseDate(dateString: string | null): Date | undefined {
    return dateString ? new Date(dateString) : undefined;
  }

  /**
   * Convert Date objects to ISO strings for database storage
   */
  protected formatDate(date: Date | undefined): string | null {
    return date ? date.toISOString() : null;
  }

  /**
   * Convert boolean values for SQLite storage
   */
  protected formatBoolean(value: boolean): number {
    return value ? 1 : 0;
  }

  /**
   * Convert SQLite integer to boolean
   */
  protected parseBoolean(value: number): boolean {
    return value === 1;
  }
}