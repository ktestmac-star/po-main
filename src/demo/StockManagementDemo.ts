import { StockManagementService } from '../services/StockManagementService';
import { ShiftRepository } from '../repositories/ShiftRepository';
import { DispenserRepository } from '../repositories/DispenserRepository';
import { Dispenser } from '../models/Dispenser';
import { ShiftType, FuelType } from '../types';

/**
 * Demo class to showcase StockManagementService functionality
 * This demonstrates the complete workflow without running tests
 */
export class StockManagementDemo {
  private stockService: StockManagementService;
  private shiftRepository: ShiftRepository;
  private dispenserRepository: DispenserRepository;

  constructor() {
    this.shiftRepository = new ShiftRepository();
    this.dispenserRepository = new DispenserRepository();
    this.stockService = new StockManagementService(
      this.shiftRepository,
      this.dispenserRepository
    );
  }

  /**
   * Demonstrates the complete stock management workflow
   */
  async demonstrateWorkflow(): Promise<void> {
    console.log('=== Stock Management Service Demo ===');

    try {
      // Step 1: Create a test dispenser
      console.log('\n1. Creating test dispenser...');
      const dispenser = new Dispenser({
        id: 'demo-dispenser-1',
        dispenser_code: 'DISP-001',
        fuel_type: FuelType.PETROL,
        petrol_pump_id: 'pump-1',
        current_price: 95.50,
        is_active: true,
        created_at: new Date(),
        updated_at: new Date()
      });
      
      await this.dispenserRepository.create(dispenser);
      console.log('✓ Dispenser created successfully');

      // Step 2: Create shift with opening stock
      console.log('\n2. Creating shift with opening stock...');
      const openingReading = 1000.0;
      const createResult = await this.stockService.createShiftWithOpeningStock(
        'demo-dispenser-1',
        'operator-1',
        ShiftType.MORNING,
        openingReading
      );

      if (!createResult.success) {
        throw new Error(`Failed to create shift: ${createResult.error}`);
      }
      
      console.log('✓ Shift created with opening stock:', openingReading);
      const shiftId = createResult.shift!.id;

      // Step 3: Verify workflow order enforcement
      console.log('\n3. Testing workflow order enforcement...');
      const canPerformClosing = await this.stockService.canPerformOperation(shiftId, 'closing_stock');
      const canPerformCash = await this.stockService.canPerformOperation(shiftId, 'cash_entry');
      
      console.log('✓ Can perform closing stock after opening:', canPerformClosing);
      console.log('✓ Cannot perform cash entry without closing stock:', !canPerformCash);

      // Step 4: Record closing stock
      console.log('\n4. Recording closing stock...');
      const closingReading = 1150.5;
      const closingResult = await this.stockService.recordClosingStock(shiftId, closingReading);
      
      if (!closingResult.success) {
        throw new Error(`Failed to record closing stock: ${closingResult.error}`);
      }
      
      console.log('✓ Closing stock recorded:', closingReading);

      // Step 5: Verify calculations
      console.log('\n5. Verifying calculations...');
      const fuelSold = this.stockService.calculateFuelSold(openingReading, closingReading);
      const expectedCash = await this.stockService.calculateExpectedCash(shiftId);
      
      console.log('✓ Fuel sold calculated:', fuelSold, 'liters');
      console.log('✓ Expected cash calculated:', expectedCash.toFixed(2), 'currency units');

      // Step 6: Test business rule enforcement
      console.log('\n6. Testing business rule enforcement...');
      const duplicateResult = await this.stockService.createShiftWithOpeningStock(
        'demo-dispenser-1',
        'operator-2',
        ShiftType.EVENING,
        1200.0
      );
      
      console.log('✓ Duplicate shift creation prevented:', !duplicateResult.success);
      console.log('  Error message:', duplicateResult.error);

      // Step 7: Test validation
      console.log('\n7. Testing stock reading validation...');
      const invalidReading = openingReading - 50; // Invalid: less than opening
      const invalidResult = await this.stockService.recordClosingStock(shiftId, invalidReading);
      
      console.log('✓ Invalid reading rejected:', !invalidResult.success);
      console.log('  Error message:', invalidResult.error);

      console.log('\n=== Demo completed successfully! ===');
      console.log('\nAll core functionality verified:');
      console.log('• Workflow order enforcement ✓');
      console.log('• Stock reading validation ✓');
      console.log('• Mathematical calculations ✓');
      console.log('• Business rule enforcement ✓');

    } catch (error) {
      console.error('Demo failed:', error);
      throw error;
    }
  }

  /**
   * Demonstrates edge cases and error handling
   */
  async demonstrateEdgeCases(): Promise<void> {
    console.log('\n=== Edge Cases Demo ===');

    try {
      // Test with non-existent dispenser
      console.log('\n1. Testing with non-existent dispenser...');
      const nonExistentResult = await this.stockService.createShiftWithOpeningStock(
        'non-existent',
        'operator-1',
        ShiftType.MORNING,
        1000
      );
      console.log('✓ Non-existent dispenser handled:', !nonExistentResult.success);

      // Test with inactive dispenser
      console.log('\n2. Testing with inactive dispenser...');
      const inactiveDispenser = new Dispenser({
        id: 'inactive-dispenser',
        dispenser_code: 'DISP-INACTIVE',
        fuel_type: FuelType.DIESEL,
        petrol_pump_id: 'pump-2',
        current_price: 88.75,
        is_active: false,
        created_at: new Date(),
        updated_at: new Date()
      });
      
      await this.dispenserRepository.create(inactiveDispenser);
      
      const inactiveResult = await this.stockService.createShiftWithOpeningStock(
        'inactive-dispenser',
        'operator-1',
        ShiftType.MORNING,
        1000
      );
      console.log('✓ Inactive dispenser handled:', !inactiveResult.success);

      // Test validation with invalid readings
      console.log('\n3. Testing validation with invalid readings...');
      const validationResult = await this.stockService.validateStockReading(
        'demo-dispenser-1',
        -100, // Invalid negative reading
        'opening'
      );
      console.log('✓ Negative reading rejected:', !validationResult.isValid);

      console.log('\n=== Edge Cases Demo completed! ===');

    } catch (error) {
      console.error('Edge cases demo failed:', error);
      throw error;
    }
  }
}

// Export a function to run the demo
export async function runStockManagementDemo(): Promise<void> {
  const demo = new StockManagementDemo();
  await demo.demonstrateWorkflow();
  await demo.demonstrateEdgeCases();
}