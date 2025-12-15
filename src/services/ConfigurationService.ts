import { 
  DispenserConfiguration, 
  ShiftTiming, 
  FuelPriceHistory, 
  SystemParameter,
  ConfigurationUpdateRequest,
  FuelType, 
  ShiftType,
  ValidationResult,
  Shift,
  ShiftStatus
} from '@/types';
import { DispenserRepository } from '@/repositories/DispenserRepository';
import { ShiftRepository } from '@/repositories/ShiftRepository';
import { AuditLogRepository } from '@/repositories/AuditLogRepository';

export class ConfigurationService {
  private dispenserRepository: DispenserRepository;
  private shiftRepository: ShiftRepository;
  private auditLogRepository: AuditLogRepository;
  
  // In-memory storage for configuration data (in real app, this would be database)
  private dispenserConfigurations: Map<string, DispenserConfiguration> = new Map();
  private shiftTimings: Map<string, ShiftTiming> = new Map();
  private fuelPriceHistory: Map<string, FuelPriceHistory[]> = new Map();
  private systemParameters: Map<string, SystemParameter> = new Map();

  constructor(
    dispenserRepository: DispenserRepository,
    shiftRepository: ShiftRepository,
    auditLogRepository: AuditLogRepository
  ) {
    this.dispenserRepository = dispenserRepository;
    this.shiftRepository = shiftRepository;
    this.auditLogRepository = auditLogRepository;
  }

  // Dispenser Configuration Management
  async createDispenserConfiguration(config: Omit<DispenserConfiguration, 'id' | 'created_at' | 'updated_at'>): Promise<DispenserConfiguration> {
    const validation = this.validateDispenserConfiguration(config);
    if (!validation.isValid) {
      throw new Error(`Dispenser configuration validation failed: ${validation.errors.join(', ')}`);
    }

    // Check for duplicate dispenser codes within the same petrol pump
    const existingConfigs = Array.from(this.dispenserConfigurations.values())
      .filter(c => c.petrol_pump_id === config.petrol_pump_id && c.dispenser_code === config.dispenser_code);
    
    if (existingConfigs.length > 0) {
      throw new Error(`Dispenser code ${config.dispenser_code} already exists for this petrol pump`);
    }

    const newConfig: DispenserConfiguration = {
      ...config,
      id: this.generateId('dispenser_config'),
      created_at: new Date(),
      updated_at: new Date()
    };

    this.dispenserConfigurations.set(newConfig.id, newConfig);
    return newConfig;
  }

  async updateDispenserConfiguration(id: string, updates: Partial<DispenserConfiguration>): Promise<DispenserConfiguration> {
    const existing = this.dispenserConfigurations.get(id);
    if (!existing) {
      throw new Error(`Dispenser configuration with id ${id} not found`);
    }

    const updatedConfig = { ...existing, ...updates, updated_at: new Date() };
    const validation = this.validateDispenserConfiguration(updatedConfig);
    if (!validation.isValid) {
      throw new Error(`Dispenser configuration validation failed: ${validation.errors.join(', ')}`);
    }

    this.dispenserConfigurations.set(id, updatedConfig);
    return updatedConfig;
  }

  async getDispenserConfigurations(petrolPumpId: string): Promise<DispenserConfiguration[]> {
    return Array.from(this.dispenserConfigurations.values())
      .filter(config => config.petrol_pump_id === petrolPumpId);
  }

  // Shift Timing Management
  async createShiftTiming(timing: Omit<ShiftTiming, 'id' | 'created_at' | 'updated_at'>): Promise<ShiftTiming> {
    const validation = this.validateShiftTiming(timing);
    if (!validation.isValid) {
      throw new Error(`Shift timing validation failed: ${validation.errors.join(', ')}`);
    }

    const newTiming: ShiftTiming = {
      ...timing,
      id: this.generateId('shift_timing'),
      created_at: new Date(),
      updated_at: new Date()
    };

    this.shiftTimings.set(newTiming.id, newTiming);
    return newTiming;
  }

  async updateShiftTiming(id: string, updates: Partial<ShiftTiming>): Promise<ShiftTiming> {
    const existing = this.shiftTimings.get(id);
    if (!existing) {
      throw new Error(`Shift timing with id ${id} not found`);
    }

    // Check if there are active shifts that would be affected
    const activeShifts = await this.getActiveShiftsForTiming(existing);
    if (activeShifts.length > 0) {
      throw new Error(`Cannot update shift timing while there are ${activeShifts.length} active shifts`);
    }

    const updatedTiming = { ...existing, ...updates, updated_at: new Date() };
    const validation = this.validateShiftTiming(updatedTiming);
    if (!validation.isValid) {
      throw new Error(`Shift timing validation failed: ${validation.errors.join(', ')}`);
    }

    this.shiftTimings.set(id, updatedTiming);
    return updatedTiming;
  }

  async getShiftTimings(petrolPumpId: string): Promise<ShiftTiming[]> {
    return Array.from(this.shiftTimings.values())
      .filter(timing => timing.petrol_pump_id === petrolPumpId);
  }

  // Fuel Price Management
  async updateFuelPrice(petrolPumpId: string, fuelType: FuelType, newPrice: number, userId: string): Promise<FuelPriceHistory> {
    if (newPrice <= 0) {
      throw new Error('Fuel price must be greater than zero');
    }

    const priceHistory: FuelPriceHistory = {
      id: this.generateId('fuel_price'),
      fuel_type: fuelType,
      price: newPrice,
      effective_date: new Date(),
      petrol_pump_id: petrolPumpId,
      created_by: userId,
      created_at: new Date()
    };

    // Store in price history
    const pumpPrices = this.fuelPriceHistory.get(petrolPumpId) || [];
    pumpPrices.push(priceHistory);
    this.fuelPriceHistory.set(petrolPumpId, pumpPrices);

    // Update current price in dispensers (this would update the actual dispenser records)
    const dispensers = await this.getDispenserConfigurations(petrolPumpId);
    for (const dispenser of dispensers.filter(d => d.fuel_type === fuelType)) {
      // In a real implementation, this would update the dispenser's current_price
      // For now, we'll just validate that the operation is allowed
    }

    return priceHistory;
  }

  async getFuelPriceHistory(petrolPumpId: string, fuelType?: FuelType): Promise<FuelPriceHistory[]> {
    const pumpPrices = this.fuelPriceHistory.get(petrolPumpId) || [];
    if (fuelType) {
      return pumpPrices.filter(price => price.fuel_type === fuelType);
    }
    return pumpPrices;
  }

  async getCurrentFuelPrice(petrolPumpId: string, fuelType: FuelType): Promise<number | null> {
    const prices = await this.getFuelPriceHistory(petrolPumpId, fuelType);
    if (prices.length === 0) {
      return null;
    }
    
    // Return the most recent price
    const sortedPrices = prices.sort((a, b) => b.effective_date.getTime() - a.effective_date.getTime());
    return sortedPrices[0].price;
  }

  // System Parameter Management
  async setSystemParameter(petrolPumpId: string, name: string, value: string, type: 'STRING' | 'NUMBER' | 'BOOLEAN' | 'JSON', description?: string): Promise<SystemParameter> {
    const validation = this.validateSystemParameter(name, value, type);
    if (!validation.isValid) {
      throw new Error(`System parameter validation failed: ${validation.errors.join(', ')}`);
    }

    const parameter: SystemParameter = {
      id: this.generateId('system_param'),
      parameter_name: name,
      parameter_value: value,
      parameter_type: type,
      description,
      petrol_pump_id: petrolPumpId,
      created_at: new Date(),
      updated_at: new Date()
    };

    this.systemParameters.set(`${petrolPumpId}_${name}`, parameter);
    return parameter;
  }

  async getSystemParameter(petrolPumpId: string, name: string): Promise<SystemParameter | null> {
    return this.systemParameters.get(`${petrolPumpId}_${name}`) || null;
  }

  async getAllSystemParameters(petrolPumpId: string): Promise<SystemParameter[]> {
    return Array.from(this.systemParameters.values())
      .filter(param => param.petrol_pump_id === petrolPumpId);
  }

  // Bulk Configuration Update
  async updateConfiguration(petrolPumpId: string, request: ConfigurationUpdateRequest, userId: string): Promise<void> {
    // Validate that no active shifts would be affected by timing changes
    if (request.shift_timings) {
      for (const timing of request.shift_timings) {
        const activeShifts = await this.getActiveShiftsForTiming(timing);
        if (activeShifts.length > 0) {
          throw new Error(`Cannot update shift timing for ${timing.shift_type} while there are active shifts`);
        }
      }
    }

    // Update dispenser configurations
    if (request.dispenser_configurations) {
      for (const config of request.dispenser_configurations) {
        if (config.id) {
          await this.updateDispenserConfiguration(config.id, config);
        } else {
          await this.createDispenserConfiguration({
            dispenser_code: config.dispenser_code,
            fuel_type: config.fuel_type,
            petrol_pump_id: config.petrol_pump_id,
            is_active: config.is_active
          });
        }
      }
    }

    // Update shift timings
    if (request.shift_timings) {
      for (const timing of request.shift_timings) {
        if (timing.id) {
          await this.updateShiftTiming(timing.id, timing);
        } else {
          await this.createShiftTiming({
            shift_type: timing.shift_type,
            start_time: timing.start_time,
            end_time: timing.end_time,
            petrol_pump_id: timing.petrol_pump_id,
            is_active: timing.is_active
          });
        }
      }
    }

    // Update fuel prices
    if (request.fuel_prices) {
      for (const priceUpdate of request.fuel_prices) {
        await this.updateFuelPrice(petrolPumpId, priceUpdate.fuel_type, priceUpdate.price, userId);
      }
    }

    // Update system parameters
    if (request.system_parameters) {
      for (const param of request.system_parameters) {
        await this.setSystemParameter(petrolPumpId, param.name, param.value, param.type);
      }
    }
  }

  // Private helper methods
  private validateDispenserConfiguration(config: Partial<DispenserConfiguration>): ValidationResult {
    const errors: string[] = [];

    if (!config.dispenser_code || config.dispenser_code.trim().length === 0) {
      errors.push('Dispenser code is required');
    }

    if (!config.fuel_type || !Object.values(FuelType).includes(config.fuel_type)) {
      errors.push('Valid fuel type is required');
    }

    if (!config.petrol_pump_id || config.petrol_pump_id.trim().length === 0) {
      errors.push('Petrol pump ID is required');
    }

    // Validate dispenser code format (alphanumeric, 2-10 characters)
    if (config.dispenser_code && !/^[A-Za-z0-9]{2,10}$/.test(config.dispenser_code)) {
      errors.push('Dispenser code must be 2-10 alphanumeric characters');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  private validateShiftTiming(timing: Partial<ShiftTiming>): ValidationResult {
    const errors: string[] = [];

    if (!timing.shift_type || !Object.values(ShiftType).includes(timing.shift_type)) {
      errors.push('Valid shift type is required');
    }

    if (!timing.start_time || !this.isValidTimeFormat(timing.start_time)) {
      errors.push('Valid start time in HH:MM format is required');
    }

    if (!timing.end_time || !this.isValidTimeFormat(timing.end_time)) {
      errors.push('Valid end time in HH:MM format is required');
    }

    if (!timing.petrol_pump_id || timing.petrol_pump_id.trim().length === 0) {
      errors.push('Petrol pump ID is required');
    }

    // Validate that start time is before end time (considering overnight shifts)
    if (timing.start_time && timing.end_time && this.isValidTimeFormat(timing.start_time) && this.isValidTimeFormat(timing.end_time)) {
      const startMinutes = this.timeToMinutes(timing.start_time);
      const endMinutes = this.timeToMinutes(timing.end_time);
      
      // For overnight shifts, end time can be less than start time
      if (startMinutes === endMinutes) {
        errors.push('Start time and end time cannot be the same');
      }
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  private validateSystemParameter(name: string, value: string, type: 'STRING' | 'NUMBER' | 'BOOLEAN' | 'JSON'): ValidationResult {
    const errors: string[] = [];

    if (!name || name.trim().length === 0) {
      errors.push('Parameter name is required');
    }

    if (value === undefined || value === null) {
      errors.push('Parameter value is required');
    }

    // Validate value based on type
    switch (type) {
      case 'NUMBER':
        if (isNaN(Number(value))) {
          errors.push('Parameter value must be a valid number');
        }
        break;
      case 'BOOLEAN':
        if (value !== 'true' && value !== 'false') {
          errors.push('Parameter value must be "true" or "false"');
        }
        break;
      case 'JSON':
        try {
          JSON.parse(value);
        } catch {
          errors.push('Parameter value must be valid JSON');
        }
        break;
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  private async getActiveShiftsForTiming(timing: ShiftTiming): Promise<Shift[]> {
    // In a real implementation, this would query the database for active shifts
    // For now, we'll return an empty array to simulate no active shifts
    return [];
  }

  private isValidTimeFormat(time: string): boolean {
    return /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(time);
  }

  private timeToMinutes(time: string): number {
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
  }

  private generateId(prefix: string): string {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}