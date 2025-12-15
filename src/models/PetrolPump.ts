import { PetrolPump as IPetrolPump, ValidationResult } from '@/types';

export class PetrolPump implements IPetrolPump {
  id: string;
  name: string;
  location: string;
  owner_id: string;
  created_at: Date;
  updated_at: Date;

  constructor(data: IPetrolPump) {
    this.id = data.id;
    this.name = data.name;
    this.location = data.location;
    this.owner_id = data.owner_id;
    this.created_at = data.created_at;
    this.updated_at = data.updated_at;
  }

  static validate(data: Partial<IPetrolPump>): ValidationResult {
    const errors: string[] = [];

    if (!data.name || data.name.trim().length === 0) {
      errors.push('Pump name is required');
    }

    if (!data.location || data.location.trim().length === 0) {
      errors.push('Location is required');
    }

    if (!data.owner_id || data.owner_id.trim().length === 0) {
      errors.push('Owner ID is required');
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }
}