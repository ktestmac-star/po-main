declare module 'react-native-sqlite-storage' {
  export interface SQLiteDatabase {
    executeSql(sql: string, params?: any[]): Promise<[ResultSet]>;
    transaction(
      fn: (tx: Transaction) => void,
      errorCallback?: (error: any) => void,
      successCallback?: () => void
    ): void;
    close(): Promise<void>;
  }

  export interface ResultSet {
    rows: {
      length: number;
      item(index: number): any;
      raw(): any[];
    };
    rowsAffected: number;
    insertId?: number;
  }

  export interface Transaction {
    executeSql(sql: string, params?: any[]): void;
  }

  export interface DatabaseParams {
    name: string;
    version?: string;
    displayName?: string;
    size?: number;
    location?: string;
  }

  export function openDatabase(params: DatabaseParams): Promise<SQLiteDatabase>;
  export function enablePromise(enable: boolean): void;
  export function DEBUG(enable: boolean): void;

  const SQLite: {
    openDatabase: typeof openDatabase;
    enablePromise: typeof enablePromise;
    DEBUG: typeof DEBUG;
    SQLiteDatabase: SQLiteDatabase;
    ResultSet: ResultSet;
  };

  export default SQLite;
}