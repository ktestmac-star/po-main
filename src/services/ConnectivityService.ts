import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { EventEmitter } from 'events';

export interface ConnectivityStatus {
  isConnected: boolean;
  connectionType: string;
  isInternetReachable: boolean;
  strength?: number;
  lastConnectedAt?: Date;
  lastDisconnectedAt?: Date;
}

export interface ConnectivityListener {
  onConnected: () => void;
  onDisconnected: () => void;
  onConnectionChanged: (status: ConnectivityStatus) => void;
}

export class ConnectivityService extends EventEmitter {
  private static instance: ConnectivityService;
  private currentStatus: ConnectivityStatus;
  private listeners: Set<ConnectivityListener> = new Set();
  private unsubscribeNetInfo?: () => void;
  private connectivityCheckInterval?: NodeJS.Timeout;
  private readonly checkIntervalMs = 30000; // 30 seconds

  private constructor() {
    super();
    this.currentStatus = {
      isConnected: false,
      connectionType: 'unknown',
      isInternetReachable: false
    };
  }

  public static getInstance(): ConnectivityService {
    if (!ConnectivityService.instance) {
      ConnectivityService.instance = new ConnectivityService();
    }
    return ConnectivityService.instance;
  }

  /**
   * Initialize connectivity monitoring
   */
  public async initialize(): Promise<void> {
    // Get initial connectivity state
    const initialState = await NetInfo.fetch();
    this.updateConnectivityStatus(initialState);

    // Subscribe to connectivity changes
    this.unsubscribeNetInfo = NetInfo.addEventListener((state: NetInfoState) => {
      this.updateConnectivityStatus(state);
    });

    // Start periodic connectivity checks
    this.startPeriodicConnectivityCheck();

    console.log('ConnectivityService initialized');
  }

  /**
   * Clean up connectivity monitoring
   */
  public cleanup(): void {
    if (this.unsubscribeNetInfo) {
      this.unsubscribeNetInfo();
      this.unsubscribeNetInfo = undefined;
    }

    if (this.connectivityCheckInterval) {
      clearInterval(this.connectivityCheckInterval);
      this.connectivityCheckInterval = undefined;
    }

    this.listeners.clear();
    this.removeAllListeners();
  }

  /**
   * Get current connectivity status
   */
  public getStatus(): ConnectivityStatus {
    return { ...this.currentStatus };
  }

  /**
   * Check if device is currently connected
   */
  public isConnected(): boolean {
    return this.currentStatus.isConnected && this.currentStatus.isInternetReachable;
  }

  /**
   * Add connectivity listener
   */
  public addListener(listener: ConnectivityListener): void {
    this.listeners.add(listener);
  }

  /**
   * Remove connectivity listener
   */
  public removeListener(listener: ConnectivityListener): void {
    this.listeners.delete(listener);
  }

  /**
   * Manually check connectivity
   */
  public async checkConnectivity(): Promise<ConnectivityStatus> {
    try {
      const state = await NetInfo.fetch();
      this.updateConnectivityStatus(state);
      return this.getStatus();
    } catch (error) {
      console.error('Failed to check connectivity:', error);
      return this.getStatus();
    }
  }

  /**
   * Test internet connectivity by pinging a reliable endpoint
   */
  public async testInternetConnectivity(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const response = await fetch('https://www.google.com/generate_204', {
        method: 'HEAD',
        signal: controller.signal,
        cache: 'no-cache'
      });

      clearTimeout(timeoutId);
      return response.status === 204;
    } catch (error) {
      return false;
    }
  }

  /**
   * Wait for connectivity to be restored
   */
  public async waitForConnectivity(timeoutMs: number = 30000): Promise<boolean> {
    if (this.isConnected()) {
      return true;
    }

    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.removeListener(listener);
        resolve(false);
      }, timeoutMs);

      const listener: ConnectivityListener = {
        onConnected: () => {
          clearTimeout(timeout);
          this.removeListener(listener);
          resolve(true);
        },
        onDisconnected: () => {
          // Do nothing, keep waiting
        },
        onConnectionChanged: () => {
          // Do nothing, onConnected will handle it
        }
      };

      this.addListener(listener);
    });
  }

  /**
   * Get connectivity statistics
   */
  public getConnectivityStats(): {
    currentStatus: ConnectivityStatus;
    uptime: number;
    downtime: number;
  } {
    const now = new Date();
    let uptime = 0;
    let downtime = 0;

    if (this.currentStatus.isConnected) {
      if (this.currentStatus.lastConnectedAt) {
        uptime = now.getTime() - this.currentStatus.lastConnectedAt.getTime();
      }
    } else {
      if (this.currentStatus.lastDisconnectedAt) {
        downtime = now.getTime() - this.currentStatus.lastDisconnectedAt.getTime();
      }
    }

    return {
      currentStatus: this.getStatus(),
      uptime,
      downtime
    };
  }

  /**
   * Update connectivity status from NetInfo state
   */
  private updateConnectivityStatus(state: NetInfoState): void {
    const wasConnected = this.currentStatus.isConnected;
    const now = new Date();

    const newStatus: ConnectivityStatus = {
      isConnected: state.isConnected || false,
      connectionType: state.type || 'unknown',
      isInternetReachable: state.isInternetReachable || false,
      strength: this.getConnectionStrength(state),
      lastConnectedAt: this.currentStatus.lastConnectedAt,
      lastDisconnectedAt: this.currentStatus.lastDisconnectedAt
    };

    // Update connection timestamps
    if (newStatus.isConnected && !wasConnected) {
      newStatus.lastConnectedAt = now;
    } else if (!newStatus.isConnected && wasConnected) {
      newStatus.lastDisconnectedAt = now;
    }

    this.currentStatus = newStatus;

    // Notify listeners
    this.notifyListeners(wasConnected);

    // Emit events
    this.emit('statusChanged', this.currentStatus);
    if (this.isConnected() && !wasConnected) {
      this.emit('connected');
    } else if (!this.isConnected() && wasConnected) {
      this.emit('disconnected');
    }
  }

  /**
   * Get connection strength from NetInfo state
   */
  private getConnectionStrength(state: NetInfoState): number | undefined {
    if (state.type === 'wifi' && state.details) {
      // WiFi strength is typically in dBm, convert to percentage
      const details = state.details as any;
      if (details.strength !== undefined) {
        return Math.max(0, Math.min(100, (details.strength + 100) * 2));
      }
    } else if (state.type === 'cellular' && state.details) {
      // Cellular strength
      const details = state.details as any;
      if (details.cellularGeneration) {
        // Rough mapping based on cellular generation
        switch (details.cellularGeneration) {
          case '5g': return 90;
          case '4g': return 75;
          case '3g': return 50;
          case '2g': return 25;
          default: return 10;
        }
      }
    }
    return undefined;
  }

  /**
   * Notify all registered listeners
   */
  private notifyListeners(wasConnected: boolean): void {
    const isNowConnected = this.isConnected();

    this.listeners.forEach(listener => {
      try {
        listener.onConnectionChanged(this.currentStatus);

        if (isNowConnected && !wasConnected) {
          listener.onConnected();
        } else if (!isNowConnected && wasConnected) {
          listener.onDisconnected();
        }
      } catch (error) {
        console.error('Error notifying connectivity listener:', error);
      }
    });
  }

  /**
   * Start periodic connectivity checks
   */
  private startPeriodicConnectivityCheck(): void {
    this.connectivityCheckInterval = setInterval(async () => {
      // Only do detailed check if we think we're connected
      if (this.currentStatus.isConnected) {
        const actuallyConnected = await this.testInternetConnectivity();
        if (!actuallyConnected && this.currentStatus.isInternetReachable) {
          // Force a connectivity refresh
          await this.checkConnectivity();
        }
      }
    }, this.checkIntervalMs);
  }
}