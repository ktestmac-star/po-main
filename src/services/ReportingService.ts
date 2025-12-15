import { ShiftRepository } from '../repositories/ShiftRepository';
import { DispenserRepository } from '../repositories/DispenserRepository';
import { PetrolPumpRepository } from '../repositories/PetrolPumpRepository';
import { Shift } from '../models/Shift';
import { Dispenser } from '../models/Dispenser';
import { PetrolPump } from '../models/PetrolPump';

export interface ReportData {
  shifts: Shift[];
  totalFuelSold: number;
  totalRevenue: number;
  totalCashCollected: number;
  totalDigitalPayments: number;
  discrepancies: number;
  profitabilityMetrics: {
    grossRevenue: number;
    netCash: number;
    discrepancyAmount: number;
    profitMargin: number;
  };
}

export interface DashboardMetrics {
  activeShifts: number;
  todayRevenue: number;
  todayFuelSold: number;
  pendingAlerts: number;
  completedShifts: number;
}

export interface DateRange {
  startDate: Date;
  endDate: Date;
}

export interface ExportFormat {
  excel: Buffer;
  pdf: Buffer;
}

export class ReportingService {
  constructor(
    private shiftRepository: ShiftRepository,
    private dispenserRepository: DispenserRepository,
    private petrolPumpRepository: PetrolPumpRepository
  ) {}

  /**
   * Generate comprehensive report for specified date range and scope
   */
  async generateReport(
    petrolPumpId?: string,
    dateRange?: DateRange,
    dispenserId?: string
  ): Promise<ReportData> {
    const shifts = await this.getShiftsForReport(petrolPumpId, dateRange, dispenserId);
    
    const reportData: ReportData = {
      shifts,
      totalFuelSold: 0,
      totalRevenue: 0,
      totalCashCollected: 0,
      totalDigitalPayments: 0,
      discrepancies: 0,
      profitabilityMetrics: {
        grossRevenue: 0,
        netCash: 0,
        discrepancyAmount: 0,
        profitMargin: 0
      }
    };

    // Calculate aggregated metrics
    for (const shift of shifts) {
      if (shift.fuel_sold !== undefined && shift.fuel_sold !== null) {
        reportData.totalFuelSold += shift.fuel_sold;
      }

      // Get dispenser price for revenue calculation
      const dispenser = await this.dispenserRepository.findById(shift.dispenser_id);
      if (dispenser && shift.fuel_sold !== undefined && shift.fuel_sold !== null) {
        const revenue = shift.fuel_sold * dispenser.current_price;
        reportData.totalRevenue += revenue;
        reportData.profitabilityMetrics.grossRevenue += revenue;
      }

      if (shift.actual_cash !== undefined && shift.actual_cash !== null) {
        reportData.totalCashCollected += shift.actual_cash;
        reportData.profitabilityMetrics.netCash += shift.actual_cash;
      }

      if (shift.digital_payments !== undefined && shift.digital_payments !== null) {
        reportData.totalDigitalPayments += shift.digital_payments;
      }

      // Check for discrepancies
      if (shift.expected_cash !== undefined && shift.actual_cash !== undefined) {
        const discrepancy = Math.abs(shift.expected_cash - shift.actual_cash);
        if (discrepancy > 0.01) { // Allow for small rounding errors
          reportData.discrepancies++;
          reportData.profitabilityMetrics.discrepancyAmount += discrepancy;
        }
      }
    }

    // Calculate profit margin
    if (reportData.profitabilityMetrics.grossRevenue > 0) {
      reportData.profitabilityMetrics.profitMargin = 
        (reportData.profitabilityMetrics.netCash / reportData.profitabilityMetrics.grossRevenue) * 100;
    }

    return reportData;
  }

  /**
   * Get dashboard metrics for real-time monitoring
   */
  async getDashboardMetrics(petrolPumpId?: string): Promise<DashboardMetrics> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const todayRange: DateRange = {
      startDate: today,
      endDate: tomorrow
    };

    const todayShifts = await this.getShiftsForReport(petrolPumpId, todayRange);
    
    let todayRevenue = 0;
    let todayFuelSold = 0;
    let activeShifts = 0;
    let completedShifts = 0;

    for (const shift of todayShifts) {
      if (shift.status === 'ACTIVE') {
        activeShifts++;
      } else if (shift.status === 'COMPLETED') {
        completedShifts++;
      }

      if (shift.fuel_sold !== undefined && shift.fuel_sold !== null) {
        todayFuelSold += shift.fuel_sold;
        
        const dispenser = await this.dispenserRepository.findById(shift.dispenser_id);
        if (dispenser) {
          todayRevenue += shift.fuel_sold * dispenser.current_price;
        }
      }
    }

    return {
      activeShifts,
      todayRevenue,
      todayFuelSold,
      pendingAlerts: 0, // This would be calculated from AlertService
      completedShifts
    };
  }

  /**
   * Retrieve historical data with date range filtering
   */
  async getHistoricalData(
    dateRange: DateRange,
    petrolPumpId?: string,
    dispenserId?: string
  ): Promise<Shift[]> {
    return this.getShiftsForReport(petrolPumpId, dateRange, dispenserId);
  }

  /**
   * Export report data in Excel format
   */
  async exportToExcel(reportData: ReportData): Promise<Buffer> {
    // Mock implementation - in real app would use a library like xlsx
    const excelData = {
      summary: {
        totalFuelSold: reportData.totalFuelSold,
        totalRevenue: reportData.totalRevenue,
        totalCashCollected: reportData.totalCashCollected,
        totalDigitalPayments: reportData.totalDigitalPayments,
        discrepancies: reportData.discrepancies
      },
      shifts: reportData.shifts.map(shift => ({
        id: shift.id,
        dispenserId: shift.dispenser_id,
        operatorId: shift.operator_id,
        shiftType: shift.shift_type,
        startTime: shift.start_time,
        endTime: shift.end_time,
        openingReading: shift.opening_reading,
        closingReading: shift.closing_reading,
        fuelSold: shift.fuel_sold,
        expectedCash: shift.expected_cash,
        actualCash: shift.actual_cash,
        digitalPayments: shift.digital_payments,
        status: shift.status
      })),
      profitability: reportData.profitabilityMetrics
    };

    return Buffer.from(JSON.stringify(excelData, null, 2));
  }

  /**
   * Export report data in PDF format
   */
  async exportToPDF(reportData: ReportData): Promise<Buffer> {
    // Mock implementation - in real app would use a library like pdfkit
    const pdfContent = `
PETROL PUMP RECONCILIATION REPORT
================================

SUMMARY:
- Total Fuel Sold: ${reportData.totalFuelSold.toFixed(2)} L
- Total Revenue: $${reportData.totalRevenue.toFixed(2)}
- Total Cash Collected: $${reportData.totalCashCollected.toFixed(2)}
- Total Digital Payments: $${reportData.totalDigitalPayments.toFixed(2)}
- Discrepancies: ${reportData.discrepancies}

PROFITABILITY METRICS:
- Gross Revenue: $${reportData.profitabilityMetrics.grossRevenue.toFixed(2)}
- Net Cash: $${reportData.profitabilityMetrics.netCash.toFixed(2)}
- Discrepancy Amount: $${reportData.profitabilityMetrics.discrepancyAmount.toFixed(2)}
- Profit Margin: ${reportData.profitabilityMetrics.profitMargin.toFixed(2)}%

SHIFT DETAILS:
${reportData.shifts.map(shift => 
  `Shift ${shift.id}: ${shift.shift_type} - Fuel Sold: ${shift.fuel_sold || 0}L`
).join('\n')}
    `;

    return Buffer.from(pdfContent);
  }

  /**
   * Generate export in both Excel and PDF formats
   */
  async generateExports(reportData: ReportData): Promise<ExportFormat> {
    const excel = await this.exportToExcel(reportData);
    const pdf = await this.exportToPDF(reportData);

    return { excel, pdf };
  }

  /**
   * Private helper to get shifts based on filters
   */
  private async getShiftsForReport(
    petrolPumpId?: string,
    dateRange?: DateRange,
    dispenserId?: string
  ): Promise<Shift[]> {
    let shifts = await this.shiftRepository.findAll();

    // Filter by date range
    if (dateRange) {
      shifts = shifts.filter(shift => {
        const shiftDate = new Date(shift.start_time);
        return shiftDate >= dateRange.startDate && shiftDate < dateRange.endDate;
      });
    }

    // Filter by dispenser
    if (dispenserId) {
      shifts = shifts.filter(shift => shift.dispenser_id === dispenserId);
    }

    // Filter by petrol pump (need to get dispensers for this pump first)
    if (petrolPumpId) {
      const dispensers = await this.dispenserRepository.findByPumpId(petrolPumpId);
      const dispenserIds = dispensers.map(d => d.id);
      shifts = shifts.filter(shift => dispenserIds.includes(shift.dispenser_id));
    }

    return shifts;
  }
}

// Additional interfaces and types for UI components
export interface ShiftReport {
  total_revenue?: number;
  total_fuel_sold?: number;
  shift_count?: number;
}

export interface ReportFilter {
  start_date: Date;
  end_date: Date;
  status?: string;
}

// Extended ReportingService with additional methods for UI
export class ExtendedReportingService extends ReportingService {
  constructor() {
    super(
      new (require('../repositories/ShiftRepository').ShiftRepository)(),
      new (require('../repositories/DispenserRepository').DispenserRepository)(),
      new (require('../repositories/PetrolPumpRepository').PetrolPumpRepository)()
    );
  }

  async generateShiftReport(startDate: Date, endDate: Date, filter?: ReportFilter): Promise<ShiftReport> {
    const shifts = await this.getShiftsForReportExtended(undefined, { startDate, endDate });
    
    let filteredShifts = shifts;
    if (filter?.status) {
      filteredShifts = shifts.filter(shift => shift.status === filter.status);
    }

    const totalRevenue = filteredShifts.reduce((sum, shift) => {
      if (shift.fuel_sold && shift.expected_cash) {
        return sum + (shift.fuel_sold * (shift.expected_cash / shift.fuel_sold));
      }
      return sum;
    }, 0);

    const totalFuelSold = filteredShifts.reduce((sum, shift) => sum + (shift.fuel_sold || 0), 0);

    return {
      total_revenue: totalRevenue,
      total_fuel_sold: totalFuelSold,
      shift_count: filteredShifts.length,
    };
  }

  async getShiftsByDateRange(startDate: Date, endDate: Date, filter?: ReportFilter): Promise<any[]> {
    const shifts = await this.getShiftsForReportExtended(undefined, { startDate, endDate });
    
    let filteredShifts = shifts;
    if (filter?.status) {
      filteredShifts = shifts.filter(shift => shift.status === filter.status);
    }

    return filteredShifts.map(shift => ({
      id: shift.id,
      dispenser_id: shift.dispenser_id,
      operator_id: shift.operator_id,
      shift_type: shift.shift_type,
      start_time: shift.start_time,
      end_time: shift.end_time,
      opening_reading: shift.opening_reading,
      closing_reading: shift.closing_reading,
      fuel_sold: shift.fuel_sold,
      expected_cash: shift.expected_cash,
      actual_cash: shift.actual_cash,
      digital_payments: shift.digital_payments,
      cash_used: shift.cash_used,
      cash_usage_reason: shift.cash_usage_reason,
      status: shift.status,
      created_at: shift.created_at,
      updated_at: shift.updated_at,
    }));
  }

  async exportToExcelByDateRange(startDate: Date, endDate: Date): Promise<void> {
    const reportData = await this.generateReport(undefined, { startDate, endDate });
    const buffer = await super.exportToExcel(reportData);
    // In a real implementation, this would save or download the file
    console.log('Excel export generated:', buffer.length, 'bytes');
  }

  async exportToPDFByDateRange(startDate: Date, endDate: Date): Promise<void> {
    const reportData = await this.generateReport(undefined, { startDate, endDate });
    const buffer = await super.exportToPDF(reportData);
    // In a real implementation, this would save or download the file
    console.log('PDF export generated:', buffer.length, 'bytes');
  }

  protected async getShiftsForReportExtended(
    petrolPumpId?: string,
    dateRange?: DateRange,
    dispenserId?: string
  ): Promise<any[]> {
    // Use the parent class method logic
    const shiftRepository = new (require('../repositories/ShiftRepository').ShiftRepository)();
    const dispenserRepository = new (require('../repositories/DispenserRepository').DispenserRepository)();
    
    let shifts = await shiftRepository.findAll();

    // Filter by date range
    if (dateRange) {
      shifts = shifts.filter((shift: any) => {
        const shiftDate = new Date(shift.start_time);
        return shiftDate >= dateRange.startDate && shiftDate < dateRange.endDate;
      });
    }

    // Filter by dispenser
    if (dispenserId) {
      shifts = shifts.filter((shift: any) => shift.dispenser_id === dispenserId);
    }

    // Filter by petrol pump (need to get dispensers for this pump first)
    if (petrolPumpId) {
      const dispensers = await dispenserRepository.findByPumpId(petrolPumpId);
      const dispenserIds = dispensers.map((d: any) => d.id);
      shifts = shifts.filter((shift: any) => dispenserIds.includes(shift.dispenser_id));
    }

    return shifts;
  }
}