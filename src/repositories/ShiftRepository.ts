import { BaseRepository } from './BaseRepository';
import { Shift } from '@/models/Shift';
import { Shift as IShift, ShiftType, ShiftStatus } from '@/types';

export class ShiftRepository extends BaseRepository<Shift> {
  private shifts: Map<string, Shift> = new Map();

  constructor() {
    super('shifts');
  }

  protected mapRowToEntity(row: any): Shift {
    return new Shift({
      id: row.id,
      dispenser_id: row.dispenser_id,
      operator_id: row.operator_id,
      shift_type: row.shift_type as ShiftType,
      start_time: new Date(row.start_time),
      end_time: row.end_time ? new Date(row.end_time) : undefined,
      opening_reading: row.opening_reading,
      closing_reading: row.closing_reading,
      fuel_sold: row.fuel_sold,
      expected_cash: row.expected_cash,
      actual_cash: row.actual_cash,
      digital_payments: row.digital_payments,
      cash_used: row.cash_used,
      cash_usage_reason: row.cash_usage_reason,
      status: row.status as ShiftStatus,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at)
    });
  }

  protected mapEntityToRow(entity: Shift): any {
    return {
      id: entity.id,
      dispenser_id: entity.dispenser_id,
      operator_id: entity.operator_id,
      shift_type: entity.shift_type,
      start_time: this.formatDate(entity.start_time),
      end_time: this.formatDate(entity.end_time),
      opening_reading: entity.opening_reading,
      closing_reading: entity.closing_reading,
      fuel_sold: entity.fuel_sold,
      expected_cash: entity.expected_cash,
      actual_cash: entity.actual_cash,
      digital_payments: entity.digital_payments,
      cash_used: entity.cash_used,
      cash_usage_reason: entity.cash_usage_reason,
      status: entity.status,
      created_at: this.formatDate(entity.created_at),
      updated_at: this.formatDate(entity.updated_at)
    };
  }

  protected getColumnNames(): string[] {
    return [
      'id', 'dispenser_id', 'operator_id', 'shift_type', 'start_time', 'end_time',
      'opening_reading', 'closing_reading', 'fuel_sold', 'expected_cash',
      'actual_cash', 'digital_payments', 'cash_used', 'cash_usage_reason',
      'status', 'created_at', 'updated_at'
    ];
  }

  async findById(id: string): Promise<Shift | null> {
    const shift = this.shifts.get(id);
    return shift || null;
  }

  async findAll(): Promise<Shift[]> {
    return Array.from(this.shifts.values());
  }

  async findByDispenserId(dispenserId: string): Promise<Shift[]> {
    return Array.from(this.shifts.values()).filter(shift => 
      shift.dispenser_id === dispenserId
    );
  }

  async findByOperatorId(operatorId: string): Promise<Shift[]> {
    return Array.from(this.shifts.values()).filter(shift => 
      shift.operator_id === operatorId
    );
  }

  async findByStatus(status: ShiftStatus): Promise<Shift[]> {
    return Array.from(this.shifts.values()).filter(shift => 
      shift.status === status
    );
  }

  async findActiveShifts(): Promise<Shift[]> {
    return this.findByStatus(ShiftStatus.ACTIVE);
  }

  async findCompletedShifts(): Promise<Shift[]> {
    return this.findByStatus(ShiftStatus.COMPLETED);
  }

  async findFlaggedShifts(): Promise<Shift[]> {
    return this.findByStatus(ShiftStatus.FLAGGED);
  }

  async findByDateRange(startDate: Date, endDate: Date): Promise<Shift[]> {
    return Array.from(this.shifts.values()).filter(shift => 
      shift.start_time >= startDate && shift.start_time <= endDate
    );
  }

  async findByShiftType(shiftType: ShiftType): Promise<Shift[]> {
    return Array.from(this.shifts.values()).filter(shift => 
      shift.shift_type === shiftType
    );
  }

  async findActiveShiftByDispenser(dispenserId: string): Promise<Shift | null> {
    const activeShifts = await this.findActiveShifts();
    return activeShifts.find(shift => shift.dispenser_id === dispenserId) || null;
  }

  async findShiftsByDispenserAndDate(dispenserId: string, date: Date): Promise<Shift[]> {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    return Array.from(this.shifts.values()).filter(shift => 
      shift.dispenser_id === dispenserId &&
      shift.start_time >= startOfDay &&
      shift.start_time <= endOfDay
    );
  }

  async create(shiftData: IShift): Promise<Shift> {
    // Validate the shift data
    this.validateEntity(shiftData, Shift.validate);

    // Check if there's already an active shift for this dispenser
    const activeShift = await this.findActiveShiftByDispenser(shiftData.dispenser_id);
    if (activeShift) {
      throw new Error(`There is already an active shift for dispenser ${shiftData.dispenser_id}`);
    }

    // Generate ID if not provided
    const id = shiftData.id || this.generateId();
    
    const now = new Date();
    const shiftWithDefaults: IShift = {
      ...shiftData,
      id,
      start_time: shiftData.start_time || now,
      status: shiftData.status || ShiftStatus.ACTIVE,
      created_at: shiftData.created_at || now,
      updated_at: shiftData.updated_at || now
    };

    const shift = new Shift(shiftWithDefaults);
    this.shifts.set(id, shift);
    
    return shift;
  }

  async update(id: string, shiftData: Partial<IShift>): Promise<Shift> {
    const existingShift = this.shifts.get(id);
    if (!existingShift) {
      throw new Error(`Shift with ID ${id} not found`);
    }

    // Create updated shift data
    const updatedData: IShift = {
      ...existingShift,
      ...shiftData,
      id, // Ensure ID doesn't change
      updated_at: new Date()
    };

    // Validate the updated data
    this.validateEntity(updatedData, Shift.validate);

    const updatedShift = new Shift(updatedData);
    this.shifts.set(id, updatedShift);
    
    return updatedShift;
  }

  async delete(id: string): Promise<boolean> {
    return this.shifts.delete(id);
  }

  async setClosingReading(id: string, closingReading: number): Promise<Shift> {
    const shift = await this.findById(id);
    if (!shift) {
      throw new Error(`Shift with ID ${id} not found`);
    }

    shift.setClosingReading(closingReading);
    this.shifts.set(id, shift);
    
    return shift;
  }

  async completeShift(
    id: string, 
    actualCash: number, 
    digitalPayments: number = 0, 
    cashUsed: number = 0, 
    cashUsageReason?: string
  ): Promise<Shift> {
    const shift = await this.findById(id);
    if (!shift) {
      throw new Error(`Shift with ID ${id} not found`);
    }

    shift.completeShift(actualCash, digitalPayments, cashUsed, cashUsageReason);
    this.shifts.set(id, shift);
    
    return shift;
  }

  async flagShift(id: string): Promise<Shift> {
    return this.update(id, { status: ShiftStatus.FLAGGED });
  }

  async unflagShift(id: string): Promise<Shift> {
    return this.update(id, { status: ShiftStatus.COMPLETED });
  }

  async updateCashInfo(
    id: string,
    actualCash: number,
    digitalPayments: number,
    cashUsed: number,
    cashUsageReason?: string
  ): Promise<Shift> {
    const shift = await this.findById(id);
    if (!shift) {
      throw new Error(`Shift with ID ${id} not found`);
    }

    return this.update(id, {
      actual_cash: actualCash,
      digital_payments: digitalPayments,
      cash_used: cashUsed,
      cash_usage_reason: cashUsageReason
    });
  }

  async updateStatus(id: string, status: ShiftStatus): Promise<Shift> {
    return this.update(id, { status });
  }

  async addManagerNotes(id: string, managerNotes: string): Promise<Shift> {
    // In a real implementation, this would add manager notes to a separate field
    // For now, we'll just update the shift
    return this.update(id, { updated_at: new Date() });
  }

  async getShiftStatistics(startDate: Date, endDate: Date): Promise<{
    totalShifts: number;
    activeShifts: number;
    completedShifts: number;
    flaggedShifts: number;
    totalFuelSold: number;
    totalRevenue: number;
  }> {
    const shifts = await this.findByDateRange(startDate, endDate);
    
    const stats = {
      totalShifts: shifts.length,
      activeShifts: shifts.filter(s => s.status === ShiftStatus.ACTIVE).length,
      completedShifts: shifts.filter(s => s.status === ShiftStatus.COMPLETED).length,
      flaggedShifts: shifts.filter(s => s.status === ShiftStatus.FLAGGED).length,
      totalFuelSold: shifts.reduce((sum, s) => sum + (s.fuel_sold || 0), 0),
      totalRevenue: shifts.reduce((sum, s) => sum + (s.expected_cash || 0), 0)
    };

    return stats;
  }
}