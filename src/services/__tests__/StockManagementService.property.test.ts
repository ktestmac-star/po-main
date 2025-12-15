import * as fc from 'fast-check';
import { StockManagementService } from '../StockManagementService';
import { ShiftRepository } from '../../repositories/ShiftRepository';
import { DispenserRepository } from '../../repositories/DispenserRepository';
import { Dispenser } from '../../models/Dispenser';
import { ShiftType, FuelType, ShiftStatus } from '../../types';

describe('StockManagementService Property Tests', () => {
  let stockService: StockManagementService;
  let shiftRepository: ShiftRepository;
  let dispenserRepository: DispenserRepository;

  beforeEach(() => {
    shiftRepository = new ShiftRepository();
    dispenserRepository = new DispenserRepository();
    stockService = new StockManagementService(shiftRepository, dispenserRepository);
  });

  /**
   * **Feature: petrol-pump-reconciliation, Property 2: Workflow Order Enforcement**
   * **Validates: Requirements 1.2**
   * 
   * For any shift operation, the system should reject all operations except opening stock entry 
   * when no opening stock exists for the active shift
   */
  test('Property 2: Workflow Order Enforcement', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          dispenserId: fc.string({ minLength: 1, maxLength: 10 }),
          operatorId: fc.string({ minLength: 1, maxLength: 10 }),
          shiftType: fc.constantFrom(ShiftType.MORNING, ShiftType.EVENING, ShiftType.NIGHT),
          openingReading: fc.float({ min: 0, max: 100000, noNaN: true }),
          closingReading: fc.float({ min: 0, max: 100000, noNaN: true })
        }),
        async ({ dispenserId, operatorId, shiftType, openingReading, closingReading }) => {
          // Ensure closing reading is >= opening reading for valid test cases
          const validClosingReading = Math.max(closingReading, openingReading);

          // Create a test dispenser
          const dispenser = new Dispenser({
            id: dispenserId,
            dispenser_code: `DISP-${dispenserId}`,
            fuel_type: FuelType.PETROL,
            petrol_pump_id: 'pump-1',
            current_price: 100,
            is_active: true,
            created_at: new Date(),
            updated_at: new Date()
          });
          await dispenserRepository.create(dispenser);

          // Test 1: Create shift with opening stock should succeed
          const createResult = await stockService.createShiftWithOpeningStock(
            dispenserId,
            operatorId,
            shiftType,
            openingReading
          );

          expect(createResult.success).toBe(true);
          expect(createResult.shift).toBeDefined();
          expect(createResult.shift!.opening_reading).toBe(openingReading);

          const shiftId = createResult.shift!.id;

          // Test 2: Operations should be allowed after opening stock exists
          const canPerformClosing = await stockService.canPerformOperation(shiftId, 'closing_stock');
          expect(canPerformClosing).toBe(true);

          // Test 3: Cash entry should not be allowed without closing stock
          const canPerformCashEntry = await stockService.canPerformOperation(shiftId, 'cash_entry');
          expect(canPerformCashEntry).toBe(false);

          // Test 4: Record closing stock should succeed after opening stock exists
          const closingResult = await stockService.recordClosingStock(shiftId, validClosingReading);
          expect(closingResult.success).toBe(true);

          // Test 5: Cash entry should be allowed after closing stock exists
          const canPerformCashEntryAfterClosing = await stockService.canPerformOperation(shiftId, 'cash_entry');
          expect(canPerformCashEntryAfterClosing).toBe(true);

          // Test 6: Cannot create another shift for same dispenser while one is active
          const duplicateResult = await stockService.createShiftWithOpeningStock(
            dispenserId,
            operatorId,
            shiftType,
            openingReading + 100
          );
          expect(duplicateResult.success).toBe(false);
          expect(duplicateResult.error).toContain('already an active shift');
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * **Feature: petrol-pump-reconciliation, Property 3: Stock Reading Validation**
   * **Validates: Requirements 1.3, 2.1**
   * 
   * For any stock reading entry, the system should accept only numeric values that are 
   * greater than or equal to the previous reading in the sequence
   */
  test('Property 3: Stock Reading Validation', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          dispenserId: fc.string({ minLength: 1, maxLength: 10 }),
          operatorId: fc.string({ minLength: 1, maxLength: 10 }),
          shiftType: fc.constantFrom(ShiftType.MORNING, ShiftType.EVENING, ShiftType.NIGHT),
          openingReading: fc.float({ min: 0, max: 100000, noNaN: true }),
          closingReading: fc.float({ min: 0, max: 100000, noNaN: true }),
          invalidReading: fc.oneof(
            fc.constant(NaN),
            fc.constant(-1),
            fc.constant(-100)
          )
        }),
        async ({ dispenserId, operatorId, shiftType, openingReading, closingReading, invalidReading }) => {
          // Create a test dispenser
          const dispenser = new Dispenser({
            id: dispenserId,
            dispenser_code: `DISP-${dispenserId}`,
            fuel_type: FuelType.PETROL,
            petrol_pump_id: 'pump-1',
            current_price: 100,
            is_active: true,
            created_at: new Date(),
            updated_at: new Date()
          });
          await dispenserRepository.create(dispenser);

          // Test 1: Valid opening reading should be accepted
          const validOpeningResult = await stockService.createShiftWithOpeningStock(
            dispenserId,
            operatorId,
            shiftType,
            openingReading
          );
          expect(validOpeningResult.success).toBe(true);

          const shiftId = validOpeningResult.shift!.id;

          // Test 2: Invalid readings should be rejected
          const invalidOpeningResult = await stockService.validateStockReading(
            dispenserId,
            invalidReading,
            'opening'
          );
          expect(invalidOpeningResult.isValid).toBe(false);
          expect(invalidOpeningResult.errors.length).toBeGreaterThan(0);

          // Test 3: Closing reading less than opening should be rejected
          const invalidClosingReading = openingReading - 1;
          if (invalidClosingReading >= 0) {
            const invalidClosingResult = await stockService.recordClosingStock(
              shiftId,
              invalidClosingReading
            );
            expect(invalidClosingResult.success).toBe(false);
            expect(invalidClosingResult.error).toContain('greater than or equal to opening reading');
          }

          // Test 4: Valid closing reading (>= opening) should be accepted
          const validClosingReading = Math.max(closingReading, openingReading);
          const validClosingResult = await stockService.recordClosingStock(
            shiftId,
            validClosingReading
          );
          expect(validClosingResult.success).toBe(true);
          expect(validClosingResult.shift!.closing_reading).toBe(validClosingReading);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * **Feature: petrol-pump-reconciliation, Property 6: Mathematical Calculation Consistency**
   * **Validates: Requirements 2.2, 2.5**
   * 
   * For any fuel readings and prices, the calculations (fuel sold = closing - opening, 
   * expected cash = fuel sold × price) should produce mathematically correct results
   */
  test('Property 6: Mathematical Calculation Consistency', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          dispenserId: fc.string({ minLength: 1, maxLength: 10 }),
          operatorId: fc.string({ minLength: 1, maxLength: 10 }),
          shiftType: fc.constantFrom(ShiftType.MORNING, ShiftType.EVENING, ShiftType.NIGHT),
          openingReading: fc.float({ min: 0, max: 50000, noNaN: true }),
          closingReading: fc.float({ min: 0, max: 50000, noNaN: true }),
          fuelPrice: fc.float({ min: 50, max: 200, noNaN: true })
        }),
        async ({ dispenserId, operatorId, shiftType, openingReading, closingReading, fuelPrice }) => {
          // Ensure closing >= opening for valid test
          const validClosingReading = Math.max(closingReading, openingReading);

          // Create a test dispenser with the specified price
          const dispenser = new Dispenser({
            id: dispenserId,
            dispenser_code: `DISP-${dispenserId}`,
            fuel_type: FuelType.PETROL,
            petrol_pump_id: 'pump-1',
            current_price: fuelPrice,
            is_active: true,
            created_at: new Date(),
            updated_at: new Date()
          });
          await dispenserRepository.create(dispenser);

          // Create shift with opening stock
          const createResult = await stockService.createShiftWithOpeningStock(
            dispenserId,
            operatorId,
            shiftType,
            openingReading
          );
          expect(createResult.success).toBe(true);

          const shiftId = createResult.shift!.id;

          // Record closing stock
          const closingResult = await stockService.recordClosingStock(shiftId, validClosingReading);
          expect(closingResult.success).toBe(true);

          // Test mathematical calculations
          const expectedFuelSold = validClosingReading - openingReading;
          const actualFuelSold = stockService.calculateFuelSold(openingReading, validClosingReading);
          
          // Allow for small floating point precision errors
          expect(Math.abs(actualFuelSold - expectedFuelSold)).toBeLessThan(0.001);

          // Test expected cash calculation
          const expectedCash = await stockService.calculateExpectedCash(shiftId);
          const manualExpectedCash = expectedFuelSold * fuelPrice;
          
          // Allow for small floating point precision errors
          expect(Math.abs(expectedCash - manualExpectedCash)).toBeLessThan(0.01);

          // Verify shift object has correct calculated values
          const updatedShift = await shiftRepository.findById(shiftId);
          expect(updatedShift).toBeDefined();
          expect(Math.abs(updatedShift!.fuel_sold! - expectedFuelSold)).toBeLessThan(0.001);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * **Feature: petrol-pump-reconciliation, Property 5: Business Rule Enforcement**
   * **Validates: Requirements 1.5, 2.4**
   * 
   * For any business constraint (duplicate shifts, cash usage requirements), the system should 
   * consistently enforce the rule across all relevant operations
   */
  test('Property 5: Business Rule Enforcement', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          dispenserId: fc.string({ minLength: 1, maxLength: 10 }),
          operatorId: fc.string({ minLength: 1, maxLength: 10 }),
          shiftType: fc.constantFrom(ShiftType.MORNING, ShiftType.EVENING, ShiftType.NIGHT),
          openingReading: fc.float({ min: 0, max: 100000, noNaN: true })
        }),
        async ({ dispenserId, operatorId, shiftType, openingReading }) => {
          // Create a test dispenser
          const dispenser = new Dispenser({
            id: dispenserId,
            dispenser_code: `DISP-${dispenserId}`,
            fuel_type: FuelType.PETROL,
            petrol_pump_id: 'pump-1',
            current_price: 100,
            is_active: true,
            created_at: new Date(),
            updated_at: new Date()
          });
          await dispenserRepository.create(dispenser);

          // Test 1: First shift creation should succeed
          const firstShiftResult = await stockService.createShiftWithOpeningStock(
            dispenserId,
            operatorId,
            shiftType,
            openingReading
          );
          expect(firstShiftResult.success).toBe(true);

          // Test 2: Duplicate shift creation should be rejected (business rule enforcement)
          const duplicateShiftResult = await stockService.createShiftWithOpeningStock(
            dispenserId,
            operatorId,
            shiftType,
            openingReading + 100
          );
          expect(duplicateShiftResult.success).toBe(false);
          expect(duplicateShiftResult.error).toContain('already an active shift');

          // Test 3: Operations on inactive dispenser should be rejected
          const inactiveDispenser = new Dispenser({
            id: dispenserId + '_inactive',
            dispenser_code: `DISP-${dispenserId}_inactive`,
            fuel_type: FuelType.PETROL,
            petrol_pump_id: 'pump-1',
            current_price: 100,
            is_active: false, // Inactive dispenser
            created_at: new Date(),
            updated_at: new Date()
          });
          await dispenserRepository.create(inactiveDispenser);

          const inactiveDispenserResult = await stockService.createShiftWithOpeningStock(
            dispenserId + '_inactive',
            operatorId,
            shiftType,
            openingReading
          );
          expect(inactiveDispenserResult.success).toBe(false);
          expect(inactiveDispenserResult.error).toContain('not found or inactive');

          // Test 4: Operations on non-existent dispenser should be rejected
          const nonExistentResult = await stockService.createShiftWithOpeningStock(
            'non-existent-dispenser',
            operatorId,
            shiftType,
            openingReading
          );
          expect(nonExistentResult.success).toBe(false);
          expect(nonExistentResult.error).toContain('not found or inactive');
        }
      ),
      { numRuns: 100 }
    );
  });
});