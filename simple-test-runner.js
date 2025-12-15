const { AuthenticationService } = require('./src/services/AuthenticationService.ts');

// Simple test to verify the access revocation functionality works
async function testAccessRevocation() {
  console.log('Testing Access Revocation Immediacy...');
  
  try {
    const authService = AuthenticationService.getInstance();
    
    // Test credentials
    const credentials = {
      username: 'testuser',
      password: 'testpass'
    };
    
    // 1. Authenticate user
    console.log('1. Authenticating user...');
    const authResult = await authService.authenticate(credentials);
    
    if (!authResult.success) {
      console.log('✗ Authentication failed:', authResult.error);
      return false;
    }
    
    console.log('✓ User authenticated successfully');
    
    const user = authService.getCurrentUser();
    const initialSessionCount = authService.getActiveSessions().length;
    
    console.log(`✓ User ID: ${user.id}, Active sessions: ${initialSessionCount}`);
    
    // 2. Verify user has access
    console.log('2. Verifying user has access...');
    if (!authService.isAuthenticated()) {
      console.log('✗ User should be authenticated');
      return false;
    }
    
    if (!authService.canAccessFunction([user.role])) {
      console.log('✗ User should have access to their role functions');
      return false;
    }
    
    console.log('✓ User has proper access');
    
    // 3. Revoke user access
    console.log('3. Revoking user access...');
    authService.revokeUserAccess(user.id);
    
    // 4. Verify immediate effects
    console.log('4. Verifying immediate revocation effects...');
    
    // Check authentication status
    if (authService.isAuthenticated()) {
      console.log('✗ User should no longer be authenticated');
      return false;
    }
    
    // Check current user cleared
    if (authService.getCurrentUser() !== null) {
      console.log('✗ Current user should be cleared');
      return false;
    }
    
    // Check token cleared
    if (authService.getCurrentToken() !== null) {
      console.log('✗ Current token should be cleared');
      return false;
    }
    
    // Check access revoked
    if (!authService.isUserAccessRevoked(user.id)) {
      console.log('✗ User access should be marked as revoked');
      return false;
    }
    
    // Check no function access
    if (authService.canAccessFunction([user.role])) {
      console.log('✗ User should not have access to any functions');
      return false;
    }
    
    // Check sessions terminated
    const remainingSessions = authService.getActiveSessions().filter(s => s.userId === user.id);
    if (remainingSessions.length > 0) {
      console.log('✗ All user sessions should be terminated');
      return false;
    }
    
    console.log('✓ All immediate revocation effects verified');
    
    // 5. Test future authentication attempts
    console.log('5. Testing future authentication attempts...');
    const futureAuthResult = await authService.authenticate(credentials);
    
    if (futureAuthResult.success) {
      console.log('✗ Future authentication should be denied');
      return false;
    }
    
    if (!futureAuthResult.error.includes('revoked')) {
      console.log('✗ Error message should mention revocation');
      return false;
    }
    
    console.log('✓ Future authentication properly denied');
    
    // 6. Test access restoration
    console.log('6. Testing access restoration...');
    authService.restoreUserAccess(user.id);
    
    if (authService.isUserAccessRevoked(user.id)) {
      console.log('✗ User access should be restored');
      return false;
    }
    
    const restoredAuthResult = await authService.authenticate(credentials);
    if (!restoredAuthResult.success) {
      console.log('✗ Authentication should succeed after restoration');
      return false;
    }
    
    console.log('✓ Access restoration works correctly');
    
    console.log('\n🎉 All access revocation tests passed!');
    return true;
    
  } catch (error) {
    console.error('✗ Test failed with error:', error.message);
    return false;
  }
}

// Run the test
testAccessRevocation().then(success => {
  process.exit(success ? 0 : 1);
});