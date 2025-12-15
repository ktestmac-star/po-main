import * as fc from 'fast-check';
import { ConfigurationService } from '../ConfigurationService';
import { 
  FuelType, 
  ShiftType, 
  DispenserConfiguration, 
  ShiftTiming, 
  SystemParameter,
  ConfigurationUpdateRequest
} from '../../types';
import { DispenserRepository } from '../../repositories/DispenserRepository';
import { ShiftRepository } from '../../repositories/ShiftRepository';
import { AuditLogRepository } from '../../repositories/AuditLogRepository';

/**
 * **Feature: petrol-pump-reconciliation, Property 13: Configuration Validation**
 * **Validates: Requirements 5.2, 5.3, 5.4**
 * 
 * Property: For any system configuration change (dispensers, timings, prices), the system should 
 * validate the change and apply it without affecting existing active operations
 */

describe('ConfigurationService Property Tests', () => {
  let configService: ConfigurationService;
  let dispenserRepository: DispenserRepository;
  let shiftRepository: ShiftRepository;
  let auditLogRepository: AuditLogRepository;

  beforeEach(() => {
    dispenserRepository = new DispenserRepository();
    shiftRepository = new ShiftRepository();
    auditLogRepository = new AuditLogRepository();
    configService = new ConfigurationService(dispenserRepository, shiftRepository, auditLogRepository);
  });

  describe('Property 13: Configuration Validation', () => {
    
    // Arbitraries for generating test data
    const petrolPumpIdArbitrary = fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0);
    const userIdArbitrary = fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0);
    
    const validDispenserCodeArbitrary = fc.string({ minLength: 2, maxLength: 10 })
      .filter(s => /^[A-Za-z0-9]{2,10}$/.test(s));
    
    const fuelTypeArbitrary = fc.constantFrom(...Object.values(FuelType));
    const shiftTypeArbitrary = fc.constantFrom(...Object.values(ShiftType));
    
    const validTimeArbitrary = fc.record({
      hours: fc.integer({ min: 0, max: 23 }),
      minutes: fc.integer({ min: 0, max: 59 })
    }).map(({ hours, minutes }) => 
      `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`
    );
    
    const validPriceArbitrary = fc.float({ min: 0.01, max: 1000, noNaN: true });
    
    const parameterTypeArbitrary = fc.constantFrom('STRING', 'NUMBER', 'BOOLEAN', 'JSON');

    it('should validate and accept valid dispenser configurations', async () => {
      await fc.assert(
        fc.asyncProperty(
          petrolPumpIdArbitrary,
          validDispenserCodeArbitrary,
          fuelTypeArbitrary,
          async (petrolPumpId: string, dispenserCode: string, fuelType: FuelType) => {
            const config = {
              dispenser_code: dispenserCode,
              fuel_type: fuelType,
              petrol_pump_id: petrolPumpId,
              is_active: true
            };

            // Valid configuration should be accepted
            const result = await configService.createDispenserConfiguration(config);
            
            expect(result).toBeDefined();
            expect(result.id).toBeDefined();
            expect(result.dispenser_code).toBe(dispenserCode);
            expect(result.fuel_type).toBe(fuelType);
            expect(result.petrol_pump_id).toBe(petrolPumpId);
            expect(result.is_active).toBe(true);
            expect(result.created_at).toBeInstanceOf(Date);
            expect(result.updated_at).toBeInstanceOf(Date);

            // Should be retrievable
            const configs = await configService.getDispenserConfigurations(petrolPumpId);
            expect(configs.some(c => c.id === result.id)).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should reject invalid dispenser configurations consistently', async () => {
      const invalidDispenserConfigArbitrary = fc.oneof(
        // Invalid dispenser code (empty)
        fc.record({
          dispenser_code: fc.constant(''),
          fuel_type: fuelTypeArbitrary,
          petrol_pump_id: petrolPumpIdArbitrary,
          is_active: fc.boolean()
        }),
        // Invalid dispenser code (too short)
        fc.record({
          dispenser_code: fc.string({ minLength: 1, maxLength: 1 }),
          fuel_type: fuelTypeArbitrary,
          petrol_pump_id: petrolPumpIdArbitrary,
          is_active: fc.boolean()
        }),
        // Invalid dispenser code (too long)
        fc.record({
          dispenser_code: fc.string({ minLength: 11, maxLength: 20 }),
          fuel_type: fuelTypeArbitrary,
          petrol_pump_id: petrolPumpIdArbitrary,
          is_active: fc.boolean()
        }),
        // Invalid dispenser code (special characters)
        fc.record({
          dispenser_code: fc.constant('D1@#'),
          fuel_type: fuelTypeArbitrary,
          petrol_pump_id: petrolPumpIdArbitrary,
          is_active: fc.boolean()
        }),
        // Empty petrol pump ID
        fc.record({
          dispenser_code: validDispenserCodeArbitrary,
          fuel_type: fuelTypeArbitrary,
          petrol_pump_id: fc.constant(''),
          is_active: fc.boolean()
        })
      );

      await fc.assert(
        fc.asyncProperty(
          invalidDispenserConfigArbitrary,
          async (config: any) => {
            // Invalid configuration should be rejected
            await expect(configService.createDispenserConfiguration(config))
              .rejects.toThrow(/validation failed/i);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should validate and accept valid shift timings', async () => {
      await fc.assert(
        fc.asyncProperty(
          petrolPumpIdArbitrary,
          shiftTypeArbitrary,
          validTimeArbitrary,
          validTimeArbitrary,
          async (petrolPumpId: string, shiftType: ShiftType, startTime: string, endTime: string) => {
            // Ensure start and end times are different
            fc.pre(startTime !== endTime);

            const timing = {
              shift_type: shiftType,
              start_time: startTime,
              end_time: endTime,
              petrol_pump_id: petrolPumpId,
              is_active: true
            };

            // Valid timing should be accepted
            const result = await configService.createShiftTiming(timing);
            
            expect(result).toBeDefined();
            expect(result.id).toBeDefined();
            expect(result.shift_type).toBe(shiftType);
            expect(result.start_time).toBe(startTime);
            expect(result.end_time).toBe(endTime);
            expect(result.petrol_pump_id).toBe(petrolPumpId);
            expect(result.is_active).toBe(true);
            expect(result.created_at).toBeInstanceOf(Date);
            expect(result.updated_at).toBeInstanceOf(Date);

            // Should be retrievable
            const timings = await configService.getShiftTimings(petrolPumpId);
            expect(timings.some(t => t.id === result.id)).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should reject invalid shift timings consistently', async () => {
      const invalidShiftTimingArbitrary = fc.oneof(
        // Invalid time format
        fc.record({
          shift_type: shiftTypeArbitrary,
          start_time: fc.constant('25:00'), // Invalid hour
          end_time: validTimeArbitrary,
          petrol_pump_id: petrolPumpIdArbitrary,
          is_active: fc.boolean()
        }),
        // Invalid time format
        fc.record({
          shift_type: shiftTypeArbitrary,
          start_time: validTimeArbitrary,
          end_time: fc.constant('12:60'), // Invalid minutes
          petrol_pump_id: petrolPumpIdArbitrary,
          is_active: fc.boolean()
        }),
        // Same start and end time
        fc.record({
          shift_type: shiftTypeArbitrary,
          start_time: fc.constant('09:00'),
          end_time: fc.constant('09:00'),
          petrol_pump_id: petrolPumpIdArbitrary,
          is_active: fc.boolean()
        }),
        // Empty petrol pump ID
        fc.record({
          shift_type: shiftTypeArbitrary,
          start_time: validTimeArbitrary,
          end_time: validTimeArbitrary,
          petrol_pump_id: fc.constant(''),
          is_active: fc.boolean()
        })
      );

      await fc.assert(
        fc.asyncProperty(
          invalidShiftTimingArbitrary,
          async (timing: any) => {
            // Invalid timing should be rejected
            await expect(configService.createShiftTiming(timing))
              .rejects.toThrow(/validation failed/i);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should validate and accept valid fuel price updates', async () => {
      await fc.assert(
        fc.asyncProperty(
          petrolPumpIdArbitrary,
          fuelTypeArbitrary,
          validPriceArbitrary,
          userIdArbitrary,
          async (petrolPumpId: string, fuelType: FuelType, price: number, userId: string) => {
            // Valid price update should be accepted
            const result = await configService.updateFuelPrice(petrolPumpId, fuelType, price, userId);
            
            expect(result).toBeDefined();
            expect(result.id).toBeDefined();
            expect(result.fuel_type).toBe(fuelType);
            expect(result.price).toBe(price);
            expect(result.petrol_pump_id).toBe(petrolPumpId);
            expect(result.created_by).toBe(userId);
            expect(result.effective_date).toBeInstanceOf(Date);
            expect(result.created_at).toBeInstanceOf(Date);

            // Should be retrievable as current price
            const currentPrice = await configService.getCurrentFuelPrice(petrolPumpId, fuelType);
            expect(currentPrice).toBe(price);

            // Should be in price history
            const history = await configService.getFuelPriceHistory(petrolPumpId, fuelType);
            expect(history.some(h => h.id === result.id)).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should reject invalid fuel prices consistently', async () => {
      const invalidPriceArbitrary = fc.oneof(
        fc.constant(0),
        fc.constant(-1),
        fc.float({ min: -1000, max: 0 })
      );

      await fc.assert(
        fc.asyncProperty(
          petrolPumpIdArbitrary,
          fuelTypeArbitrary,
          invalidPriceArbitrary,
          userIdArbitrary,
          async (petrolPumpId: string, fuelType: FuelType, price: number, userId: string) => {
            // Invalid price should be rejected
            await expect(configService.updateFuelPrice(petrolPumpId, fuelType, price, userId))
              .rejects.toThrow(/price must be greater than zero/i);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should validate and accept valid system parameters', async () => {
      await fc.assert(
        fc.asyncProperty(
          petrolPumpIdArbitrary,
          fc.string({ minLength: 1, maxLength: 50 }).filter(s => s.trim().length > 0),
          parameterTypeArbitrary,
          fc.string({ minLength: 1, maxLength: 100 }),
          async (petrolPumpId: string, paramName: string, paramType: 'STRING' | 'NUMBER' | 'BOOLEAN' | 'JSON', description: string) => {
            // Generate valid value based on type
            let paramValue: string;
            switch (paramType) {
              case 'NUMBER':
                paramValue = fc.sample(fc.float())[0].toString();
                break;
              case 'BOOLEAN':
                paramValue = fc.sample(fc.boolean())[0].toString();
                break;
              case 'JSON':
                paramValue = JSON.stringify({ test: 'value' });
                break;
              default:
                paramValue = fc.sample(fc.string())[0];
            }

            // Valid parameter should be accepted
            const result = await configService.setSystemParameter(petrolPumpId, paramName, paramValue, paramType, description);
            
            expect(result).toBeDefined();
            expect(result.id).toBeDefined();
            expect(result.parameter_name).toBe(paramName);
            expect(result.parameter_value).toBe(paramValue);
            expect(result.parameter_type).toBe(paramType);
            expect(result.description).toBe(description);
            expect(result.petrol_pump_id).toBe(petrolPumpId);
            expect(result.created_at).toBeInstanceOf(Date);
            expect(result.updated_at).toBeInstanceOf(Date);

            // Should be retrievable
            const retrieved = await configService.getSystemParameter(petrolPumpId, paramName);
            expect(retrieved).toEqual(result);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should reject invalid system parameters consistently', async () => {
      const invalidParameterArbitrary = fc.oneof(
        // Empty parameter name
        fc.record({
          name: fc.constant(''),
          value: fc.string(),
          type: parameterTypeArbitrary
        }),
        // Invalid NUMBER value
        fc.record({
          name: fc.string({ minLength: 1 }),
          value: fc.constant('not-a-number'),
          type: fc.constant('NUMBER' as const)
        }),
        // Invalid BOOLEAN value
        fc.record({
          name: fc.string({ minLength: 1 }),
          value: fc.constant('not-boolean'),
          type: fc.constant('BOOLEAN' as const)
        }),
        // Invalid JSON value
        fc.record({
          name: fc.string({ minLength: 1 }),
          value: fc.constant('invalid json {'),
          type: fc.constant('JSON' as const)
        })
      );

      await fc.assert(
        fc.asyncProperty(
          petrolPumpIdArbitrary,
          invalidParameterArbitrary,
          async (petrolPumpId: string, param: any) => {
            // Invalid parameter should be rejected
            await expect(configService.setSystemParameter(petrolPumpId, param.name, param.value, param.type))
              .rejects.toThrow(/validation failed/i);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should prevent duplicate dispenser codes within the same petrol pump', async () => {
      await fc.assert(
        fc.asyncProperty(
          petrolPumpIdArbitrary,
          validDispenserCodeArbitrary,
          fuelTypeArbitrary,
          async (petrolPumpId: string, dispenserCode: string, fuelType: FuelType) => {
            const config = {
              dispenser_code: dispenserCode,
              fuel_type: fuelType,
              petrol_pump_id: petrolPumpId,
              is_active: true
            };

            // First configuration should succeed
            const first = await configService.createDispenserConfiguration(config);
            expect(first).toBeDefined();

            // Second configuration with same code should fail
            await expect(configService.createDispenserConfiguration(config))
              .rejects.toThrow(/already exists/i);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('should maintain historical fuel price data when updating prices', async () => {
      await fc.assert(
        fc.asyncProperty(
          petrolPumpIdArbitrary,
          fuelTypeArbitrary,
          fc.array(validPriceArbitrary, { minLength: 2, maxLength: 5 }),
          userIdArbitrary,
          async (petrolPumpId: string, fuelType: FuelType, prices: number[], userId: string) => {
            const priceUpdates: any[] = [];

            // Update prices sequentially
            for (const price of prices) {
              const result = await configService.updateFuelPrice(petrolPumpId, fuelType, price, userId);
              priceUpdates.push(result);
              
              // Current price should always be the latest
              const currentPrice = await configService.getCurrentFuelPrice(petrolPumpId, fuelType);
              expect(currentPrice).toBe(price);
            }

            // All price updates should be preserved in history
            const history = await configService.getFuelPriceHistory(petrolPumpId, fuelType);
            expect(history.length).toBe(prices.length);

            // History should contain all prices
            for (const priceUpdate of priceUpdates) {
              expect(history.some(h => h.id === priceUpdate.id)).toBe(true);
            }

            // Most recent price should be the current price
            const sortedHistory = history.sort((a, b) => b.effective_date.getTime() - a.effective_date.getTime());
            expect(sortedHistory[0].price).toBe(prices[prices.length - 1]);
          }
        ),
        { numRuns: 50 } // Fewer runs due to complexity
      );
    });

    it('should validate configuration updates without affecting existing operations', async () => {
      await fc.assert(
        fc.asyncProperty(
          petrolPumpIdArbitrary,
          userIdArbitrary,
          validDispenserCodeArbitrary,
          fuelTypeArbitrary,
          validPriceArbitrary,
          async (petrolPumpId: string, userId: string, dispenserCode: string, fuelType: FuelType, newPrice: number) => {
            // Create initial configuration
            const initialConfig = await configService.createDispenserConfiguration({
              dispenser_code: dispenserCode,
              fuel_type: fuelType,
              petrol_pump_id: petrolPumpId,
              is_active: true
            });

            const initialPrice = await configService.updateFuelPrice(petrolPumpId, fuelType, 50.0, userId);

            // Bulk update configuration
            const updateRequest: ConfigurationUpdateRequest = {
              dispenser_configurations: [{
                ...initialConfig,
                is_active: false // Deactivate dispenser
              }],
              fuel_prices: [{
                fuel_type: fuelType,
                price: newPrice
              }],
              system_parameters: [{
                name: 'test_param',
                value: 'test_value',
                type: 'STRING'
              }]
            };

            // Update should succeed
            await expect(configService.updateConfiguration(petrolPumpId, updateRequest, userId))
              .resolves.not.toThrow();

            // Verify updates were applied
            const updatedConfigs = await configService.getDispenserConfigurations(petrolPumpId);
            const updatedConfig = updatedConfigs.find(c => c.id === initialConfig.id);
            expect(updatedConfig?.is_active).toBe(false);

            const currentPrice = await configService.getCurrentFuelPrice(petrolPumpId, fuelType);
            expect(currentPrice).toBe(newPrice);

            const parameter = await configService.getSystemParameter(petrolPumpId, 'test_param');
            expect(parameter?.parameter_value).toBe('test_value');

            // Historical data should be preserved
            const priceHistory = await configService.getFuelPriceHistory(petrolPumpId, fuelType);
            expect(priceHistory.length).toBe(2); // Initial + updated price
            expect(priceHistory.some(p => p.id === initialPrice.id)).toBe(true);
          }
        ),
        { numRuns: 50 } // Fewer runs due to complexity
      );
    });
  });
});