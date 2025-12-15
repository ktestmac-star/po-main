import { User, UserRole } from '@/types';
import { LoginCredentials, AuthenticationResult, AuthToken } from '@/types';
import { ValidationUtils } from '../utils/ValidationUtils';
import { ErrorHandlingUtils, ErrorType, ErrorSeverity, AppError } from '../utils/ErrorHandlingUtils';
import { networkRetryService } from './NetworkRetryService';
import { EventEmitter } from 'events';

export interface SecurityConfig {
  sessionTimeoutMinutes: number;
  maxLoginAttempts: number;
  passwordMinLength: number;
  enableBiometric: boolean;
}

export interface AuthEvent {
  type: 'loginAttempt' | 'sessionExpired' | 'accessRevoked';
  userId?: string;
  username?: string;
  success?: boolean;
  timestamp: Date;
  reason?: string;
}

export class AuthenticationService extends EventEmitter {
  private static instance: AuthenticationService;
  private currentUser: User | null = null;
  private currentToken: string | null = null;
  private revokedUsers: Set<string> = new Set(); // Track revoked user IDs
  private activeSessions: Map<string, { userId: string; token: string; timestamp: number }> = new Map(); // Track active sessions
  private securityConfig: SecurityConfig;
  private loginAttempts: Map<string, { count: number; lastAttempt: Date }> = new Map();

  private constructor() {
    super();
    this.securityConfig = {
      sessionTimeoutMinutes: 30,
      maxLoginAttempts: 3,
      passwordMinLength: 8,
      enableBiometric: true
    };
    
    // Set up session timeout monitoring
    this.setupSessionMonitoring();
  }

  static getInstance(): AuthenticationService {
    if (!AuthenticationService.instance) {
      AuthenticationService.instance = new AuthenticationService();
    }
    return AuthenticationService.instance;
  }

  async authenticate(credentials: LoginCredentials): Promise<AuthenticationResult> {
    // Check login attempts
    const attemptKey = credentials.username.toLowerCase();
    const attempts = this.loginAttempts.get(attemptKey);
    
    if (attempts && attempts.count >= this.securityConfig.maxLoginAttempts) {
      const timeSinceLastAttempt = Date.now() - attempts.lastAttempt.getTime();
      const lockoutTime = 15 * 60 * 1000; // 15 minutes
      
      if (timeSinceLastAttempt < lockoutTime) {
        const event: AuthEvent = {
          type: 'loginAttempt',
          username: credentials.username,
          success: false,
          timestamp: new Date(),
          reason: 'Account locked due to too many failed attempts'
        };
        this.emit('loginAttempt', event);
        
        return {
          success: false,
          error: 'Account temporarily locked. Please try again later.'
        };
      } else {
        // Reset attempts after lockout period
        this.loginAttempts.delete(attemptKey);
      }
    }

    const result = await networkRetryService.executeAuthOperation(async () => {
      // Validate username
      const usernameValidation = ValidationUtils.validateUsername(credentials.username);
      if (!usernameValidation.isValid) {
        throw ErrorHandlingUtils.createError(
          ErrorType.VALIDATION,
          'INVALID_USERNAME',
          usernameValidation.errors.join(', '),
          `Please enter a valid username: ${usernameValidation.errors.join(', ')}`
        );
      }

      // Validate password
      const passwordValidation = ValidationUtils.validatePassword(credentials.password);
      if (!passwordValidation.isValid) {
        throw ErrorHandlingUtils.createError(
          ErrorType.VALIDATION,
          'INVALID_PASSWORD',
          passwordValidation.errors.join(', '),
          `Please enter a valid password: ${passwordValidation.errors.join(', ')}`
        );
      }

      // TODO: Implement actual authentication logic with backend
      // For now, this is a placeholder that validates structure
      const mockUser: User = {
        id: `user_${Date.now()}`,
        username: credentials.username.trim(),
        mobile_number: '1234567890',
        role: UserRole.OPERATOR,
        petrol_pump_id: 'pump_1',
        created_at: new Date(),
        updated_at: new Date(),
        is_active: true
      };

      // Check if user access has been revoked
      if (this.revokedUsers.has(mockUser.id)) {
        throw ErrorHandlingUtils.createError(
          ErrorType.AUTHORIZATION,
          'ACCESS_REVOKED',
          'User access has been revoked',
          'Your access has been revoked. Please contact your administrator.',
          undefined,
          ErrorSeverity.HIGH
        );
      }

      // Check if user is active
      if (!mockUser.is_active) {
        throw ErrorHandlingUtils.createError(
          ErrorType.AUTHORIZATION,
          'USER_INACTIVE',
          'User account is inactive',
          'Your account is currently inactive. Please contact your administrator.',
          undefined,
          ErrorSeverity.HIGH
        );
      }

      const token = this.generateToken(mockUser);
      
      this.currentUser = mockUser;
      this.currentToken = token;

      // Track active session
      this.activeSessions.set(token, {
        userId: mockUser.id,
        token: token,
        timestamp: Date.now()
      });

      return {
        user: mockUser,
        token: token
      };
    }, 'user authentication');

    if (result.success) {
      // Clear login attempts on successful login
      this.loginAttempts.delete(attemptKey);
      
      const event: AuthEvent = {
        type: 'loginAttempt',
        userId: result.data!.user.id,
        username: credentials.username,
        success: true,
        timestamp: new Date()
      };
      this.emit('loginAttempt', event);
      
      return {
        success: true,
        user: result.data!.user,
        token: result.data!.token
      };
    } else {
      // Track failed login attempt
      const currentAttempts = this.loginAttempts.get(attemptKey) || { count: 0, lastAttempt: new Date() };
      currentAttempts.count++;
      currentAttempts.lastAttempt = new Date();
      this.loginAttempts.set(attemptKey, currentAttempts);
      
      const event: AuthEvent = {
        type: 'loginAttempt',
        username: credentials.username,
        success: false,
        timestamp: new Date(),
        reason: result.error!.userMessage
      };
      this.emit('loginAttempt', event);
      
      return {
        success: false,
        error: result.error!.userMessage
      };
    }
  }

  getCurrentUser(): User | null {
    return this.currentUser;
  }

  getCurrentToken(): string | null {
    return this.currentToken;
  }

  isAuthenticated(): boolean {
    if (this.currentUser === null || this.currentToken === null) {
      return false;
    }
    
    // Check if current user's access has been revoked
    if (this.revokedUsers.has(this.currentUser.id)) {
      this.logout(); // Immediately terminate session
      return false;
    }
    
    // Check if current token is still in active sessions
    if (!this.activeSessions.has(this.currentToken)) {
      this.logout(); // Session was terminated
      return false;
    }
    
    return true;
  }

  hasRole(role: UserRole): boolean {
    return this.currentUser?.role === role;
  }

  hasAnyRole(roles: UserRole[]): boolean {
    return this.currentUser ? roles.includes(this.currentUser.role) : false;
  }

  canAccessFunction(requiredRoles: UserRole[]): boolean {
    if (!this.isAuthenticated() || !this.currentUser) {
      return false;
    }
    
    // Double-check access hasn't been revoked
    if (this.revokedUsers.has(this.currentUser.id)) {
      return false;
    }
    
    return requiredRoles.includes(this.currentUser.role);
  }

  logout(): void {
    // Remove from active sessions if token exists
    if (this.currentToken) {
      this.activeSessions.delete(this.currentToken);
    }
    
    this.currentUser = null;
    this.currentToken = null;
  }

  /**
   * Revoke access for a specific user - immediately terminates all active sessions
   * and prevents future access attempts
   */
  revokeUserAccess(userId: string): void {
    // Add user to revoked list
    this.revokedUsers.add(userId);
    
    // Immediately terminate all active sessions for this user
    const sessionsToTerminate: string[] = [];
    for (const [token, session] of this.activeSessions.entries()) {
      if (session.userId === userId) {
        sessionsToTerminate.push(token);
      }
    }
    
    // Remove all sessions for the revoked user
    for (const token of sessionsToTerminate) {
      this.activeSessions.delete(token);
    }
    
    // If the current user is the one being revoked, logout immediately
    if (this.currentUser && this.currentUser.id === userId) {
      this.currentUser = null;
      this.currentToken = null;
    }
    
    // Emit access revoked event
    const event: AuthEvent = {
      type: 'accessRevoked',
      userId: userId,
      timestamp: new Date(),
      reason: 'User access revoked by administrator'
    };
    this.emit('accessRevoked', event);
  }

  /**
   * Restore access for a previously revoked user
   */
  restoreUserAccess(userId: string): void {
    this.revokedUsers.delete(userId);
  }

  /**
   * Check if a user's access has been revoked
   */
  isUserAccessRevoked(userId: string): boolean {
    return this.revokedUsers.has(userId);
  }

  /**
   * Get all active sessions (for testing/monitoring purposes)
   */
  getActiveSessions(): Array<{ userId: string; token: string; timestamp: number }> {
    return Array.from(this.activeSessions.values());
  }

  private generateToken(user: User): string {
    // Simple token generation - in real implementation, use JWT
    const payload = {
      userId: user.id,
      role: user.role,
      pumpId: user.petrol_pump_id,
      timestamp: Date.now()
    };
    return btoa(JSON.stringify(payload));
  }

  validateToken(token: string): boolean {
    try {
      const payload = JSON.parse(atob(token));
      return payload.userId && payload.role && payload.timestamp;
    } catch {
      return false;
    }
  }

  /**
   * Update security configuration
   */
  updateSecurityConfig(config: Partial<SecurityConfig>): void {
    this.securityConfig = { ...this.securityConfig, ...config };
  }

  /**
   * Get current security configuration
   */
  getSecurityConfig(): SecurityConfig {
    return { ...this.securityConfig };
  }

  /**
   * Set up session timeout monitoring
   */
  private setupSessionMonitoring(): void {
    setInterval(() => {
      this.checkSessionTimeouts();
    }, 60000); // Check every minute
  }

  /**
   * Check for expired sessions and clean them up
   */
  private checkSessionTimeouts(): void {
    const now = Date.now();
    const timeoutMs = this.securityConfig.sessionTimeoutMinutes * 60 * 1000;
    
    const expiredSessions: string[] = [];
    
    for (const [token, session] of this.activeSessions.entries()) {
      if (now - session.timestamp > timeoutMs) {
        expiredSessions.push(token);
        
        const event: AuthEvent = {
          type: 'sessionExpired',
          userId: session.userId,
          timestamp: new Date(),
          reason: 'Session timeout'
        };
        this.emit('sessionExpired', event);
      }
    }
    
    // Remove expired sessions
    for (const token of expiredSessions) {
      this.activeSessions.delete(token);
      
      // If current session expired, logout
      if (this.currentToken === token) {
        this.currentUser = null;
        this.currentToken = null;
      }
    }
  }
}