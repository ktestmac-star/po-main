const { execSync } = require('child_process');

try {
  console.log('Running property tests...');
  execSync('npx jest --testPathPatterns="property.test" --verbose', { 
    stdio: 'inherit',
    cwd: process.cwd()
  });
} catch (error) {
  console.error('Test execution failed:', error.message);
  process.exit(1);
}