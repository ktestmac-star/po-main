import * as fc from 'fast-check';
import { CashReconciliationService } from '../CashReconciliationService';
import { StockManagementService } from '../StockManagementService';
import { ShiftRepository } from '../../repositories/ShiftRepository';
import { DispenserRepository } from '../../repositories/DispenserRepository';
import { Dispenser } from '../../models/Dispenser';
import { ShiftType, FuelType, ShiftStatus } from '../../types';

describe('CashReconciliationService Property Tests', () => {
  let cashService: CashReconciliationService;
  let stockService: StockManagementService;
  let shiftRepository: ShiftRepository;
  let dispenserRepository: DispenserRepository;

  beforeEach(() => {
    shiftRepository = new ShiftRepository();
    dispenserRepository = new DispenserRepository();
    cashService = new CashReconciliationService(shiftRepository, dispenserRepository);
    stockService = new StockManagementService(shiftRepository, dispenserRepository);
  });

  /**
   * **Feature: petrol-pump-reconciliation, Property 7: Data Storage Separation**
   * **Validates: Requirements 2.3**
   * 
   * For any cash transaction entry, cash amounts and digital payment amounts should be 
   * stored in distinct fields and retrievable separately
   */
  test('Property 7: Data Storage Separation', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          dispenserId: fc.string({ minLength: 1, maxLength: 10 }),
          operatorId: fc.string({ minLength: 1, maxLength: 10 }),
          shiftType: fc.constantFrom(ShiftType.MORNING, ShiftType.EVENING, ShiftType.NIGHT),
          openingReading: fc.float({ min: 0, max: 50000, noNaN: true }),
          closingReading: fc.float({ min: 0, max: 50000, noNaN: true }),
          fuelPrice: fc.float({ min: 50, max: 200, noNaN: true }),
          actualCash: fc.float({ min: 0, max: 10000, noNaN: true }),
          digitalPayments: fc.float({ min: 0, max: 10000, noNaN: true }),
          cashUsed: fc.float({ min: 0, max: 1000, noNaN: true }),
          cashUsageReason: fc.string({ minLength: 5, maxLength: 50 })
        }),
        async ({ 
          dispenserId, 
          operatorId, 
          shiftType, 
          openingReading, 
          closingReading, 
          fuelPrice,
          actualCash,
          digitalPayments,
          cashUsed,
          cashUsageReason
        }) => {
          // Ensure closing >= opening for valid test
          const validClosingReading = Math.max(closingReading, openingReading);

          // Create a test dispenser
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

          // Create shift with opening and closing stock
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

          // Record cash entry with separate cash and digital payment amounts
          const cashEntryResult = await cashService.recordCashEntry(shiftId, {
            actual_cash: actualCash,
            digital_payments: digitalPayments,
            cash_used: cashUsed,
            cash_usage_reason: cashUsageReason
          });

          expect(cashEntryResult.success).toBe(true);
          expect(cashEntryResult.reconciliation).toBeDefined();

          // Test 1: Cash and digital payments should be stored in distinct fields
          const reconciliation = cashEntryResult.reconciliation!;
          expect(reconciliation.actual_cash).toBe(actualCash);
          expect(reconciliation.digital_payments).toBe(digitalPayments);

          // Test 2: Values should be retrievable separately from the shift record
          const updatedShift = await shiftRepository.findById(shiftId);
          expect(updatedShift).toBeDefined();
          expect(updatedShift!.actual_cash).toBe(actualCash);
          expect(updatedShift!.digital_payments).toBe(digitalPayments);

          // Test 3: Cash and digital payments should remain distinct (not combined)
          expect(updatedShift!.actual_cash).not.toBe(actualCash + digitalPayments);
          expect(updatedShift!.digital_payments).not.toBe(actualCash + digitalPayments);

          // Test 4: Reconciliation should be retrievable with separate values
          const retrievedReconciliation = await cashService.getCashReconciliation(shiftId);
          expect(retrievedReconciliation).toBeDefined();
          expect(retrievedReconciliation!.actual_cash).toBe(actualCash);
          expect(retrievedReconciliation!.digital_payments).toBe(digitalPayments);

          // Test 5: Cash used should also be stored separately
          expect(retrievedReconciliation!.cash_used).toBe(cashUsed);
          expect(updatedShift!.cash_used).toBe(cashUsed);

          // Test 6: Verify that the fields are truly independent
          // If we update one field, others should remain unchanged
          const newCashAmount = actualCash + 100;
          await shiftRepository.updateCashInfo(
            shiftId,
            newCashAmount,
            digitalPayments, // Keep digital payments same
            cashUsed,
            cashUsageReason
          );

          const reUpdatedShift = await shiftRepository.findById(shiftId);
          expect(reUpdatedShift!.actual_cash).toBe(newCashAmount);
          expect(reUpdatedShift!.digital_payments).toBe(digitalPayments); // Should remain unchanged
          expect(reUpdatedShift!.cash_used).toBe(cashUsed); // Should remain unchanged
        }
      ),
      { numRuns: 100 }
    );
  });
});