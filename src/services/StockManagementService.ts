import { Shift } from '../models/Shift';
import { Dispenser } from '../models/Dispenser';
import { ShiftRepository } from '../repositories/ShiftRepository';
import { DispenserRepository } from '../repositories/DispenserRepository';
import { 
  Shift as IShift, 
  ShiftType, 
  ShiftStatus, 
  ValidationResult,
  StockReading 
} from '../types';
import { ValidationUtils } from '../utils/ValidationUtils';
import { ErrorHandlingUtils, ErrorType, AppError } from '../utils/ErrorHandlingUtils';
import { networkRetryService } from './NetworkRetryService';

export interface StockOperationResult {
  success: boolean;
  shift?: Shift;
  error?: AppError;
  userMessage?: string;
}

export interface StockValidationResult extends ValidationResult {
  previousReading?: number;
}

export class StockManagementService {
  private shiftRepository: ShiftRepository;
  private dispenserRepository: DispenserRepository;

  constructor(
    shiftRepository: ShiftRepository,
    dispenserRepository: DispenserRepository
  ) {
    this.shiftRepository = shiftRepository;
    this.dispenserRepository = dispenserRepository;
  }

  /**
   * Creates a new shift with opening stock reading
   * Validates workflow order - no other operations allowed without opening stock
   */
  async createShiftWithOpeningStock(
    dispenserId: string,
    operatorId: string,
    shiftType: ShiftType,
    openingReading: number
  ): Promise<StockOperationResult> {
    const result = await networkRetryService.executeStockOperation(async () => {
      // Validate opening reading format and range
      const readingValidation = ValidationUtils.validateStockReading(openingReading);
      if (!readingValidation.isValid) {
        throw ErrorHandlingUtils.createBusinessLogicError(
          'INVALID_STOCK_READING',
          readingValidation.errors.join(', '),
          `Please enter a valid opening reading: ${readingValidation.errors.join(', ')}`,
          ['Check that the reading is a positive number', 'Ensure the reading is not unusually high']
        );
      }

      // Validate dispenser exists and is active
      const dispenser = await this.dispenserRepository.findById(dispenserId);
      if (!dispenser) {
        throw ErrorHandlingUtils.createBusinessLogicError(
          'DISPENSER_NOT_FOUND',
          'Dispenser not found',
          'The selected dispenser could not be found. Please select a valid dispenser.',
          ['Refresh the dispenser list', 'Contact your manager if the dispenser should exist']
        );
      }

      if (!dispenser.is_active) {
        throw ErrorHandlingUtils.createBusinessLogicError(
          'DISPENSER_INACTIVE',
          'Dispenser is inactive',
          'This dispenser is currently inactive and cannot be used for new shifts.',
          ['Select a different dispenser', 'Contact your manager to activate this dispenser']
        );
      }

      // Check if there's already an active shift for this dispenser
      const activeShift = await this.shiftRepository.findActiveShiftByDispenser(dispenserId);
      if (activeShift) {
        throw ErrorHandlingUtils.createBusinessLogicError(
          'DUPLICATE_ACTIVE_SHIFT',
          'Active shift already exists',
          'There is already an active shift for this dispenser. Please complete the current shift first.',
          ['Complete the current shift', 'Check with your manager about the existing shift']
        );
      }

      // Validate opening reading against previous closing reading
      const validationResult = await this.validateStockReading(dispenserId, openingReading, 'opening');
      if (!validationResult.isValid) {
        throw ErrorHandlingUtils.createBusinessLogicError(
          'INVALID_READING_SEQUENCE',
          validationResult.errors.join(', '),
          `Opening reading validation failed: ${validationResult.errors.join(', ')}`,
          [
            'Check the previous closing reading',
            'Ensure the opening reading is greater than or equal to the last closing reading',
            'Contact your manager if there are discrepancies'
          ]
        );
      }

      // Create new shift
      const shiftData: IShift = {
        id: this.generateId(),
        dispenser_id: dispenserId,
        operator_id: operatorId,
        shift_type: shiftType,
        start_time: new Date(),
        opening_reading: openingReading,
        status: ShiftStatus.ACTIVE,
        created_at: new Date(),
        updated_at: new Date()
      };

      return await this.shiftRepository.create(shiftData);
    }, 'create shift with opening stock');

    if (result.success) {
      return {
        success: true,
        shift: result.data,
        userMessage: 'Opening stock recorded successfully'
      };
    } else {
      return {
        success: false,
        error: result.error!,
        userMessage: result.error!.userMessage
      };
    }
  }

  /**
   * Records closing stock reading for an active shift
   * Validates that opening stock exists before allowing closing stock
   */
  async recordClosingStock(
    shiftId: string,
    closingReading: number
  ): Promise<StockOperationResult> {
    const result = await networkRetryService.executeStockOperation(async () => {
      // Validate closing reading format and range
      const readingValidation = ValidationUtils.validateStockReading(closingReading);
      if (!readingValidation.isValid) {
        throw ErrorHandlingUtils.createBusinessLogicError(
          'INVALID_CLOSING_READING',
          readingValidation.errors.join(', '),
          `Please enter a valid closing reading: ${readingValidation.errors.join(', ')}`,
          ['Check that the reading is a positive number', 'Ensure the reading is not unusually high']
        );
      }

      // Find the shift
      const shift = await this.shiftRepository.findById(shiftId);
      if (!shift) {
        throw ErrorHandlingUtils.createBusinessLogicError(
          'SHIFT_NOT_FOUND',
          'Shift not found',
          'The shift could not be found. Please check the shift ID.',
          ['Refresh the shift list', 'Contact your manager if the shift should exist']
        );
      }

      // Validate workflow order - shift must be active and have opening reading
      if (shift.status !== ShiftStatus.ACTIVE) {
        throw ErrorHandlingUtils.createBusinessLogicError(
          'SHIFT_NOT_ACTIVE',
          'Shift is not active',
          'Cannot record closing stock for an inactive shift. Only active shifts can be closed.',
          ['Check the shift status', 'Contact your manager if this shift should be active']
        );
      }

      if (shift.opening_reading === undefined) {
        throw ErrorHandlingUtils.createBusinessLogicError(
          'NO_OPENING_READING',
          'No opening reading recorded',
          'Cannot record closing stock without an opening reading. Please record opening stock first.',
          ['Record opening stock first', 'Contact your manager about the missing opening reading']
        );
      }

      // Validate closing reading against opening reading
      const validationResult = await this.validateStockReading(
        shift.dispenser_id, 
        closingReading, 
        'closing',
        shift.opening_reading
      );
      if (!validationResult.isValid) {
        throw ErrorHandlingUtils.createBusinessLogicError(
          'INVALID_CLOSING_SEQUENCE',
          validationResult.errors.join(', '),
          `Closing reading validation failed: ${validationResult.errors.join(', ')}`,
          [
            'Check that closing reading is greater than or equal to opening reading',
            'Verify the meter reading on the dispenser',
            'Contact your manager if there are discrepancies'
          ]
        );
      }

      // Update shift with closing reading
      return await this.shiftRepository.setClosingReading(shiftId, closingReading);
    }, 'record closing stock');

    if (result.success) {
      return {
        success: true,
        shift: result.data,
        userMessage: 'Closing stock recorded successfully'
      };
    } else {
      return {
        success: false,
        error: result.error!,
        userMessage: result.error!.userMessage
      };
    }
  }

  /**
   * Validates stock reading according to business rules
   */
  async validateStockReading(
    dispenserId: string,
    reading: number,
    readingType: 'opening' | 'closing',
    openingReading?: number
  ): Promise<StockValidationResult> {
    // Use centralized validation utility
    const basicValidation = ValidationUtils.validateStockReading(reading);
    if (!basicValidation.isValid) {
      return {
        isValid: false,
        errors: basicValidation.errors
      };
    }

    const errors: string[] = [];

    if (readingType === 'closing' && openingReading !== undefined) {
      // Closing reading must be >= opening reading
      const sequenceValidation = ValidationUtils.validateStockReading(reading, openingReading, 'closing');
      if (!sequenceValidation.isValid) {
        errors.push(...sequenceValidation.errors);
      }
    } else if (readingType === 'opening') {
      // Opening reading must be >= previous closing reading
      try {
        const previousShifts = await this.shiftRepository.findByDispenserId(dispenserId);
        const completedShifts = previousShifts
          .filter(s => s.status === ShiftStatus.COMPLETED && s.closing_reading !== undefined)
          .sort((a, b) => b.end_time!.getTime() - a.end_time!.getTime());

        if (completedShifts.length > 0) {
          const lastClosingReading = completedShifts[0].closing_reading!;
          const sequenceValidation = ValidationUtils.validateStockReading(reading, lastClosingReading, 'opening');
          if (!sequenceValidation.isValid) {
            errors.push(...sequenceValidation.errors);
          }
          return {
            isValid: errors.length === 0,
            errors,
            previousReading: lastClosingReading
          };
        }
      } catch (error) {
        errors.push('Unable to validate against previous readings. Please try again.');
      }
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  /**
   * Calculates fuel sold for a shift
   */
  calculateFuelSold(openingReading: number, closingReading: number): number {
    if (closingReading < openingReading) {
      throw new Error('Closing reading cannot be less than opening reading');
    }
    return closingReading - openingReading;
  }

  /**
   * Calculates expected cash based on fuel sold and price
   */
  async calculateExpectedCash(shiftId: string): Promise<number> {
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
   * Checks if any operations can be performed on a shift
   * Enforces workflow order: opening stock must exist before other operations
   */
  async canPerformOperation(shiftId: string, operation: 'closing_stock' | 'cash_entry'): Promise<boolean> {
    const shift = await this.shiftRepository.findById(shiftId);
    if (!shift) {
      return false;
    }

    // Must have opening stock before any other operations
    if (shift.opening_reading === undefined) {
      return false;
    }

    // Must be active shift
    if (shift.status !== ShiftStatus.ACTIVE) {
      return false;
    }

    // For cash entry, must have closing stock
    if (operation === 'cash_entry' && shift.closing_reading === undefined) {
      return false;
    }

    return true;
  }

  /**
   * Gets active shift for a dispenser
   */
  async getActiveShift(dispenserId: string): Promise<Shift | null> {
    return await this.shiftRepository.findActiveShiftByDispenser(dispenserId);
  }

  private generateId(): string {
    return Math.random().toString(36).substr(2, 9);
  }
}