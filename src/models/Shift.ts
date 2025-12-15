import { Shift as IShift, ShiftType, ShiftStatus, ValidationResult } from '@/types';

export class Shift implements IShift {
  id: string;
  dispenser_id: string;
  operator_id: string;
  shift_type: ShiftType;
  start_time: Date;
  end_time?: Date;
  opening_reading: number;
  closing_reading?: number;
  fuel_sold?: number;
  expected_cash?: number;
  actual_cash?: number;
  digital_payments?: number;
  cash_used?: number;
  cash_usage_reason?: string;
  status: ShiftStatus;
  created_at: Date;
  updated_at: Date;

  constructor(data: IShift) {
    this.id = data.id;
    this.dispenser_id = data.dispenser_id;
    this.operator_id = data.operator_id;
    this.shift_type = data.shift_type;
    this.start_time = data.start_time;
    this.end_time = data.end_time;
    this.opening_reading = data.opening_reading;
    this.closing_reading = data.closing_reading;
    this.fuel_sold = data.fuel_sold;
    this.expected_cash = data.expected_cash;
    this.actual_cash = data.actual_cash;
    this.digital_payments = data.digital_payments;
    this.cash_used = data.cash_used;
    this.cash_usage_reason = data.cash_usage_reason;
    this.status = data.status;
    this.created_at = data.created_at;
    this.updated_at = data.updated_at;
  }

  static validate(data: Partial<IShift>): ValidationResult {
    const errors: string[] = [];

    if (!data.dispenser_id || data.dispenser_id.trim().length === 0) {
      errors.push('Dispenser ID is required');
    }

    if (!data.operator_id || data.operator_id.trim().length === 0) {
      errors.push('Operator ID is required');
    }

    if (!data.shift_type || !Object.values(ShiftType).includes(data.shift_type)) {
      errors.push('Valid shift type is required');
    }

    if (data.opening_reading === undefined || data.opening_reading < 0) {
      errors.push('Valid opening reading is required');
    }

    if (data.closing_reading !== undefined && data.closing_reading < data.opening_reading!) {
      errors.push('Closing reading must be greater than or equal to opening reading');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  calculateFuelSold(): number {
    if (this.closing_reading === undefined) {
      return 0;
    }
    return this.closing_reading - this.opening_reading;
  }

  calculateExpectedCash(fuelPrice: number): number {
    const fuelSold = this.calculateFuelSold();
    return fuelSold * fuelPrice;
  }

  setClosingReading(reading: number): void {
    if (reading < this.opening_reading) {
      throw new Error('Closing reading must be greater than or equal to opening reading');
    }
    this.closing_reading = reading;
    this.fuel_sold = this.calculateFuelSold();
    this.updated_at = new Date();
  }

  completeShift(actualCash: number, digitalPayments: number = 0, cashUsed: number = 0, cashUsageReason?: string): void {
    this.actual_cash = actualCash;
    this.digital_payments = digitalPayments;
    this.cash_used = cashUsed;
    this.cash_usage_reason = cashUsageReason;
    this.end_time = new Date();
    this.status = ShiftStatus.COMPLETED;
    this.updated_at = new Date();
  }
}