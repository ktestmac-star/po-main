import { BaseRepository } from './BaseRepository';
import { PetrolPump } from '@/models/PetrolPump';
import { PetrolPump as IPetrolPump } from '@/types';

export class PetrolPumpRepository extends BaseRepository<PetrolPump> {
  private pumps: Map<string, PetrolPump> = new Map();

  constructor() {
    super('petrol_pumps');
  }

  protected mapRowToEntity(row: any): PetrolPump {
    return new PetrolPump({
      id: row.id,
      name: row.name,
      location: row.location,
      owner_id: row.owner_id,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at)
    });
  }

  protected mapEntityToRow(entity: PetrolPump): any {
    return {
      id: entity.id,
      name: entity.name,
      location: entity.location,
      owner_id: entity.owner_id,
      created_at: this.formatDate(entity.created_at),
      updated_at: this.formatDate(entity.updated_at)
    };
  }

  protected getColumnNames(): string[] {
    return [
      'id', 'name', 'location', 'owner_id', 'created_at', 'updated_at'
    ];
  }

  async findById(id: string): Promise<PetrolPump | null> {
    const pump = this.pumps.get(id);
    return pump || null;
  }

  async findAll(): Promise<PetrolPump[]> {
    return Array.from(this.pumps.values());
  }

  async findByOwnerId(ownerId: string): Promise<PetrolPump[]> {
    return Array.from(this.pumps.values()).filter(pump => pump.owner_id === ownerId);
  }

  async findByName(name: string): Promise<PetrolPump | null> {
    for (const pump of this.pumps.values()) {
      if (pump.name.toLowerCase() === name.toLowerCase()) {
        return pump;
      }
    }
    return null;
  }

  async findByLocation(location: string): Promise<PetrolPump[]> {
    return Array.from(this.pumps.values()).filter(pump => 
      pump.location.toLowerCase().includes(location.toLowerCase())
    );
  }

  async create(pumpData: IPetrolPump): Promise<PetrolPump> {
    // Validate the pump data
    this.validateEntity(pumpData, PetrolPump.validate);

    // Generate ID if not provided
    const id = pumpData.id || this.generateId();
    
    const now = new Date();
    const pumpWithDefaults: IPetrolPump = {
      ...pumpData,
      id,
      created_at: pumpData.created_at || now,
      updated_at: pumpData.updated_at || now
    };

    const pump = new PetrolPump(pumpWithDefaults);
    this.pumps.set(id, pump);
    
    return pump;
  }

  async update(id: string, pumpData: Partial<IPetrolPump>): Promise<PetrolPump> {
    const existingPump = this.pumps.get(id);
    if (!existingPump) {
      throw new Error(`Petrol pump with ID ${id} not found`);
    }

    // Create updated pump data
    const updatedData: IPetrolPump = {
      ...existingPump,
      ...pumpData,
      id, // Ensure ID doesn't change
      updated_at: new Date()
    };

    // Validate the updated data
    this.validateEntity(updatedData, PetrolPump.validate);

    const updatedPump = new PetrolPump(updatedData);
    this.pumps.set(id, updatedPump);
    
    return updatedPump;
  }

  async delete(id: string): Promise<boolean> {
    return this.pumps.delete(id);
  }

  async searchByNameOrLocation(query: string): Promise<PetrolPump[]> {
    const lowerQuery = query.toLowerCase();
    return Array.from(this.pumps.values()).filter(pump => 
      pump.name.toLowerCase().includes(lowerQuery) || 
      pump.location.toLowerCase().includes(lowerQuery)
    );
  }
}