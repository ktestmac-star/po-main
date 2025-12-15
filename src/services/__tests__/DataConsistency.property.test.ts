import * as fc from 'fast-check';
import { DatabaseService } from '../DatabaseService';
import { UserRepository } from '@/repositories/UserRepository';
import { User } from '@/models/User';
import { UserRole } from '@/types';

/**
 * **Feature: petrol-pump-reconciliation, Property 17: Cross-Interface Data Consistency**
 * **Validates: Requirements 6.4**
 * 
 * For any data element, the same information should appear identically across all user interfaces and reports where it is displayed
 */

describe('Cross-Interface Data Consistency Property Tests', () => {
  let dbService: DatabaseService;
  let userRepository: UserRepository;

  beforeAll(async () => {
    dbService = DatabaseService.getInstance();
    userRepository = new UserRepository();
    
    // Initialize database for testing
    await dbService.initialize();
  });

  afterAll(async () => {
    await dbService.close();
  });

  beforeEach(async () => {
    // Clear all data before each test
    await dbService.clearAllData();
  });

  // Generator for user data with various data types
  const userDataArb = fc.record({
    username: fc.string({ minLength: 3, maxLength: 50 }).filter(s => /^[a-zA-Z0-9_]+$/.test(s)),
    mobile_number: fc.string({ minLength: 10, maxLength: 15 }).filter(s => /^\d+$/.test(s)),
    role: fc.constantFrom(UserRole.OWNER, UserRole.MANAGER, UserRole.OPERATOR),
    petrol_pump_id: fc.uuid(),
    is_active: fc.boolean()
  });

  describe('Property 17: Cross-Interface Data Consistency', () => {
    it('should return identical data across different query methods', async () => {
      await fc.assert(
        fc.asyncProperty(userDataArb, async (userData) => {
          const userId = `consistency_user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
          
          // Create user
          const createdUser = await userRepository.create({
            ...userData,
            id: userId,
            created_at: new Date(),
            updated_at: new Date()
          });

          // Query the same user through different interfaces
          const userById = await userRepository.findById(userId);
          const userByUsername = await userRepository.findByUsername(userData.username);
          const usersByPump = await userRepository.findByPumpId(userData.petrol_pump_id);
          const usersByRole = await userRepository.findByRole(userData.role);
          const allUsers = await userRepository.findAll();

          // All queries should return the same user data
          expect(userById).toBeDefined();
          expect(userByUsername).toBeDefined();
          expect(usersByPump).toContain(expect.objectContaining({ id: userId }));
          expect(usersByRole).toContain(expect.objectContaining({ id: userId }));
          expect(allUsers).toContain(expect.objectContaining({ id: userId }));

          // Verify data consistency across all interfaces
          const users = [userById!, userByUsername!, ...usersByPump, ...usersByRole, ...allUsers]
            .filter(user => user.id === userId);

          // All instances should have identical data
          users.forEach(user => {
            expect(user.id).toBe(userId);
            expect(user.username).toBe(userData.username);
            expect(user.mobile_number).toBe(userData.mobile_number);
            expect(user.role).toBe(userData.role);
            expect(user.petrol_pump_id).toBe(userData.petrol_pump_id);
            expect(user.is_active).toBe(userData.is_active);
            expect(user.created_at).toEqual(createdUser.created_at);
            expect(user.updated_at).toEqual(createdUser.updated_at);
          });
        }),
        { numRuns: 100 }
      );
    });

    it('should maintain consistency after updates across all interfaces', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.tuple(userDataArb, userDataArb),
          async ([initialData, updateData]) => {
            const userId = `update_consistency_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            
            // Create initial user
            await userRepository.create({
              ...initialData,
              id: userId,
              created_at: new Date(),
              updated_at: new Date()
            });

            // Update user data
            const updatedUser = await userRepository.update(userId, {
              username: updateData.username,
              mobile_number: updateData.mobile_number,
              role: updateData.role,
              is_active: updateData.is_active
            });

            // Query updated user through all interfaces
            const userById = await userRepository.findById(userId);
            const userByUsername = await userRepository.findByUsername(updateData.username);
            const usersByPump = await userRepository.findByPumpId(initialData.petrol_pump_id);
            const usersByRole = await userRepository.findByRole(updateData.role);
            const allUsers = await userRepository.findAll();

            // All interfaces should reflect the updated data
            expect(userById).toBeDefined();
            expect(userByUsername).toBeDefined();
            
            const foundUsersByPump = usersByPump.find(u => u.id === userId);
            const foundUsersByRole = usersByRole.find(u => u.id === userId);
            const foundUserInAll = allUsers.find(u => u.id === userId);

            expect(foundUsersByPump).toBeDefined();
            expect(foundUsersByRole).toBeDefined();
            expect(foundUserInAll).toBeDefined();

            // Verify all interfaces show consistent updated data
            const users = [userById!, userByUsername!, foundUsersByPump!, foundUsersByRole!, foundUserInAll!];
            
            users.forEach(user => {
              expect(user.id).toBe(userId);
              expect(user.username).toBe(updateData.username);
              expect(user.mobile_number).toBe(updateData.mobile_number);
              expect(user.role).toBe(updateData.role);
              expect(user.is_active).toBe(updateData.is_active);
              expect(user.petrol_pump_id).toBe(initialData.petrol_pump_id); // Should not change
              expect(user.updated_at).toEqual(updatedUser.updated_at);
            });
          }
        ),
        { numRuns: 50 }
      );
    });

    it('should maintain consistency in filtered queries', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(userDataArb, { minLength: 3, maxLength: 10 }),
          async (userDataArray) => {
            // Create multiple users
            const createdUsers = await Promise.all(
              userDataArray.map(async (userData, index) => {
                const id = `filter_user_${index}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
                return userRepository.create({
                  ...userData,
                  id,
                  username: `${userData.username}_${index}`, // Ensure unique usernames
                  created_at: new Date(),
                  updated_at: new Date()
                });
              })
            );

            // Test consistency across different filter methods
            for (const user of createdUsers) {
              // Query by different criteria
              const usersByPump = await userRepository.findByPumpId(user.petrol_pump_id);
              const usersByRole = await userRepository.findByRole(user.role);
              const activeUsers = await userRepository.findActiveUsers();
              const inactiveUsers = await userRepository.findInactiveUsers();
              const allUsers = await userRepository.findAll();

              // Find this specific user in each result set
              const foundInPump = usersByPump.find(u => u.id === user.id);
              const foundInRole = usersByRole.find(u => u.id === user.id);
              const foundInActive = activeUsers.find(u => u.id === user.id);
              const foundInInactive = inactiveUsers.find(u => u.id === user.id);
              const foundInAll = allUsers.find(u => u.id === user.id);

              // User should be found in appropriate filtered results
              expect(foundInPump).toBeDefined();
              expect(foundInRole).toBeDefined();
              expect(foundInAll).toBeDefined();

              // User should be in either active or inactive, but not both
              if (user.is_active) {
                expect(foundInActive).toBeDefined();
                expect(foundInInactive).toBeUndefined();
              } else {
                expect(foundInActive).toBeUndefined();
                expect(foundInInactive).toBeDefined();
              }

              // All found instances should have identical data
              const foundUsers = [foundInPump!, foundInRole!, foundInAll!];
              if (user.is_active && foundInActive) {
                foundUsers.push(foundInActive);
              }
              if (!user.is_active && foundInInactive) {
                foundUsers.push(foundInInactive);
              }

              foundUsers.forEach(foundUser => {
                expect(foundUser.id).toBe(user.id);
                expect(foundUser.username).toBe(user.username);
                expect(foundUser.mobile_number).toBe(user.mobile_number);
                expect(foundUser.role).toBe(user.role);
                expect(foundUser.petrol_pump_id).toBe(user.petrol_pump_id);
                expect(foundUser.is_active).toBe(user.is_active);
                expect(foundUser.created_at).toEqual(user.created_at);
                expect(foundUser.updated_at).toEqual(user.updated_at);
              });
            }
          }
        ),
        { numRuns: 20 }
      );
    });

    it('should maintain data type consistency across interfaces', async () => {
      await fc.assert(
        fc.asyncProperty(userDataArb, async (userData) => {
          const userId = `type_consistency_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
          const createdAt = new Date();
          const updatedAt = new Date();
          
          // Create user with specific timestamps
          await userRepository.create({
            ...userData,
            id: userId,
            created_at: createdAt,
            updated_at: updatedAt
          });

          // Query through different interfaces
          const userById = await userRepository.findById(userId);
          const userByUsername = await userRepository.findByUsername(userData.username);
          const allUsers = await userRepository.findAll();
          const foundInAll = allUsers.find(u => u.id === userId);

          // Verify data types are consistent across all interfaces
          const users = [userById!, userByUsername!, foundInAll!];
          
          users.forEach(user => {
            // String fields should be strings
            expect(typeof user.id).toBe('string');
            expect(typeof user.username).toBe('string');
            expect(typeof user.mobile_number).toBe('string');
            expect(typeof user.role).toBe('string');
            expect(typeof user.petrol_pump_id).toBe('string');
            
            // Boolean field should be boolean
            expect(typeof user.is_active).toBe('boolean');
            
            // Date fields should be Date objects
            expect(user.created_at).toBeInstanceOf(Date);
            expect(user.updated_at).toBeInstanceOf(Date);
            
            // Enum values should match expected values
            expect(Object.values(UserRole)).toContain(user.role);
            
            // Dates should be valid
            expect(user.created_at.getTime()).not.toBeNaN();
            expect(user.updated_at.getTime()).not.toBeNaN();
          });
        }),
        { numRuns: 50 }
      );
    });

    it('should maintain consistency during concurrent read operations', async () => {
      await fc.assert(
        fc.asyncProperty(userDataArb, async (userData) => {
          const userId = `concurrent_read_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
          
          // Create user
          const createdUser = await userRepository.create({
            ...userData,
            id: userId,
            created_at: new Date(),
            updated_at: new Date()
          });

          // Perform multiple concurrent read operations
          const readPromises = [
            userRepository.findById(userId),
            userRepository.findByUsername(userData.username),
            userRepository.findByPumpId(userData.petrol_pump_id),
            userRepository.findByRole(userData.role),
            userRepository.findAll(),
            userRepository.findActiveUsers(),
            userRepository.findInactiveUsers()
          ];

          const results = await Promise.all(readPromises);
          
          // Extract the specific user from each result
          const userById = results[0] as User | null;
          const userByUsername = results[1] as User | null;
          const usersByPump = results[2] as User[];
          const usersByRole = results[3] as User[];
          const allUsers = results[4] as User[];
          const activeUsers = results[5] as User[];
          const inactiveUsers = results[6] as User[];

          const foundUsersByPump = usersByPump.find(u => u.id === userId);
          const foundUsersByRole = usersByRole.find(u => u.id === userId);
          const foundUserInAll = allUsers.find(u => u.id === userId);
          const foundUserInActive = activeUsers.find(u => u.id === userId);
          const foundUserInInactive = inactiveUsers.find(u => u.id === userId);

          // All concurrent reads should return consistent data
          expect(userById).toBeDefined();
          expect(userByUsername).toBeDefined();
          expect(foundUsersByPump).toBeDefined();
          expect(foundUsersByRole).toBeDefined();
          expect(foundUserInAll).toBeDefined();

          // Verify consistency across all concurrent reads
          const users: User[] = [
            userById!,
            userByUsername!,
            foundUsersByPump!,
            foundUsersByRole!,
            foundUserInAll!
          ];

          if (userData.is_active && foundUserInActive) {
            users.push(foundUserInActive);
          }
          if (!userData.is_active && foundUserInInactive) {
            users.push(foundUserInInactive);
          }

          users.forEach(user => {
            expect(user.id).toBe(userId);
            expect(user.username).toBe(userData.username);
            expect(user.mobile_number).toBe(userData.mobile_number);
            expect(user.role).toBe(userData.role);
            expect(user.petrol_pump_id).toBe(userData.petrol_pump_id);
            expect(user.is_active).toBe(userData.is_active);
            expect(user.created_at).toEqual(createdUser.created_at);
            expect(user.updated_at).toEqual(createdUser.updated_at);
          });
        }),
        { numRuns: 30 }
      );
    });
  });
});