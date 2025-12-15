import * as fc from 'fast-check';
import { AuthenticationService } from '../AuthenticationService';
import { UserRole, LoginCredentials } from '../../types';
import { User } from '@/models';

/**
 * **Feature: petrol-pump-reconciliation, Property 1: Authentication and Authorization Consistency**
 * **Validates: Requirements 1.1, 5.1**
 * 
 * Property: For any valid user credentials and system function, authentication should succeed 
 * and grant exactly the permissions associated with the user's role
 */

describe('AuthenticationService Property Tests', () => {
  let authService: AuthenticationService;

  beforeEach(() => {
    authService = AuthenticationService.getInstance();
    authService.logout(); // Reset state
  });

  describe('Property 1: Authentication and Authorization Consistency', () => {
    const validCredentialsArbitrary = fc.record({
      username: fc.string({ minLength: 1, maxLength: 50 }).filter((s: string) => s.trim().length > 0),
      password: fc.string({ minLength: 1, maxLength: 100 }).filter((s: string) => s.trim().length > 0)
    });

    const userRoleArbitrary = fc.constantFrom(...Object.values(UserRole));

    it('should authenticate valid credentials and grant role-based permissions', async () => {
      await fc.assert(
        fc.asyncProperty(
          validCredentialsArbitrary,
          userRoleArbitrary,
          async (credentials: LoginCredentials, _expectedRole: UserRole) => {
            // Authenticate with valid credentials
            const result = await authService.authenticate(credentials);

            // Authentication should succeed
            expect(result.success).toBe(true);
            expect(result.user).toBeDefined();
            expect(result.token).toBeDefined();
            expect(result.error).toBeUndefined();

            // User should be authenticated
            expect(authService.isAuthenticated()).toBe(true);
            expect(authService.getCurrentUser()).toBeDefined();
            expect(authService.getCurrentToken()).toBeDefined();

            const currentUser = authService.getCurrentUser()!;
            
            // Role-based permission checks should be consistent
            expect(authService.hasRole(currentUser.role)).toBe(true);
            expect(authService.hasAnyRole([currentUser.role])).toBe(true);
            expect(authService.canAccessFunction([currentUser.role])).toBe(true);

            // Should not have permissions for other roles
            const otherRoles = Object.values(UserRole).filter(role => role !== currentUser.role);
            for (const otherRole of otherRoles) {
              expect(authService.hasRole(otherRole)).toBe(false);
            }

            // Token should be valid
            const token = authService.getCurrentToken()!;
            expect(authService.validateToken(token)).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should reject invalid credentials consistently', async () => {
      const invalidCredentialsArbitrary = fc.oneof(
        // Empty username
        fc.record({
          username: fc.constant(''),
          password: fc.string({ minLength: 1 })
        }),
        // Empty password
        fc.record({
          username: fc.string({ minLength: 1 }),
          password: fc.constant('')
        }),
        // Both empty
        fc.record({
          username: fc.constant(''),
          password: fc.constant('')
        }),
        // Whitespace only username
        fc.record({
          username: fc.string().filter((s: string) => s.trim().length === 0 && s.length > 0),
          password: fc.string({ minLength: 1 })
        })
      );

      await fc.assert(
        fc.asyncProperty(
          invalidCredentialsArbitrary,
          async (credentials: LoginCredentials) => {
            const result = await authService.authenticate(credentials);

            // Authentication should fail
            expect(result.success).toBe(false);
            expect(result.error).toBeDefined();
            expect(result.user).toBeUndefined();
            expect(result.token).toBeUndefined();

            // User should not be authenticated
            expect(authService.isAuthenticated()).toBe(false);
            expect(authService.getCurrentUser()).toBeNull();
            expect(authService.getCurrentToken()).toBeNull();

            // Should not have any permissions
            for (const role of Object.values(UserRole)) {
              expect(authService.hasRole(role)).toBe(false);
              expect(authService.canAccessFunction([role])).toBe(false);
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should maintain consistent authorization state after logout', async () => {
      await fc.assert(
        fc.asyncProperty(
          validCredentialsArbitrary,
          async (credentials: LoginCredentials) => {
            // First authenticate
            const result = await authService.authenticate(credentials);
            expect(result.success).toBe(true);
            expect(authService.isAuthenticated()).toBe(true);

            // Then logout
            authService.logout();

            // Should no longer be authenticated
            expect(authService.isAuthenticated()).toBe(false);
            expect(authService.getCurrentUser()).toBeNull();
            expect(authService.getCurrentToken()).toBeNull();

            // Should not have any permissions after logout
            for (const role of Object.values(UserRole)) {
              expect(authService.hasRole(role)).toBe(false);
              expect(authService.canAccessFunction([role])).toBe(false);
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should validate tokens consistently', async () => {
      await fc.assert(
        fc.asyncProperty(
          validCredentialsArbitrary,
          async (credentials: LoginCredentials) => {
            const result = await authService.authenticate(credentials);
            expect(result.success).toBe(true);

            const token = authService.getCurrentToken()!;
            
            // Valid token should always validate
            expect(authService.validateToken(token)).toBe(true);

            // Invalid tokens should always fail validation
            const invalidTokens = [
              '',
              'invalid',
              'not.a.token',
              global.btoa('invalid json'),
              global.btoa('{}'), // Empty object
              global.btoa('{"incomplete": true}') // Missing required fields
            ];

            for (const invalidToken of invalidTokens) {
              expect(authService.validateToken(invalidToken)).toBe(false);
            }
          }
        ),
        { numRuns: 100 }
      );
    });
  });

  /**
   * **Feature: petrol-pump-reconciliation, Property 14: Access Revocation Immediacy**
   * **Validates: Requirements 5.5**
   * 
   * Property: For any user access revocation, all active sessions for that user should be 
   * terminated immediately and future access attempts should be denied
   */
  describe('Property 14: Access Revocation Immediacy', () => {
    const validCredentialsArbitrary = fc.record({
      username: fc.string({ minLength: 1, maxLength: 50 }).filter((s: string) => s.trim().length > 0),
      password: fc.string({ minLength: 1, maxLength: 100 }).filter((s: string) => s.trim().length > 0)
    });

    it('should immediately terminate active sessions when user access is revoked', async () => {
      await fc.assert(
        fc.asyncProperty(
          validCredentialsArbitrary,
          async (credentials: LoginCredentials) => {
            // First, authenticate the user
            const authResult = await authService.authenticate(credentials);
            expect(authResult.success).toBe(true);
            expect(authService.isAuthenticated()).toBe(true);
            
            const user = authService.getCurrentUser()!;
            const token = authService.getCurrentToken()!;
            
            // Verify user has access to functions
            expect(authService.canAccessFunction([user.role])).toBe(true);
            
            // Verify session is active
            const activeSessions = authService.getActiveSessions();
            expect(activeSessions.some(session => session.userId === user.id)).toBe(true);
            
            // Revoke user access
            authService.revokeUserAccess(user.id);
            
            // Immediately after revocation:
            // 1. User should no longer be authenticated
            expect(authService.isAuthenticated()).toBe(false);
            
            // 2. Current user and token should be cleared
            expect(authService.getCurrentUser()).toBeNull();
            expect(authService.getCurrentToken()).toBeNull();
            
            // 3. User should not have access to any functions
            for (const role of Object.values(UserRole)) {
              expect(authService.canAccessFunction([role])).toBe(false);
            }
            
            // 4. All sessions for this user should be terminated
            const activeSessionsAfterRevocation = authService.getActiveSessions();
            expect(activeSessionsAfterRevocation.some(session => session.userId === user.id)).toBe(false);
            
            // 5. User access should be marked as revoked
            expect(authService.isUserAccessRevoked(user.id)).toBe(true);
            
            // 6. Future authentication attempts should be denied
            const futureAuthResult = await authService.authenticate(credentials);
            expect(futureAuthResult.success).toBe(false);
            expect(futureAuthResult.error).toContain('revoked');
            expect(authService.isAuthenticated()).toBe(false);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should prevent access to system functions immediately after revocation', async () => {
      await fc.assert(
        fc.asyncProperty(
          validCredentialsArbitrary,
          fc.constantFrom(...Object.values(UserRole)),
          async (credentials: LoginCredentials, testRole: UserRole) => {
            // Authenticate user
            const authResult = await authService.authenticate(credentials);
            expect(authResult.success).toBe(true);
            
            const user = authService.getCurrentUser()!;
            
            // Verify user initially has access to their role's functions
            expect(authService.canAccessFunction([user.role])).toBe(true);
            
            // Revoke access
            authService.revokeUserAccess(user.id);
            
            // Immediately verify no access to any functions
            expect(authService.canAccessFunction([testRole])).toBe(false);
            expect(authService.canAccessFunction([user.role])).toBe(false);
            expect(authService.canAccessFunction(Object.values(UserRole))).toBe(false);
            
            // Verify role-specific checks also fail
            expect(authService.hasRole(user.role)).toBe(false);
            expect(authService.hasRole(testRole)).toBe(false);
            expect(authService.hasAnyRole([user.role, testRole])).toBe(false);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should handle multiple concurrent sessions for the same user', async () => {
      await fc.assert(
        fc.asyncProperty(
          validCredentialsArbitrary,
          fc.integer({ min: 2, max: 5 }),
          async (credentials: LoginCredentials, sessionCount: number) => {
            const sessions: Array<{ user: User; token: string }> = [];
            
            // Create multiple sessions for the same user (simulating multiple devices/browsers)
            for (let i = 0; i < sessionCount; i++) {
              // Reset service state to simulate new session
              authService.logout();
              
              const authResult = await authService.authenticate(credentials);
              expect(authResult.success).toBe(true);
              
              sessions.push({
                user: authResult.user!,
                token: authResult.token!
              });
            }
            
            // All sessions should be for the same user (same username)
            const userId = sessions[0].user.id;
            
            // Verify all sessions are active
            const activeSessions = authService.getActiveSessions();
            expect(activeSessions.length).toBeGreaterThanOrEqual(sessionCount);
            
            // Revoke access for the user
            authService.revokeUserAccess(userId);
            
            // All sessions for this user should be immediately terminated
            const activeSessionsAfterRevocation = authService.getActiveSessions();
            expect(activeSessionsAfterRevocation.some(session => session.userId === userId)).toBe(false);
            
            // Current authentication state should be cleared
            expect(authService.isAuthenticated()).toBe(false);
            expect(authService.getCurrentUser()).toBeNull();
            expect(authService.getCurrentToken()).toBeNull();
          }
        ),
        { numRuns: 50 } // Fewer runs due to complexity
      );
    });

    it('should allow access restoration after revocation', async () => {
      await fc.assert(
        fc.asyncProperty(
          validCredentialsArbitrary,
          async (credentials: LoginCredentials) => {
            // Authenticate user
            const authResult = await authService.authenticate(credentials);
            expect(authResult.success).toBe(true);
            
            const user = authService.getCurrentUser()!;
            
            // Revoke access
            authService.revokeUserAccess(user.id);
            expect(authService.isUserAccessRevoked(user.id)).toBe(true);
            
            // Verify access is denied
            const deniedAuthResult = await authService.authenticate(credentials);
            expect(deniedAuthResult.success).toBe(false);
            
            // Restore access
            authService.restoreUserAccess(user.id);
            expect(authService.isUserAccessRevoked(user.id)).toBe(false);
            
            // Verify access is restored
            const restoredAuthResult = await authService.authenticate(credentials);
            expect(restoredAuthResult.success).toBe(true);
            expect(authService.isAuthenticated()).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});