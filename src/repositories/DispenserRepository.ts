import { BaseRepository } from './BaseRepository';
import { Dispenser } from '@/models/Dispenser';
import { Dispenser as IDispenser, FuelType } from '@/types';

export class DispenserRepository extends BaseRepository<Dispenser> {
  private dispensers: Map<string, Dispenser> = new Map();

  constructor() {
    super('dispensers');
  }

  protected mapRowToEntity(row: any): Dispenser {
    return new Dispenser({
      id: row.id,
      dispenser_code: row.dispenser_code,
      fuel_type: row.fuel_type as FuelType,
      petrol_pump_id: row.petrol_pump_id,
      current_price: row.current_price,
      is_active: this.parseBoolean(row.is_active),
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at)
    });
  }

  protected mapEntityToRow(entity: Dispenser): any {
    return {
      id: entity.id,
      dispenser_code: entity.dispenser_code,
      fuel_type: entity.fuel_type,
      petrol_pump_id: entity.petrol_pump_id,
      current_price: entity.current_price,
      is_active: this.formatBoolean(entity.is_active),
      created_at: this.formatDate(entity.created_at),
      updated_at: this.formatDate(entity.updated_at)
    };
  }

  protected getColumnNames(): string[] {
    return [
      'id', 'dispenser_code', 'fuel_type', 'petrol_pump_id',
      'current_price', 'is_active', 'created_at', 'updated_at'
    ];
  }

  async findById(id: string): Promise<Dispenser | null> {
    const dispenser = this.dispensers.get(id);
    return dispenser || null;
  }

  async findAll(): Promise<Dispenser[]> {
    return Array.from(this.dispensers.values());
  }

  async findByPumpId(pumpId: string): Promise<Dispenser[]> {
    return Array.from(this.dispensers.values()).filter(dispenser => 
      dispenser.petrol_pump_id === pumpId
    );
  }

  async findByDispenserCode(code: string): Promise<Dispenser | null> {
    for (const dispenser of this.dispensers.values()) {
      if (dispenser.dispenser_code === code) {
        return dispenser;
      }
    }
    return null;
  }

  async findByFuelType(fuelType: FuelType): Promise<Dispenser[]> {
    return Array.from(this.dispensers.values()).filter(dispenser => 
      dispenser.fuel_type === fuelType
    );
  }

  async findActiveDispensers(): Promise<Dispenser[]> {
    return Array.from(this.dispensers.values()).filter(dispenser => dispenser.is_active);
  }

  async findInactiveDispensers(): Promise<Dispenser[]> {
    return Array.from(this.dispensers.values()).filter(dispenser => !dispenser.is_active);
  }

  async findByPumpIdAndFuelType(pumpId: string, fuelType: FuelType): Promise<Dispenser[]> {
    return Array.from(this.dispensers.values()).filter(dispenser => 
      dispenser.petrol_pump_id === pumpId && dispenser.fuel_type === fuelType
    );
  }

  async create(dispenserData: IDispenser): Promise<Dispenser> {
    // Validate the dispenser data
    this.validateEntity(dispenserData, Dispenser.validate);

    // Check for duplicate dispenser code
    const existingDispenser = await this.findByDispenserCode(dispenserData.dispenser_code);
    if (existingDispenser) {
      throw new Error(`Dispenser with code ${dispenserData.dispenser_code} already exists`);
    }

    // Generate ID if not provided
    const id = dispenserData.id || this.generateId();
    
    const now = new Date();
    const dispenserWithDefaults: IDispenser = {
      ...dispenserData,
      id,
      is_active: dispenserData.is_active !== undefined ? dispenserData.is_active : true,
      created_at: dispenserData.created_at || now,
      updated_at: dispenserData.updated_at || now
    };

    const dispenser = new Dispenser(dispenserWithDefaults);
    this.dispensers.set(id, dispenser);
    
    return dispenser;
  }

  async update(id: string, dispenserData: Partial<IDispenser>): Promise<Dispenser> {
    const existingDispenser = this.dispensers.get(id);
    if (!existingDispenser) {
      throw new Error(`Dispenser with ID ${id} not found`);
    }

    // Check for duplicate dispenser code if code is being updated
    if (dispenserData.dispenser_code && dispenserData.dispenser_code !== existingDispenser.dispenser_code) {
      const duplicateDispenser = await this.findByDispenserCode(dispenserData.dispenser_code);
      if (duplicateDispenser) {
        throw new Error(`Dispenser with code ${dispenserData.dispenser_code} already exists`);
      }
    }

    // Create updated dispenser data
    const updatedData: IDispenser = {
      ...existingDispenser,
      ...dispenserData,
      id, // Ensure ID doesn't change
      updated_at: new Date()
    };

    // Validate the updated data
    this.validateEntity(updatedData, Dispenser.validate);

    const updatedDispenser = new Dispenser(updatedData);
    this.dispensers.set(id, updatedDispenser);
    
    return updatedDispenser;
  }

  async delete(id: string): Promise<boolean> {
    return this.dispensers.delete(id);
  }

  async activateDispenser(id: string): Promise<Dispenser> {
    return this.update(id, { is_active: true });
  }

  async deactivateDispenser(id: string): Promise<Dispenser> {
    return this.update(id, { is_active: false });
  }

  async updatePrice(id: string, newPrice: number): Promise<Dispenser> {
    const dispenser = await this.findById(id);
    if (!dispenser) {
      throw new Error(`Dispenser with ID ${id} not found`);
    }

    dispenser.updatePrice(newPrice);
    this.dispensers.set(id, dispenser);
    
    return dispenser;
  }

  async bulkUpdatePrices(fuelType: FuelType, newPrice: number): Promise<Dispenser[]> {
    const dispensersToUpdate = await this.findByFuelType(fuelType);
    const updatedDispensers: Dispenser[] = [];

    for (const dispenser of dispensersToUpdate) {
      const updated = await this.updatePrice(dispenser.id, newPrice);
      updatedDispensers.push(updated);
    }

    return updatedDispensers;
  }
}