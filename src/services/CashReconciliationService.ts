import { Shift } from '../models/Shift';
import { Dispenser } from '../models/Dispenser';
import { ShiftRepository } from '../repositories/ShiftRepository';
import { DispenserRepository } from '../repositories/DispenserRepository';
import { 
  CashReconciliation, 
  DiscrepancyAlert, 
  ValidationResult,
  ShiftStatus 
} from '../types';

export interface CashEntryData {
  actual_cash: number;
  digital_payments: number;
  cash_used?: number;
  cash_usage_reason?: string;
}

export interface CashReconciliationResult {
  success: boolean;
  reconciliation?: CashReconciliation;
  discrepancies?: DiscrepancyAlert[];
  error?: string;
}

export interface DiscrepancyThresholds {
  cash_percentage: number; // e.g., 5 for 5%
  cash_absolute: number;   // e.g., 100 for ₹100
}

export class CashReconciliationService {
  private shiftRepository: ShiftRepository;
  private dispenserRepository: DispenserRepository;
  private discrepancyThresholds: DiscrepancyThresholds;

  constructor(
    shiftRepository: ShiftRepository,
    dispenserRepository: DispenserRepository,
    discrepancyThresholds: DiscrepancyThresholds = { cash_percentage: 5, cash_absolute: 100 }
  ) {
    this.shiftRepository = shiftRepository;
    this.dispenserRepository = dispenserRepository;
    this.discrepancyThresholds = discrepancyThresholds;
  }

  /**
   * Records cash information for a completed shift
   * Validates that cash and digital payments are stored separately
   */
  async recordCashEntry(
    shiftId: string,
    cashData: CashEntryData
  ): Promise<CashReconciliationResult> {
    try {
      // Find the shift
      const shift = await this.shiftRepository.findById(shiftId);
      if (!shift) {
        return {
          success: false,
          error: 'Shift not found'
        };
      }

      // Validate shift state
      if (shift.status !== ShiftStatus.ACTIVE) {
        return {
          success: false,
          error: 'Cannot record cash entry: shift is not active'
        };
      }

      if (shift.closing_reading === undefined) {
        return {
          success: false,
          error: 'Cannot record cash entry: closing stock not recorded'
        };
      }

      // Validate cash entry data
      const validationResult = this.validateCashEntry(cashData);
      if (!validationResult.isValid) {
        return {
          success: false,
          error: validationResult.errors.join(', ')
        };
      }

      // Calculate expected cash
      const expectedCash = await this.calculateExpectedCash(shiftId);

      // Update shift with cash information
      const updatedShift = await this.shiftRepository.updateCashInfo(
        shiftId,
        cashData.actual_cash,
        cashData.digital_payments,
        cashData.cash_used || 0,
        cashData.cash_usage_reason
      );

      // Create reconciliation record
      const reconciliation: CashReconciliation = {
        shift_id: shiftId,
        expected_cash: expectedCash,
        actual_cash: cashData.actual_cash,
        digital_payments: cashData.digital_payments,
        cash_used: cashData.cash_used || 0,
        cash_usage_reason: cashData.cash_usage_reason,
        discrepancy: this.calculateDiscrepancy(expectedCash, cashData.actual_cash, cashData.cash_used || 0)
      };

      // Check for discrepancies and generate alerts
      const discrepancies = await this.detectDiscrepancies(reconciliation);

      // Mark shift as flagged if discrepancies exist
      if (discrepancies.length > 0) {
        await this.shiftRepository.updateStatus(shiftId, ShiftStatus.FLAGGED);
      } else {
        await this.shiftRepository.updateStatus(shiftId, ShiftStatus.COMPLETED);
      }

      return {
        success: true,
        reconciliation,
        discrepancies
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      };
    }
  }

  /**
   * Validates cash entry data
   */
  private validateCashEntry(cashData: CashEntryData): ValidationResult {
    const errors: string[] = [];

    // Validate actual cash
    if (!Number.isFinite(cashData.actual_cash) || cashData.actual_cash < 0) {
      errors.push('Actual cash must be a valid non-negative number');
    }

    // Validate digital payments
    if (!Number.isFinite(cashData.digital_payments) || cashData.digital_payments < 0) {
      errors.push('Digital payments must be a valid non-negative number');
    }

    // Validate cash used
    if (cashData.cash_used !== undefined) {
      if (!Number.isFinite(cashData.cash_used) || cashData.cash_used < 0) {
        errors.push('Cash used must be a valid non-negative number');
      }

      // If cash is used, reason must be provided
      if (cashData.cash_used > 0 && (!cashData.cash_usage_reason || cashData.cash_usage_reason.trim().length === 0)) {
        errors.push('Cash usage reason is required when cash is used');
      }
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  /**
   * Calculates expected cash based on fuel sold and current price
   */
  private async calculateExpectedCash(shiftId: string): Promise<number> {
    const shift = await this.shiftRepository.findById(shiftId);
    if (!shift) {
      throw new Error('Shift not found');
    }

    if (shift.fuel_sold === undefined) {
      throw new Error('Cannot calculate expected cash: fuel sold not calculated');
    }

    const dispenser = await this.dispenserRepository.findById(shift.dispenser_id);
    if (!dispenser) {
      throw new Error('Dispenser not found');
    }

    return shift.fuel_sold * dispenser.current_price;
  }

  /**
   * Calculates cash discrepancy
   */
  private calculateDiscrepancy(expectedCash: number, actualCash: number, cashUsed: number): number {
    return expectedCash - (actualCash + cashUsed);
  }

  /**
   * Detects discrepancies and generates alerts
   */
  private async detectDiscrepancies(reconciliation: CashReconciliation): Promise<DiscrepancyAlert[]> {
    const alerts: DiscrepancyAlert[] = [];

    // Check cash discrepancy
    const discrepancyAmount = Math.abs(reconciliation.discrepancy);
    const discrepancyPercentage = (discrepancyAmount / reconciliation.expected_cash) * 100;

    if (discrepancyAmount > this.discrepancyThresholds.cash_absolute || 
        discrepancyPercentage > this.discrepancyThresholds.cash_percentage) {
      
      const severity = discrepancyPercentage > 10 ? 'HIGH' : 
                      discrepancyPercentage > 5 ? 'MEDIUM' : 'LOW';

      alerts.push({
        id: this.generateId(),
        shift_id: reconciliation.shift_id,
        type: 'CASH',
        severity,
        message: `Cash discrepancy detected: Expected ₹${reconciliation.expected_cash.toFixed(2)}, ` +
                `Actual ₹${reconciliation.actual_cash.toFixed(2)}, ` +
                `Discrepancy ₹${reconciliation.discrepancy.toFixed(2)} (${discrepancyPercentage.toFixed(1)}%)`,
        threshold_exceeded: discrepancyPercentage,
        created_at: new Date(),
        resolved: false
      });
    }

    return alerts;
  }

  /**
   * Gets cash reconciliation data for a shift
   */
  async getCashReconciliation(shiftId: string): Promise<CashReconciliation | null> {
    const shift = await this.shiftRepository.findById(shiftId);
    if (!shift) {
      return null;
    }

    if (shift.actual_cash === undefined || shift.expected_cash === undefined) {
      return null;
    }

    return {
      shift_id: shiftId,
      expected_cash: shift.expected_cash,
      actual_cash: shift.actual_cash,
      digital_payments: shift.digital_payments || 0,
      cash_used: shift.cash_used || 0,
      cash_usage_reason: shift.cash_usage_reason,
      discrepancy: this.calculateDiscrepancy(
        shift.expected_cash,
        shift.actual_cash,
        shift.cash_used || 0
      )
    };
  }

  /**
   * Updates discrepancy thresholds
   */
  updateDiscrepancyThresholds(thresholds: DiscrepancyThresholds): void {
    this.discrepancyThresholds = thresholds;
  }

  private generateId(): string {
    return Math.random().toString(36).substr(2, 9);
  }
}