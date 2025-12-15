import { Dispenser as IDispenser, FuelType, ValidationResult } from '@/types';

export class Dispenser implements IDispenser {
  id: string;
  dispenser_code: string;
  fuel_type: FuelType;
  petrol_pump_id: string;
  current_price: number;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;

  constructor(data: IDispenser) {
    this.id = data.id;
    this.dispenser_code = data.dispenser_code;
    this.fuel_type = data.fuel_type;
    this.petrol_pump_id = data.petrol_pump_id;
    this.current_price = data.current_price;
    this.is_active = data.is_active;
    this.created_at = data.created_at;
    this.updated_at = data.updated_at;
  }

  static validate(data: Partial<IDispenser>): ValidationResult {
    const errors: string[] = [];

    if (!data.dispenser_code || data.dispenser_code.trim().length === 0) {
      errors.push('Dispenser code is required');
    }

    if (!data.fuel_type || !Object.values(FuelType).includes(data.fuel_type)) {
      errors.push('Valid fuel type is required');
    }

    if (!data.petrol_pump_id || data.petrol_pump_id.trim().length === 0) {
      errors.push('Petrol pump ID is required');
    }

    if (data.current_price === undefined || data.current_price < 0) {
      errors.push('Valid current price is required');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  updatePrice(newPrice: number): void {
    if (newPrice < 0) {
      throw new Error('Price cannot be negative');
    }
    this.current_price = newPrice;
    this.updated_at = new Date();
  }
}