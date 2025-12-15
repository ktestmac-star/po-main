import SQLite, { SQLiteDatabase, ResultSet } from 'react-native-sqlite-storage';
import { 
  User, PetrolPump, Dispenser, Shift, AuditLog,
  UserRole, FuelType, ShiftType, ShiftStatus 
} from '@/types';

// Enable promise-based API and debugging
SQLite.enablePromise(true);
SQLite.DEBUG(false);

export interface DatabaseConnection {
  db: SQLiteDatabase;
  isConnected: boolean;
}

export interface MigrationScript {
  version: number;
  name: string;
  sql: string[];
}

export class DatabaseService {
  private static instance: DatabaseService;
  private connection: DatabaseConnection | null = null;
  private readonly dbName = 'petrol_pump_reconciliation.db';
  private readonly dbVersion = '1.0';
  private readonly dbDisplayName = 'Petrol Pump Reconciliation Database';
  private readonly dbSize = 200000;

  private constructor() {}

  public static getInstance(): DatabaseService {
    if (!DatabaseService.instance) {
      DatabaseService.instance = new DatabaseService();
    }
    return DatabaseService.instance;
  }

  /**
   * Initialize database connection and run migrations
   */
  public async initialize(): Promise<void> {
    try {
      if (this.connection?.isConnected) {
        return;
      }

      const db = await SQLite.openDatabase({
        name: this.dbName,
        version: this.dbVersion,
        displayName: this.dbDisplayName,
        size: this.dbSize,
        location: 'default',
      });

      this.connection = {
        db,
        isConnected: true
      };

      // Run database migrations
      await this.runMigrations();

      console.log('Database initialized successfully');
    } catch (error) {
      console.error('Database initialization failed:', error);
      throw new Error(`Failed to initialize database: ${error}`);
    }
  }

  /**
   * Get database connection
   */
  public getConnection(): SQLiteDatabase {
    if (!this.connection?.isConnected) {
      throw new Error('Database not initialized. Call initialize() first.');
    }
    return this.connection.db;
  }

  /**
   * Check if database is connected
   */
  public isConnected(): boolean {
    return this.connection?.isConnected || false;
  }

  /**
   * Close database connection
   */
  public async close(): Promise<void> {
    if (this.connection?.isConnected) {
      await this.connection.db.close();
      this.connection.isConnected = false;
      console.log('Database connection closed');
    }
  }

  /**
   * Execute SQL query with parameters
   */
  public async executeQuery(
    sql: string, 
    params: any[] = []
  ): Promise<ResultSet> {
    const db = this.getConnection();
    try {
      const [result] = await db.executeSql(sql, params);
      return result;
    } catch (error) {
      console.error('Query execution failed:', { sql, params, error });
      throw error;
    }
  }

  /**
   * Execute multiple SQL statements in a transaction
   */
  public async executeTransaction(queries: Array<{ sql: string; params?: any[] }>): Promise<void> {
    const db = this.getConnection();
    
    return new Promise((resolve, reject) => {
      db.transaction(
        (tx: any) => {
          queries.forEach(({ sql, params = [] }) => {
            tx.executeSql(sql, params);
          });
        },
        (error: any) => {
          console.error('Transaction failed:', error);
          reject(error);
        },
        () => {
          resolve();
        }
      );
    });
  }

  /**
   * Run database migrations
   */
  private async runMigrations(): Promise<void> {
    const migrations = this.getMigrationScripts();
    const db = this.getConnection();

    // Create migrations table if it doesn't exist
    await this.executeQuery(`
      CREATE TABLE IF NOT EXISTS migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Get executed migrations
    const result = await this.executeQuery('SELECT version FROM migrations ORDER BY version');
    const executedVersions = new Set(
      result.rows.raw().map((row: any) => row.version)
    );

    // Execute pending migrations
    for (const migration of migrations) {
      if (!executedVersions.has(migration.version)) {
        console.log(`Running migration ${migration.version}: ${migration.name}`);
        
        try {
          // Execute migration SQL statements in transaction
          await this.executeTransaction(
            migration.sql.map(sql => ({ sql }))
          );

          // Record migration as executed
          await this.executeQuery(
            'INSERT INTO migrations (version, name) VALUES (?, ?)',
            [migration.version, migration.name]
          );

          console.log(`Migration ${migration.version} completed successfully`);
        } catch (error) {
          console.error(`Migration ${migration.version} failed:`, error);
          throw error;
        }
      }
    }
  }

  /**
   * Get all migration scripts ordered by version
   */
  private getMigrationScripts(): MigrationScript[] {
    return [
      {
        version: 1,
        name: 'Initial schema creation',
        sql: [
          // Users table
          `CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT UNIQUE NOT NULL,
            mobile_number TEXT NOT NULL,
            role TEXT NOT NULL CHECK (role IN ('OWNER', 'MANAGER', 'OPERATOR')),
            petrol_pump_id TEXT NOT NULL,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            is_active BOOLEAN NOT NULL DEFAULT 1
          )`,

          // Petrol pumps table
          `CREATE TABLE IF NOT EXISTS petrol_pumps (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            location TEXT NOT NULL,
            owner_id TEXT NOT NULL,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            FOREIGN KEY (owner_id) REFERENCES users(id)
          )`,

          // Dispensers table
          `CREATE TABLE IF NOT EXISTS dispensers (
            id TEXT PRIMARY KEY,
            dispenser_code TEXT NOT NULL,
            fuel_type TEXT NOT NULL CHECK (fuel_type IN ('PETROL', 'DIESEL', 'CNG')),
            petrol_pump_id TEXT NOT NULL,
            current_price REAL NOT NULL,
            is_active BOOLEAN NOT NULL DEFAULT 1,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            FOREIGN KEY (petrol_pump_id) REFERENCES petrol_pumps(id),
            UNIQUE(dispenser_code, petrol_pump_id)
          )`,

          // Shifts table
          `CREATE TABLE IF NOT EXISTS shifts (
            id TEXT PRIMARY KEY,
            dispenser_id TEXT NOT NULL,
            operator_id TEXT NOT NULL,
            shift_type TEXT NOT NULL CHECK (shift_type IN ('MORNING', 'EVENING', 'NIGHT')),
            start_time DATETIME NOT NULL,
            end_time DATETIME,
            opening_reading REAL NOT NULL,
            closing_reading REAL,
            fuel_sold REAL,
            expected_cash REAL,
            actual_cash REAL,
            digital_payments REAL,
            cash_used REAL,
            cash_usage_reason TEXT,
            status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'COMPLETED', 'FLAGGED')),
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            FOREIGN KEY (dispenser_id) REFERENCES dispensers(id),
            FOREIGN KEY (operator_id) REFERENCES users(id)
          )`,

          // Audit logs table
          `CREATE TABLE IF NOT EXISTS audit_logs (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            action TEXT NOT NULL,
            entity_type TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            old_values TEXT,
            new_values TEXT,
            timestamp DATETIME NOT NULL,
            ip_address TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id)
          )`,

          // Indexes for performance
          'CREATE INDEX IF NOT EXISTS idx_users_username ON users(username)',
          'CREATE INDEX IF NOT EXISTS idx_users_pump_id ON users(petrol_pump_id)',
          'CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)',
          'CREATE INDEX IF NOT EXISTS idx_dispensers_pump_id ON dispensers(petrol_pump_id)',
          'CREATE INDEX IF NOT EXISTS idx_dispensers_code ON dispensers(dispenser_code)',
          'CREATE INDEX IF NOT EXISTS idx_shifts_dispenser_id ON shifts(dispenser_id)',
          'CREATE INDEX IF NOT EXISTS idx_shifts_operator_id ON shifts(operator_id)',
          'CREATE INDEX IF NOT EXISTS idx_shifts_status ON shifts(status)',
          'CREATE INDEX IF NOT EXISTS idx_shifts_start_time ON shifts(start_time)',
          'CREATE INDEX IF NOT EXISTS idx_audit_logs_user_id ON audit_logs(user_id)',
          'CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id)',
          'CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp)'
        ]
      }
    ];
  }

  /**
   * Get database schema information
   */
  public async getSchemaInfo(): Promise<any> {
    const tables = await this.executeQuery(`
      SELECT name FROM sqlite_master 
      WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != 'migrations'
      ORDER BY name
    `);

    const schema: any = {};
    
    for (const table of tables.rows.raw()) {
      const columns = await this.executeQuery(`PRAGMA table_info(${table.name})`);
      schema[table.name] = columns.rows.raw();
    }

    return schema;
  }

  /**
   * Clear all data (for testing purposes)
   */
  public async clearAllData(): Promise<void> {
    const tables = ['audit_logs', 'shifts', 'dispensers', 'petrol_pumps', 'users'];
    
    await this.executeTransaction(
      tables.map(table => ({ sql: `DELETE FROM ${table}` }))
    );
  }

  /**
   * Get database statistics
   */
  public async getDatabaseStats(): Promise<any> {
    const stats: any = {};
    const tables = ['users', 'petrol_pumps', 'dispensers', 'shifts', 'audit_logs'];

    for (const table of tables) {
      const result = await this.executeQuery(`SELECT COUNT(*) as count FROM ${table}`);
      stats[table] = result.rows.item(0).count;
    }

    return stats;
  }

  /**
   * Perform database health check
   */
  public async healthCheck(): Promise<boolean> {
    try {
      // Simple query to check if database is responsive
      await this.executeQuery('SELECT 1');
      return true;
    } catch (error) {
      console.error('Database health check failed:', error);
      return false;
    }
  }

  /**
   * Get database size in bytes
   */
  public async getDatabaseSize(): Promise<number> {
    try {
      const result = await this.executeQuery('PRAGMA page_count');
      const pageCount = result.rows.item(0).page_count;
      
      const pageSizeResult = await this.executeQuery('PRAGMA page_size');
      const pageSize = pageSizeResult.rows.item(0).page_size;
      
      return pageCount * pageSize;
    } catch (error) {
      console.error('Failed to get database size:', error);
      return 0;
    }
  }

  /**
   * Optimize database performance
   */
  public async optimize(): Promise<void> {
    try {
      // Analyze tables for query optimization
      await this.executeQuery('ANALYZE');
      
      // Vacuum database to reclaim space and defragment
      await this.executeQuery('VACUUM');
      
      // Reindex all indexes
      await this.executeQuery('REINDEX');
      
      console.log('Database optimization completed');
    } catch (error) {
      console.error('Database optimization failed:', error);
      throw error;
    }
  }

  /**
   * Enable WAL mode for better concurrency
   */
  public async enableWALMode(): Promise<void> {
    try {
      await this.executeQuery('PRAGMA journal_mode=WAL');
      console.log('WAL mode enabled');
    } catch (error) {
      console.error('Failed to enable WAL mode:', error);
      throw error;
    }
  }

  /**
   * Set cache size for better performance
   */
  public async setCacheSize(pages: number): Promise<void> {
    try {
      await this.executeQuery(`PRAGMA cache_size=${pages}`);
      console.log(`Cache size set to ${pages} pages`);
    } catch (error) {
      console.error('Failed to set cache size:', error);
      throw error;
    }
  }
}